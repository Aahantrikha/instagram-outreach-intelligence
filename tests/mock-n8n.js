const http = require('node:http');
const crypto = require('node:crypto');

const ENDPOINT_PATH = '/webhook/outreach/leads-v2';
const DEFAULT_TOKEN = 'outreach-e2e-only-token';
const MAX_BODY_BYTES = 64 * 1024;
const MODES = new Set(['created', 'updated', 'failure']);

function safeEqual(received, expected) {
  const left = Buffer.from(String(received ?? ''));
  const right = Buffer.from(String(expected));
  return left.length === right.length && crypto.timingSafeEqual(left, right);
}

function validLeadPayload(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  const fields = ['username', 'previousUsername', 'usernameChangeConfirmed', 'displayName', 'notes', 'cohort', 'initialDraft', 'followers', 'following', 'metricsSource', 'capturedAt', 'bio', 'postCount', 'instagramAccountId', 'accountType', 'isVerified', 'profileCapturedAt'];
  if (Object.keys(value).length !== fields.length || fields.some(field => !Object.hasOwn(value, field))) return false;
  if (typeof value.username !== 'string' || !/^[a-z0-9._]{1,30}$/.test(value.username)) return false;
  if (value.previousUsername !== null && (typeof value.previousUsername !== 'string' || !/^[a-z0-9._]{1,30}$/.test(value.previousUsername) || value.previousUsername === value.username)) return false;
  if (typeof value.usernameChangeConfirmed !== 'boolean' || Boolean(value.previousUsername) !== value.usernameChangeConfirmed) return false;
  if (typeof value.displayName !== 'string' || value.displayName.length > 120) return false;
  if (typeof value.notes !== 'string' || value.notes.length > 2000) return false;
  if (typeof value.cohort !== 'string' || value.cohort.length > 80) return false;
  if (typeof value.initialDraft !== 'string' || value.initialDraft.length > 4000) return false;
  const validCount = count => count === null || (Number.isSafeInteger(count) && count >= 0 && count <= 999999999999999);
  if (!validCount(value.followers) || !validCount(value.following)) return false;
  const hasMetric = value.followers !== null || value.following !== null;
  if (value.metricsSource !== (hasMetric ? 'manual_user_verified' : null)) return false;
  if (hasMetric && (typeof value.capturedAt !== 'string' || !/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$/.test(value.capturedAt) || !Number.isFinite(Date.parse(value.capturedAt)))) return false;
  if (!hasMetric && value.capturedAt !== null) return false;
  if (value.bio !== null && (typeof value.bio !== 'string' || value.bio.length > 2000)) return false;
  if (!validCount(value.postCount)) return false;
  if (value.instagramAccountId !== null && (typeof value.instagramAccountId !== 'string' || !/^\d{1,50}$/.test(value.instagramAccountId))) return false;
  if (value.accountType !== null && !['business','creator','personal'].includes(value.accountType)) return false;
  if (value.isVerified !== null && typeof value.isVerified !== 'boolean') return false;
  const hasProfileData = value.displayName !== '' || value.bio !== null || value.postCount !== null || value.instagramAccountId !== null || value.accountType !== null || value.isVerified !== null || value.previousUsername !== null;
  if (!hasProfileData && value.profileCapturedAt !== null) return false;
  if (hasProfileData && (typeof value.profileCapturedAt !== 'string' || !/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$/.test(value.profileCapturedAt) || !Number.isFinite(Date.parse(value.profileCapturedAt)))) return false;
  return true;
}

