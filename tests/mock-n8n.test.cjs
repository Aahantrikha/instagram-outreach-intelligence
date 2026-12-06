const assertTarget = require('node:assert/strict');
const { test, after } = require('node:test');
const { createMockN8nServer, ENDPOINT_PATH, DEFAULT_TOKEN } = require('./mock-n8n.js');
let assertionCount = 0;
const assert = new Proxy(assertTarget, {
  get(target, property) {
    const method = Reflect.get(target, property);
    if (typeof method !== 'function') return method;
    return (...args) => {
      assertionCount += 1;
      return method.apply(target, args);
    };
  },
});

const payload = {
  username: 'fixture.lead', previousUsername: null, usernameChangeConfirmed: false, displayName: 'Fixture Lead', notes: 'PII marker: fixture-note', cohort: 'Q4 campaign', initialDraft: 'Hello, I would like to learn more.',
  followers: 120, following: null, metricsSource: 'manual_user_verified',
  capturedAt: '2026-12-06T12:00:00.000Z',
  bio: null, postCount: null, instagramAccountId: null, accountType: null, isVerified: null, profileCapturedAt: '2026-12-06T12:00:00.000Z',
};

async function withServer(t, options = {}) {
  const log = [];
  const fixture = createMockN8nServer({ ...options, log: event => log.push(event) });
  await new Promise((resolve, reject) => {
    fixture.server.once('error', reject);
    fixture.server.listen(0, '127.0.0.1', resolve);
  });
  const address = fixture.server.address();
  t.after(() => new Promise(resolve => fixture.server.close(resolve)));
  return { ...fixture, log, address, url: `http://localhost:${address.port}${ENDPOINT_PATH}` };
}

async function send(url, body = payload, token = DEFAULT_TOKEN, headers = {}) {
  return fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-Outreach-Token': token, ...headers },
    body: typeof body === 'string' ? body : JSON.stringify(body),
  });
}

test('fixture binds only to IPv4 loopback and returns deterministic create response', async t => {
  const fx = await withServer(t);
  assert.equal(fx.address.address, '127.0.0.1');
  const response = await send(fx.url);
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), { ok: true, action: 'created' });
  assert.deepEqual(fx.requests, [payload]);
  assert.deepEqual(fx.sentMessages, [], 'captured initialDraft is stored only as draft data');
  assert.deepEqual(fx.log, ['accepted_lead']);
});

test('fixture supports deterministic update response', async t => {
  const fx = await withServer(t, { mode: 'updated' });
  const response = await send(fx.url);
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), { ok: true, action: 'updated' });
});

test('fixture captures valid request in memory and returns deterministic failure response', async t => {
  const fx = await withServer(t, { mode: 'failure' });
  const response = await send(fx.url);
  assert.equal(response.status, 503);
  assert.equal(await response.text(), 'Fixture failure');
  assert.equal(fx.requests.length, 1);
});

test('bad token is rejected without capturing or logging its secret or payload', async t => {
  const fx = await withServer(t);
  const secret = 'fixture-secret-do-not-log';
  const response = await send(fx.url, payload, secret);
  assert.equal(response.status, 401);
  assert.deepEqual(fx.requests, []);
  assert.deepEqual(fx.log, ['rejected_auth']);
  assert.ok(!fx.log.join('').includes(secret));
  assert.ok(!fx.log.join('').includes(payload.notes));
});

test('invalid JSON, schema, and media type are rejected and not captured', async t => {
  const fx = await withServer(t);
  assert.equal((await send(fx.url, '{')).status, 400);
  assert.equal((await send(fx.url, { ...payload, followers: -1 })).status, 400);
  assert.equal((await send(fx.url, { ...payload, followers: 1000000000000000 })).status, 400);
  assert.equal((await send(fx.url, payload, DEFAULT_TOKEN, { 'Content-Type': 'text/plain' })).status, 415);
  assert.equal((await send(fx.url, payload, DEFAULT_TOKEN, { 'Content-Type': 'application/jsonp' })).status, 415);
  assert.deepEqual(fx.requests, []);
});

test('display name, notes, and counts accept workflow limits and reject values over the limit', async t => {
  const fx = await withServer(t);
  const atLimits = { ...payload, displayName: 'D'.repeat(120), notes: 'N'.repeat(2000), followers: 999999999999999 };
  assert.equal((await send(fx.url, atLimits)).status, 200);
  assert.equal(fx.requests[0].displayName.length, 120);
  assert.equal(fx.requests[0].notes.length, 2000);
  assert.equal(fx.requests[0].followers, 999999999999999);
  assert.equal((await send(fx.url, { ...atLimits, displayName: 'D'.repeat(121) })).status, 400);
  assert.equal((await send(fx.url, { ...atLimits, notes: 'N'.repeat(2001) })).status, 400);
  assert.equal(fx.requests.length, 1);
});

test('oversized bodies are rejected', async t => {
  const fx = await withServer(t, { maxBodyBytes: 20 });
  const response = await send(fx.url, { ...payload, notes: 'x'.repeat(200) });
  assert.equal(response.status, 413);
  assert.deepEqual(fx.requests, []);
});

test('health, wrong path, and wrong method are deterministic', async t => {
  const fx = await withServer(t);
  const health = await fetch(`http://localhost:${fx.address.port}/healthz`);
  assert.equal(health.status, 200);
  assert.deepEqual(await health.json(), { status: 'ok' });
  assert.equal((await fetch(`http://localhost:${fx.address.port}/not-the-webhook`)).status, 404);
  assert.equal((await send(`http://localhost:${fx.address.port}/webhook/outreach/send`, payload)).status, 404, 'the fixture exposes no send endpoint');
  assert.deepEqual(fx.sentMessages, []);
  assert.equal((await fetch(fx.url)).status, 405);
});

after(() => console.log(`PASS mock n8n E2E fixture: ${assertionCount} assertions across 8 test cases`));
