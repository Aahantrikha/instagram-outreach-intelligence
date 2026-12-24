'use strict';

const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const http = require('node:http');
const { createServer } = require('../backend/meta-relay.js');

async function listen(server) {
  await new Promise((resolve, reject) => { server.once('error', reject); server.listen(0, '127.0.0.1', resolve); });
  return server.address().port;
}
async function close(server) { await new Promise(resolve => server.close(resolve)); }

(async () => {
  const seen = [];
  const relay = createServer({
    appSecret: 'direct-app-secret', verifyToken: 'direct-verify-token',
    processEvents: async events => { seen.push(...events); return { ok: true }; },
  });
  const port = await listen(relay);
  try {
    const challenge = await fetch(`http://127.0.0.1:${port}/meta/instagram?hub.mode=subscribe&hub.verify_token=direct-verify-token&hub.challenge=abc123`);
    assert.equal(challenge.status, 200);
    assert.equal(await challenge.text(), 'abc123');
    const raw = Buffer.from(JSON.stringify({ object: 'instagram', entry: [{ id: 'biz', messaging: [
      { sender: { id: 'user' }, recipient: { id: 'biz' }, timestamp: 1796551200000, message: { mid: 'direct-mid', text: 'Yes, tell me more' } },
      { sender: { id: 'user' }, recipient: { id: 'biz' }, timestamp: 1796551200000, read: { watermark: 1796551200000 } },
    ] }] }));
    const signature = `sha256=${crypto.createHmac('sha256', 'direct-app-secret').update(raw).digest('hex')}`;
    const response = await fetch(`http://127.0.0.1:${port}/meta/instagram`, {
      method: 'POST', headers: { 'content-type': 'application/json', 'x-hub-signature-256': signature }, body: raw,
    });
    assert.equal(response.status, 200);
    assert.deepEqual(await response.json(), { accepted: 2 });
    assert.equal(seen.length, 2);
    assert.ok(seen.some(event => event.event_kind === 'message' && event.provider_event_id === 'direct-mid'));
    assert.ok(seen.some(event => event.event_kind === 'read_receipt'));
    const bad = await fetch(`http://127.0.0.1:${port}/meta/instagram`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: raw });
    assert.equal(bad.status, 401);
    assert.throws(() => createServer({ appSecret: 'a', verifyToken: 'b' }), /Missing relay configuration/);
    process.stdout.write('PASS direct Meta relay HTTP integration assertions\n');
  } finally { await close(relay); }
})().catch(error => { process.stderr.write(`${error.stack || error}\n`); process.exitCode = 1; });
