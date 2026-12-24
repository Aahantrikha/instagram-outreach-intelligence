'use strict';

const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');

const root = path.join(__dirname, '..');
const manifest = JSON.parse(fs.readFileSync(path.join(root, 'extension', 'manifest.json'), 'utf8'));

test('extension public manifest key yields the configured stable Chrome extension ID', () => {
  assert.equal(typeof manifest.key, 'string');
  const publicKey = Buffer.from(manifest.key, 'base64');
  assert.doesNotThrow(() => crypto.createPublicKey({ key: publicKey, format: 'der', type: 'spki' }));
  const digest = crypto.createHash('sha256').update(publicKey).digest().subarray(0, 16);
  const extensionId = [...digest].map(byte => String.fromCharCode(97 + (byte >> 4), 97 + (byte & 15))).join('');
  assert.match(extensionId, /^[a-p]{32}$/);
  const example = fs.readFileSync(path.join(root, 'backend', '.env.example'), 'utf8');
  assert.match(example, new RegExp(`^CRM_EXTENSION_ID=${extensionId}$`, 'm'));
});