function createMockN8nServer({ token = DEFAULT_TOKEN, mode = 'created', modeSequence, responseDelayMs = 0, maxBodyBytes = MAX_BODY_BYTES, log = () => {} } = {}) {
  if (typeof token !== 'string' || token.length < 8) throw new Error('Fixture token must be at least 8 characters.');
  if (!MODES.has(mode)) throw new Error('Fixture mode must be created, updated, or failure.');
  if (modeSequence !== undefined && (!Array.isArray(modeSequence) || modeSequence.length === 0 || modeSequence.some(value => !MODES.has(value)))) throw new Error('Fixture mode sequence must contain created, updated, or failure values.');
  if (!Number.isInteger(responseDelayMs) || responseDelayMs < 0 || responseDelayMs > 10000) throw new Error('Invalid fixture response delay.');
  if (!Number.isInteger(maxBodyBytes) || maxBodyBytes < 1 || maxBodyBytes > MAX_BODY_BYTES) throw new Error('Invalid fixture body limit.');
  const requests = [];
  const seenRequests = [];
  // This CRM fixture records drafts only; it deliberately has no send capability.
  const sentMessages = [];
  const server = http.createServer(async (req, res) => {
    seenRequests.push({ method: req.method || '', path: req.url || '', origin: String(req.headers.origin || '') });
    const remoteAddress = req.socket.remoteAddress;
    if (remoteAddress !== '127.0.0.1' && remoteAddress !== '::ffff:127.0.0.1') {
      req.resume();
      res.writeHead(403).end();
      return;
    }
    let url;
    try { url = new URL(req.url, 'http://localhost'); } catch {
      req.resume();
      res.writeHead(400).end();
      return;
    }
    const origin = String(req.headers.origin || '');
    const extensionOrigin = /^chrome-extension:\/\/[a-p]{32}$/.test(origin) ? origin : '';
    if (extensionOrigin) {
      res.setHeader('Access-Control-Allow-Origin', extensionOrigin);
      res.setHeader('Access-Control-Allow-Headers', 'Content-Type, X-Outreach-Token');
      res.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS');
      res.setHeader('Vary', 'Origin');
    }
    if (req.method === 'OPTIONS') {
      req.resume();
      res.writeHead(extensionOrigin && url.pathname === ENDPOINT_PATH ? 204 : 403).end();
      return;
    }
    if (req.method === 'GET' && url.pathname === '/healthz') {
      res.writeHead(200, { 'Content-Type': 'application/json' }).end('{"status":"ok"}');
      return;
    }
    if (url.pathname !== ENDPOINT_PATH) {
      req.resume();
      res.writeHead(404).end();
      return;
    }
    if (req.method !== 'POST') {
      req.resume();
      res.writeHead(405).end();
      return;
    }
    if (!safeEqual(req.headers['x-outreach-token'], token)) {
      req.resume();
      log('rejected_auth');
      res.writeHead(401).end('Invalid fixture token');
      return;
    }
    const contentType = String(req.headers['content-type'] || '').split(';', 1)[0].trim().toLowerCase();
    if (contentType !== 'application/json') {
      req.resume();
      res.writeHead(415).end('Expected JSON');
      return;
    }
    const chunks = [];
    let size = 0;
    try {
      for await (const chunk of req) {
        size += chunk.length;
        if (size > maxBodyBytes) {
          req.resume();
          res.writeHead(413).end('Request too large');
          return;
        }
        chunks.push(chunk);
      }
      let payload;
      try { payload = JSON.parse(Buffer.concat(chunks).toString('utf8')); } catch {
        res.writeHead(400).end('Invalid JSON');
        return;
      }
      if (!validLeadPayload(payload)) {
        res.writeHead(400).end('Invalid lead payload');
        return;
      }
      requests.push(structuredClone(payload));
      log('accepted_lead');
      const responseMode = modeSequence?.[Math.min(requests.length - 1, modeSequence.length - 1)] || mode;
      if (responseDelayMs) await new Promise(resolve => setTimeout(resolve, responseDelayMs));
      if (responseMode === 'failure') {
        res.writeHead(503).end('Fixture failure');
        return;
      }
      res.writeHead(200, { 'Content-Type': 'application/json' }).end(JSON.stringify({ ok: true, action: responseMode }));
    } catch {
      if (!res.headersSent) res.writeHead(400).end('Invalid request');
    }
  });
  return { server, requests, sentMessages, seenRequests };
}

if (require.main === module) {
  const token = process.env.OUTREACH_E2E_TOKEN || DEFAULT_TOKEN;
  const mode = process.env.OUTREACH_E2E_MODE || 'created';
  const port = Number(process.env.OUTREACH_E2E_PORT || 5678);
  if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error('OUTREACH_E2E_PORT must be an integer from 1 to 65535.');
  const { server } = createMockN8nServer({ token, mode, log: event => process.stdout.write(`[e2e-mock] ${event}\n`) });
  server.on('error', error => {
    process.stderr.write(`[e2e-mock] server_error code=${error.code || 'unknown'}\n`);
    process.exitCode = 1;
  });
  server.listen(port, '127.0.0.1', () => {
    process.stdout.write(`[e2e-mock] listening on 127.0.0.1:${port}; mode=${mode}; payloads and tokens are not logged\n`);
  });
}

module.exports = { createMockN8nServer, ENDPOINT_PATH, DEFAULT_TOKEN, validLeadPayload };
