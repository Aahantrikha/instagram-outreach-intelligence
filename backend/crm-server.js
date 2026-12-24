'use strict';

const http = require('node:http');
const crypto = require('node:crypto');
const { createSerialWriteQueue } = require('./write-queue.js');

const MAX_BODY_BYTES = 64 * 1024;
function timingSafeToken(expected, supplied) {
  if (typeof expected !== 'string' || typeof supplied !== 'string') return false;
  const a = Buffer.from(expected); const b = Buffer.from(supplied);
  return a.length === b.length && a.length >= 32 && crypto.timingSafeEqual(a, b);
}
function createCrmServer({ crm, token, extensionId = '', requestLogger = () => {}, enqueueWrite = createSerialWriteQueue() } = {}) {
  if (!crm || typeof crm.saveLead !== 'function') throw new Error('CRM store is required');
  if (typeof token !== 'string' || token.length < 32 || /[\r\n]/.test(token)) throw new Error('CRM_API_TOKEN must contain at least 32 characters');
  if (extensionId && !/^[a-p]{32}$/.test(extensionId)) throw new Error('CRM_EXTENSION_ID must be a valid Chrome extension ID');
  const allowedOrigin = extensionId ? `chrome-extension://${extensionId}` : '';
  return http.createServer(async (req, res) => {
    const origin = req.headers.origin || '';
    if (origin && origin !== allowedOrigin) { res.writeHead(403).end('Origin denied'); return; }
    if (origin && allowedOrigin) {
      res.setHeader('Access-Control-Allow-Origin', allowedOrigin);
      res.setHeader('Vary', 'Origin');
      res.setHeader('Access-Control-Allow-Headers', 'Content-Type, X-Outreach-Token');
      res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
      res.setHeader('Access-Control-Allow-Private-Network', 'true');
    }
    if (req.method === 'OPTIONS') { res.writeHead(origin ? 204 : 403).end(); return; }
    const url = new URL(req.url || '/', 'http://127.0.0.1');
    if (url.pathname === '/health' && req.method === 'GET') {
      res.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' }).end(JSON.stringify({ ok: true, service: 'instagram-outreach-crm' }));
      return;
    }
    if (url.pathname === '/api/status') {
      if (req.method !== 'GET') { res.writeHead(405, { Allow: 'GET, OPTIONS' }).end('Method not allowed'); return; }
      if (!timingSafeToken(token, req.headers['x-outreach-token'])) { res.writeHead(401).end('Unauthorized'); return; }
      try {
        if (typeof crm.checkConnection !== 'function') throw new Error('Sheet connection check is not configured');
        const spreadsheet = await crm.checkConnection();
        res.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' }).end(JSON.stringify({ ok: true, service: 'instagram-outreach-crm', spreadsheet }));
      } catch {
        res.writeHead(503, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' }).end(JSON.stringify({ ok: false, message: 'The CRM could not read the configured Google Sheet. Check OAuth authorization, the Sheet ID, and the Leads header.' }));
      }
      return;
    }
    if (!['/api/leads', '/api/enrich', '/api/outreach'].includes(url.pathname)) { res.writeHead(404).end('Not found'); return; }
    if (!timingSafeToken(token, req.headers['x-outreach-token'])) { res.writeHead(401).end('Unauthorized'); return; }
    if (req.method === 'POST') {
      let size = 0; const chunks = [];
      try {
        for await (const chunk of req) {
          size += chunk.length;
          if (size > MAX_BODY_BYTES) { res.writeHead(413).end('Request too large'); req.resume(); return; }
          chunks.push(chunk);
        }
        const input = JSON.parse(Buffer.concat(chunks).toString('utf8'));
        const result = await enqueueWrite(() => {
          if (url.pathname === '/api/leads') return crm.saveLead(input);
          if (url.pathname === '/api/enrich') return typeof crm.enrichProfile === 'function' ? crm.enrichProfile(input) : Promise.reject(new Error('Profile enrichment is not configured'));
          return typeof crm.recordOutreach === 'function' ? crm.recordOutreach(input) : Promise.reject(new Error('Outreach recording is not configured'));
        });
        try { requestLogger({ action: url.pathname === '/api/outreach' ? 'outreach_recorded' : 'lead_saved', result: result.action }); } catch {}
        res.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' }).end(JSON.stringify(result));
      } catch (error) {
        const message = typeof error?.message === 'string' && /^(Invalid|Username|Previous username|Enter|Previous|Confirm|Identity conflict|Lead not found|No saved initial draft|Saved initial draft|Only a manual send|Field|Follower|Following|Post|Display|Notes|Outreach|Sent|Channel|Outcome|Event|Cohort|Initial|Biography|Instagram account|Account type|Verified|capturedAt|profileCapturedAt)/.test(error.message)
          ? error.message : 'CRM could not save this lead; verify the local service and spreadsheet, then retry.';
        res.writeHead(message === error?.message ? 400 : 503, { 'Content-Type': 'application/json' }).end(JSON.stringify({ ok: false, message }));
      }
      return;
    }
    res.writeHead(405, { Allow: 'POST, OPTIONS' }).end('Method not allowed');
  });
}

module.exports = { createCrmServer, timingSafeToken, MAX_BODY_BYTES };
