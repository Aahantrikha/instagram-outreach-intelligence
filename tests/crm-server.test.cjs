'use strict';

const assert = require('node:assert/strict');
const test = require('node:test');
const { createCrmServer, timingSafeToken, MAX_BODY_BYTES } = require('../backend/crm-server.js');

const token = 'synthetic-local-api-token-with-over-32-characters';
const extensionId = 'a'.repeat(32);

async function runningServer(crm, options = {}) {
  const server = createCrmServer({ crm, token, extensionId, ...options });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const address = server.address();
  return { server, base: `http://127.0.0.1:${address.port}`, close: () => new Promise(resolve => server.close(resolve)) };
}

test('local CRM validates strong tokens and fixed extension origins', () => {
  assert.equal(timingSafeToken(token, token), true);
  assert.equal(timingSafeToken(token, `${token}x`), false);
  assert.equal(timingSafeToken('too-short', 'too-short'), false);
  assert.throws(() => createCrmServer({ crm: { saveLead() {}, readTabs() {} }, token: 'short' }), /32 characters/);
  assert.throws(() => createCrmServer({ crm: { saveLead() {}, readTabs() {} }, token, extensionId: 'bad' }), /extension ID/);
  assert.equal(MAX_BODY_BYTES, 65536);
});

test('loopback endpoints enforce auth and origin while exposing safe health', async t => {
  let saved; let enriched; let recorded;
  const app = await runningServer({
    saveLead: async input => { saved = input; return { ok: true, action: 'created' }; },
    enrichProfile: async input => { enriched = input; return { status: 'updated', username: input.username }; },
    recordOutreach: async input => { recorded = input; return { ok: true, action: 'created', leadId: 'lead-1', outreachId: 'manual-fixture' }; },
    checkConnection: async () => ({ ok: true, tab: 'Leads', headersVerified: 41 }),
  });
  t.after(app.close);
  const health = await fetch(`${app.base}/health`);
  assert.equal(health.status, 200);
  assert.deepEqual(await health.json(), { ok: true, service: 'instagram-outreach-crm' });
  const statusDenied = await fetch(`${app.base}/api/status`);
  assert.equal(statusDenied.status, 401, 'sheet status requires the local CRM token');
  const statusResponse = await fetch(`${app.base}/api/status`, { headers: { Origin: `chrome-extension://${extensionId}`, 'X-Outreach-Token': token } });
  assert.equal(statusResponse.status, 200);
  assert.deepEqual(await statusResponse.json(), { ok: true, service: 'instagram-outreach-crm', spreadsheet: { ok: true, tab: 'Leads', headersVerified: 41 } });
  const failingStatus = await runningServer({ saveLead: async () => ({}), async checkConnection() { throw new Error('secret provider body'); } });
  t.after(failingStatus.close);
  const safeFailure = await fetch(`${failingStatus.base}/api/status`, { headers: { 'X-Outreach-Token': token } });
  assert.equal(safeFailure.status, 503);
  assert.doesNotMatch(await safeFailure.text(), /secret provider body/);
  const privateNetworkPreflight = await fetch(`${app.base}/api/leads`, {
    method: 'OPTIONS',
    headers: {
      Origin: `chrome-extension://${extensionId}`,
      'Access-Control-Request-Method': 'POST',
      'Access-Control-Request-Headers': 'content-type,x-outreach-token',
      'Access-Control-Request-Private-Network': 'true',
    },
  });
  assert.equal(privateNetworkPreflight.status, 204);
  assert.equal(privateNetworkPreflight.headers.get('access-control-allow-private-network'), 'true');
  const statusPreflight = await fetch(`${app.base}/api/status`, {
    method: 'OPTIONS',
    headers: {
      Origin: `chrome-extension://${extensionId}`,
      'Access-Control-Request-Method': 'GET',
      'Access-Control-Request-Headers': 'x-outreach-token',
      'Access-Control-Request-Private-Network': 'true',
    },
  });
  assert.equal(statusPreflight.status, 204);
  assert.match(statusPreflight.headers.get('access-control-allow-methods'), /GET/);
  assert.match(statusPreflight.headers.get('access-control-allow-headers'), /X-Outreach-Token/i);
  assert.equal(statusPreflight.headers.get('access-control-allow-private-network'), 'true');
  const denied = await fetch(`${app.base}/api/leads`, { method: 'POST', headers: { Origin: `chrome-extension://${extensionId}` }, body: '{}' });
  assert.equal(denied.status, 401);
  const badOrigin = await fetch(`${app.base}/api/leads`, { method: 'POST', headers: { Origin: `chrome-extension://${'b'.repeat(32)}`, 'X-Outreach-Token': token }, body: '{}' });
  assert.equal(badOrigin.status, 403);
  const unknown = await fetch(`${app.base}/api/data`, { headers: { Origin: `chrome-extension://${extensionId}`, 'X-Outreach-Token': token } });
  assert.equal(unknown.status, 404);
  const savedResponse = await fetch(`${app.base}/api/leads`, { method: 'POST', headers: { Origin: `chrome-extension://${extensionId}`, 'X-Outreach-Token': token, 'Content-Type': 'application/json' }, body: JSON.stringify({ username: 'public.name' }) });
  assert.equal(savedResponse.status, 200);
  assert.deepEqual(saved, { username: 'public.name' });
  const enrichDenied = await fetch(`${app.base}/api/enrich`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' });
  assert.equal(enrichDenied.status, 401);
  const enrichResponse = await fetch(`${app.base}/api/enrich`, { method: 'POST', headers: { 'X-Outreach-Token': token, 'Content-Type': 'application/json' }, body: JSON.stringify({ username: 'public.name', requestId: 'request_20261223_000001' }) });
  assert.equal(enrichResponse.status, 200);
  assert.deepEqual(enriched, { username: 'public.name', requestId: 'request_20261223_000001' });
  const outreachDenied = await fetch(`${app.base}/api/outreach`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' });
  assert.equal(outreachDenied.status, 401);
  const outreachResponse = await fetch(`${app.base}/api/outreach`, {
    method: 'POST', headers: { Origin: `chrome-extension://${extensionId}`, 'X-Outreach-Token': token, 'Content-Type': 'application/json' },
    body: JSON.stringify({ username: 'public.name', eventType: 'sent_manual', sentText: 'synthetic manual text' }),
  });
  assert.equal(outreachResponse.status, 200);
  assert.deepEqual(recorded, { username: 'public.name', eventType: 'sent_manual', sentText: 'synthetic manual text' });
  assert.deepEqual(await outreachResponse.json(), { ok: true, action: 'created', leadId: 'lead-1', outreachId: 'manual-fixture' });
});

test('local service serializes writes, bounds requests, and redacts provider errors', async t => {
  let active = 0; let maxActive = 0; let capturedInput;
  const crm = {
    async saveLead(input) {
      active += 1; maxActive = Math.max(maxActive, active);
      await new Promise(resolve => setTimeout(resolve, 10));
      active -= 1;
      if (input.fail) throw new Error('Google Sheets API request failed with HTTP 403 token=secret');
      capturedInput = input;
      return { ok: true };
    },
    async readTabs() { return {}; },
  };
  const app = await runningServer(crm);
  t.after(app.close);
  const post = (body, extra = {}) => fetch(`${app.base}/api/leads`, { method: 'POST', headers: { 'X-Outreach-Token': token, 'Content-Type': 'application/json', ...extra }, body });
  const [one, two] = await Promise.all([post(JSON.stringify({ username: 'one' })), post(JSON.stringify({ username: 'two' }))]);
  assert.equal(one.status, 200); assert.equal(two.status, 200); assert.equal(maxActive, 1);
  const providerFailure = await post(JSON.stringify({ fail: true }));
  assert.equal(providerFailure.status, 503);
  const errorText = await providerFailure.text();
  assert.doesNotMatch(errorText, /secret/);
  assert.equal((await post('x'.repeat(MAX_BODY_BYTES + 1))).status, 413);
  assert.deepEqual(capturedInput, { username: 'two' });
});
