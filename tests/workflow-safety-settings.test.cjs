'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const { SAFE_EXECUTION_SETTINGS, applySafeExecutionSettings } = require('../scripts/workflow-safety-settings.cjs');

const root = path.join(__dirname, '..');
const workflowFiles = [
  'lead-intake.json',
  'profile-enrichment.json',
  'meta-message-events.json',
  'meta-read-receipts.json',
  'error-handler.json',
];

test('every product workflow sets post-run execution retention controls and remains inactive', () => {
  for (const filename of workflowFiles) {
    const workflow = JSON.parse(fs.readFileSync(path.join(root, 'workflows', filename), 'utf8'));
    for (const [key, value] of Object.entries(SAFE_EXECUTION_SETTINGS)) {
      assert.equal(workflow.settings[key], value, `${filename} ${key}`);
    }
    assert.equal(workflow.active, false, `${filename} remains inactive`);
  }
});

test('safety settings extend workflow settings without losing execution order', () => {
  const workflow = { settings: { executionOrder: 'v1', timezone: 'Asia/Calcutta' } };
  assert.equal(applySafeExecutionSettings(workflow), workflow);
  assert.deepEqual(workflow.settings, {
    executionOrder: 'v1',
    timezone: 'Asia/Calcutta',
    ...SAFE_EXECUTION_SETTINGS,
  });
  assert.throws(() => applySafeExecutionSettings(null), /workflow object/);
});
