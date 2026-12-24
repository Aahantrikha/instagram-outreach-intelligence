'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const test = require('node:test');
const { ensureDataDirectory, readCredential, writeCredential, loadEnvFile, writeEnvValue } = require('../backend/local-config.js');

test('local credentials are created outside the repository with owner-only permissions', t => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'crm-config-test-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const data = ensureDataDirectory(path.join(root, 'app data'));
  const file = writeCredential(data, 'synthetic-token', 'not-a-real-secret-value');
  assert.equal(readCredential(data, 'synthetic-token'), 'not-a-real-secret-value');
  if (process.platform !== 'win32') assert.equal(fs.statSync(file).mode & 0o777, 0o600);
  assert.equal(fs.statSync(data).isDirectory(), true);
  assert.throws(() => writeCredential(data, 'bad', 'invalid\ncredential'), /Invalid credential/);
});

test('local .env loader preserves shell overrides and ignores comments', t => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'crm-env-test-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const file = path.join(root, '.env');
  fs.writeFileSync(file, '# comment\nCRM_PORT=9001\nGOOGLE_SHEETS_ID="sheet-id"\nIGNORE_ME=#comment\n');
  const oldPort = process.env.CRM_PORT; const oldSheet = process.env.GOOGLE_SHEETS_ID; const oldIgnore = process.env.IGNORE_ME;
  delete process.env.CRM_PORT; process.env.GOOGLE_SHEETS_ID = 'from-shell'; delete process.env.IGNORE_ME;
  try {
    loadEnvFile(file);
    if (process.platform !== 'win32') assert.equal(fs.statSync(file).mode & 0o777, 0o600);
    assert.equal(process.env.CRM_PORT, '9001');
    assert.equal(process.env.GOOGLE_SHEETS_ID, 'from-shell');
    assert.equal(process.env.IGNORE_ME, undefined);
  } finally {
    for (const [key, value] of Object.entries({ CRM_PORT: oldPort, GOOGLE_SHEETS_ID: oldSheet, IGNORE_ME: oldIgnore })) {
      if (value === undefined) delete process.env[key]; else process.env[key] = value;
    }
  }
});

test('local Sheet ID update preserves OAuth settings and replaces one placeholder', t => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'crm-env-update-test-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const file = path.join(root, '.env');
  fs.writeFileSync(file, 'GOOGLE_SHEETS_ID=replace-with-google-sheet-id\nGOOGLE_OAUTH_CLIENT_ID=client-id\n');
  writeEnvValue(file, 'GOOGLE_SHEETS_ID', 'new_sheet_id_0123456789');
  const text = fs.readFileSync(file, 'utf8');
  assert.match(text, /GOOGLE_SHEETS_ID=new_sheet_id_0123456789/);
  assert.match(text, /GOOGLE_OAUTH_CLIENT_ID=client-id/);
  assert.equal((text.match(/^GOOGLE_SHEETS_ID=/gm) || []).length, 1);
});
