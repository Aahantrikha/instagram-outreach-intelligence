'use strict';

const http = require('node:http');
const crypto = require('node:crypto');
const { spawn } = require('node:child_process');

const AUTH_URL = 'https://accounts.google.com/o/oauth2/v2/auth';
const TOKEN_URL = 'https://oauth2.googleapis.com/token';
const SHEETS_SCOPE = 'https://www.googleapis.com/auth/drive.file';

function hasConfiguredOAuthClient(clientId, clientSecret) {
  return typeof clientId === 'string' && clientId.trim() !== '' && !/^replace-with-/i.test(clientId.trim())
    && typeof clientSecret === 'string' && clientSecret.trim() !== '' && !/^replace-with-/i.test(clientSecret.trim());
}

function createGoogleAccessTokenProvider({ clientId, clientSecret, refreshToken, fetchImpl = globalThis.fetch, now = Date.now } = {}) {
  if (!hasConfiguredOAuthClient(clientId, clientSecret) || !refreshToken || typeof fetchImpl !== 'function') throw new Error('Configured Google OAuth Desktop client and refresh token are required');
  let cached = '';
  let validUntil = 0;
  let refreshInFlight = null;
  return async function getAccessToken() {
    if (cached && now() < validUntil) return cached;
    if (refreshInFlight) return refreshInFlight;
    refreshInFlight = (async () => {
      let response;
      try {
        response = await fetchImpl(TOKEN_URL, {
          method: 'POST',
          headers: { 'Content-Type': 'application/x-www-form-urlencoded', Accept: 'application/json' },
          body: new URLSearchParams({ client_id: clientId, client_secret: clientSecret, refresh_token: refreshToken, grant_type: 'refresh_token' }),
          signal: AbortSignal.timeout(15_000),
        });
      } catch { throw new Error('Google OAuth token refresh failed due to a network error'); }
      let body;
      try { body = await response.json(); } catch { throw new Error('Google OAuth returned an invalid token response'); }
      if (!response.ok || typeof body.access_token !== 'string' || body.access_token.length < 16
        || !Number.isFinite(Number(body.expires_in)) || Number(body.expires_in) <= 0) {
        throw new Error(`Google OAuth token refresh failed with HTTP ${response.status}`);
      }
      cached = body.access_token;
      validUntil = now() + Math.max(1, Number(body.expires_in) - 60) * 1000;
      return cached;
    })();
    try { return await refreshInFlight; }
    finally { refreshInFlight = null; }
  };
}

function openBrowser(url) {
  const command = process.platform === 'darwin' ? 'open' : process.platform === 'win32' ? 'rundll32' : 'xdg-open';
  const args = process.platform === 'win32' ? ['url.dll,FileProtocolHandler', url] : [url];
  const child = spawn(command, args, { detached: true, stdio: 'ignore' });
  child.on('error', () => {});
  child.unref();
}

async function authorizeGoogleSheets({ clientId, clientSecret, fetchImpl = globalThis.fetch, launchBrowser = openBrowser, timeoutMs = 180_000 } = {}) {
  if (!hasConfiguredOAuthClient(clientId, clientSecret) || typeof fetchImpl !== 'function') throw new Error('Set the configured Google OAuth Desktop client ID and secret in backend/.env first');
  const state = crypto.randomBytes(32).toString('hex');
  const codeVerifier = crypto.randomBytes(32).toString('base64url');
  const codeChallenge = crypto.createHash('sha256').update(codeVerifier, 'ascii').digest('base64url');
  let resolveCode; let rejectCode; let settled = false;
  const result = new Promise((resolve, reject) => { resolveCode = resolve; rejectCode = reject; });
  const server = http.createServer((req, res) => {
    const url = new URL(req.url || '/', 'http://127.0.0.1');
    if (url.pathname !== '/') { res.writeHead(404).end(); return; }
    const returnedState = url.searchParams.get('state') || '';
    const stateOk = returnedState.length === state.length && crypto.timingSafeEqual(Buffer.from(state), Buffer.from(returnedState));
    if (!stateOk) { res.writeHead(400).end('Invalid OAuth state. You can close this tab.'); if (!settled) { settled = true; rejectCode(new Error('Google OAuth state verification failed')); } return; }
    if (url.searchParams.has('error')) {
      res.writeHead(400, { 'Content-Type': 'text/plain' }).end('Google authorization was not completed. You can close this tab.');
      if (!settled) { settled = true; rejectCode(new Error('Google authorization was not completed')); }
      return;
    }
    const code = url.searchParams.get('code');
    if (!code || code.length > 4096 || /[\r\n]/.test(code)) { res.writeHead(400).end('Invalid authorization response.'); return; }
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' }).end('<!doctype html><meta charset="utf-8"><title>Authorized</title><p>Google Sheets access is set up. You may close this tab.</p>');
    if (!settled) { settled = true; resolveCode(code); }
  });
  server.on('error', () => { if (!settled) { settled = true; rejectCode(new Error('Could not start the temporary Google OAuth callback listener')); } });
  await new Promise((resolve, reject) => server.listen(0, '127.0.0.1', error => error ? reject(error) : resolve()));
  const address = server.address();
  const redirectUri = `http://127.0.0.1:${address.port}`;
  const authorizationUrl = new URL(AUTH_URL);
  authorizationUrl.search = new URLSearchParams({
    client_id: clientId, redirect_uri: redirectUri, response_type: 'code', scope: SHEETS_SCOPE,
    access_type: 'offline', prompt: 'consent', state,
    code_challenge: codeChallenge, code_challenge_method: 'S256',
  }).toString();
  const timeout = setTimeout(() => { if (!settled) { settled = true; rejectCode(new Error('Google OAuth authorization timed out')); } }, timeoutMs);
  timeout.unref?.();
  try {
    try { launchBrowser(authorizationUrl.href); } catch { /* User can paste the displayed link into a browser. */ }
    process.stdout.write(`Authorize Google Sheets in your browser: ${authorizationUrl.href}\n`);
    const code = await result;
    let response;
    try {
      response = await fetchImpl(TOKEN_URL, {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded', Accept: 'application/json' },
        body: new URLSearchParams({ client_id: clientId, client_secret: clientSecret, code, code_verifier: codeVerifier, redirect_uri: redirectUri, grant_type: 'authorization_code' }),
        signal: AbortSignal.timeout(15_000),
      });
    } catch { throw new Error('Google OAuth code exchange failed due to a network error'); }
    let body;
    try { body = await response.json(); } catch { throw new Error('Google OAuth returned an invalid authorization response'); }
    if (!response.ok || typeof body.refresh_token !== 'string' || body.refresh_token.length < 16) throw new Error(`Google OAuth authorization failed with HTTP ${response.status}; ensure this is an authorized desktop OAuth client`);
    return body.refresh_token;
  } finally {
    clearTimeout(timeout);
    await new Promise(resolve => server.close(resolve));
  }
}

module.exports = { createGoogleAccessTokenProvider, authorizeGoogleSheets, hasConfiguredOAuthClient, SHEETS_SCOPE, TOKEN_URL };
