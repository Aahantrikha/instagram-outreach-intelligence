'use strict';

const assert = require('node:assert/strict');
const test = require('node:test');
const { createGoogleAccessTokenProvider, authorizeGoogleSheets, SHEETS_SCOPE, TOKEN_URL } = require('../backend/google-oauth.js');
const { makeSheetsClient } = require('../backend/start-crm.cjs');

test('OAuth setup rejects untouched template placeholders before opening a browser or reading credentials', async () => {
  await assert.rejects(
    authorizeGoogleSheets({ clientId: 'replace-with-google-oauth-desktop-client-id', clientSecret: 'replace-with-google-oauth-desktop-client-secret', launchBrowser: () => assert.fail('must not open a browser') }),
    /Set the configured Google OAuth Desktop client ID and secret in backend\/\.env/,
  );
  assert.throws(() => makeSheetsClient({
    env: {
      GOOGLE_OAUTH_CLIENT_ID: 'replace-with-google-oauth-desktop-client-id',
      GOOGLE_OAUTH_CLIENT_SECRET: 'replace-with-google-oauth-desktop-client-secret',
    },
    dataDir: '/does-not-exist-and-must-not-be-read',
    requireSheetId: false,
  }), /Set the configured Google OAuth Desktop client ID and secret in backend\/\.env/);
});

test('Google token provider shares refresh requests and caches access tokens until expiry', async () => {
  let calls = 0; let clock = 1000; let request;
  const provider = createGoogleAccessTokenProvider({
    clientId: 'client-id', clientSecret: 'client-secret', refreshToken: 'synthetic-refresh-token-0123456789', now: () => clock,
    fetchImpl: async (url, options) => { calls += 1; request = { url, options }; await new Promise(resolve => setTimeout(resolve, 5)); return Response.json({ access_token: `synthetic-access-token-${calls}-0123456789`, expires_in: 3600 }); },
  });
  const [one, two] = await Promise.all([provider(), provider()]);
  assert.equal(one, two);
  assert.equal(calls, 1);
  assert.equal(request.url, TOKEN_URL);
  assert.equal(new URLSearchParams(request.options.body).get('grant_type'), 'refresh_token');
  assert.equal(new URLSearchParams(request.options.body).get('refresh_token'), 'synthetic-refresh-token-0123456789');
  assert.equal(await provider(), one);
  clock += 3_600_000;
  assert.notEqual(await provider(), one);
  assert.equal(calls, 2);
});

test('Google token provider reports provider failures without leaking response bodies', async () => {
  const provider = createGoogleAccessTokenProvider({ clientId: 'id', clientSecret: 'secret', refreshToken: 'synthetic-refresh-token-0123456789', fetchImpl: async () => new Response('{"error":"invalid_grant","description":"secret-refresh-token"}', { status: 400 }) });
  await assert.rejects(provider(), error => {
    assert.equal(error.message, 'Google OAuth token refresh failed with HTTP 400');
    assert.doesNotMatch(error.message, /secret-refresh-token/);
    return true;
  });
});

test('desktop authorization uses a loopback callback, state and spreadsheet scope', async () => {
  assert.equal(SHEETS_SCOPE, 'https://www.googleapis.com/auth/drive.file');
  let authorizationUrl; let exchangeRequest; let originalWrite;
  const fetchImpl = async (url, options) => {
    exchangeRequest = { url, options };
    return Response.json({ refresh_token: 'synthetic-refresh-token-0123456789', access_token: 'synthetic-access-token-0123456789' });
  };
  const launchBrowser = url => {
    authorizationUrl = new URL(url);
    const redirect = new URL(authorizationUrl.searchParams.get('redirect_uri'));
    const state = authorizationUrl.searchParams.get('state');
    queueMicrotask(() => fetch(`${redirect.origin}/?${new URLSearchParams({ code: 'synthetic-auth-code', state })}`));
  };
  originalWrite = process.stdout.write;
  let printed = '';
  process.stdout.write = function (chunk, ...args) { printed += String(chunk); return true; };
  try {
    const refreshToken = await authorizeGoogleSheets({ clientId: 'desktop-client-id', clientSecret: 'desktop-client-secret', fetchImpl, launchBrowser, timeoutMs: 3000 });
    assert.equal(refreshToken, 'synthetic-refresh-token-0123456789');
  } finally { process.stdout.write = originalWrite; }
  assert.equal(authorizationUrl.searchParams.get('scope'), SHEETS_SCOPE);
  assert.equal(authorizationUrl.searchParams.get('access_type'), 'offline');
  assert.match(authorizationUrl.searchParams.get('redirect_uri'), /^http:\/\/127\.0\.0\.1:\d+$/);
  assert.equal(authorizationUrl.searchParams.get('code_challenge_method'), 'S256');
  const verifier = new URLSearchParams(exchangeRequest.options.body).get('code_verifier');
  assert.match(verifier, /^[A-Za-z0-9._~-]{43,128}$/);
  assert.equal(authorizationUrl.searchParams.get('code_challenge'), require('node:crypto').createHash('sha256').update(verifier, 'ascii').digest('base64url'));
  assert.equal(exchangeRequest.url, TOKEN_URL);
  assert.equal(new URLSearchParams(exchangeRequest.options.body).get('code'), 'synthetic-auth-code');
  assert.match(printed, /Authorize Google Sheets/);
});
