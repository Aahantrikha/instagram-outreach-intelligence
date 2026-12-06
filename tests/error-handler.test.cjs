'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const vm = require('node:vm');

const root = path.join(__dirname, '..');
const workflowDir = path.join(root, 'workflows');
const workflow = JSON.parse(fs.readFileSync(path.join(workflowDir, 'error-handler.json'), 'utf8'));
const byName = name => workflow.nodes.find(node => node.name === name);
const run = event => {
  const source = byName('Project Safe Error Fields').parameters.jsCode;
  return vm.runInNewContext(`(() => { ${source} })()`, { $json: event, Date }).json;
};

test('redacted Error Log workflow is inactive, connected, and idempotent by execution ID', () => {
  assert.equal(workflow.active, false);
  assert.equal(workflow.settings.saveDataSuccessExecution, 'none');
  assert.equal(workflow.settings.saveDataErrorExecution, 'none');
  assert.equal(workflow.settings.saveManualExecutions, false);
  assert.equal(byName('Error Trigger').type, 'n8n-nodes-base.errorTrigger');
  assert.deepEqual(workflow.connections['Error Trigger'].main[0][0].node, 'Project Safe Error Fields');
  assert.deepEqual(workflow.connections['Project Safe Error Fields'].main[0][0].node, 'Upsert Redacted Error Log');
  const sheet = byName('Upsert Redacted Error Log');
  assert.equal(sheet.parameters.sheetName.value, 'Error Log');
  assert.deepEqual(sheet.parameters.columns.matchingColumns, ['error_id']);
  assert.equal(sheet.parameters.columns.schema.map(field => field.id).join(','), 'error_id,occurred_at,workflow_name,node_name,execution_id,error_code,retryable,resolution_status');
  assert.equal(sheet.parameters.documentId.value, 'REPLACE_WITH_GOOGLE_SHEET_ID');

  const example = {
    execution: {
      id: 231,
      url: 'https://n8n.local/workflow/1/231',
      retryOf: '34',
      error: { message: 'SECRET bearer token and raw Instagram message', stack: 'private stack' },
      lastNodeExecuted: 'Upsert Enriched Lead',
      mode: 'manual',
      body: { message: 'private webhook text' },
    },
    workflow: { id: '4a34e63b-44b1-4586-8aa7-56ddf4ccf17c', name: 'Outreach CRM - Official Profile Enrichment (Business Discovery)' },
  };
  const first = run(example);
  const retry = run(example);
  assert.equal(first.error_id, '4a34e63b-44b1-4586-8aa7-56ddf4ccf17c|231');
  assert.equal(retry.error_id, first.error_id);
  assert.equal(first.workflow_name, example.workflow.name);
  assert.equal(first.node_name, 'Upsert Enriched Lead');
  assert.equal(first.error_code, 'workflow_execution_failed');
  assert.equal(first.retryable, 'unknown');
  assert.equal(first.resolution_status, 'open');
  assert.ok(Number.isFinite(Date.parse(first.occurred_at)));
  assert.doesNotMatch(JSON.stringify(first), /SECRET|private|bearer|https?:|stack/i);
  assert.equal(Object.hasOwn(first, 'message'), false);
  assert.equal(Object.hasOwn(first, 'error'), false);
});

test('unknown workflow and node labels are replaced and missing IDs fail closed', () => {
  const safe = run({ execution: { id: 'exec-1', lastNodeExecuted: 'token=secret' }, workflow: { id: 'workflow_1', name: 'token=secret' } });
  assert.equal(safe.workflow_name, 'Unrecognized workflow');
  assert.equal(safe.node_name, 'Unknown node');
  assert.doesNotMatch(JSON.stringify(safe), /token|secret/i);
  assert.throws(() => run({ execution: { id: 'https://example.com' }, workflow: { id: 'workflow_1', name: 'safe' } }), /stable execution identifiers/);
});

test('builder allowlists cover each exported workflow and node without raw message context', () => {
  const inputFiles = ['lead-intake.json', 'profile-enrichment.json', 'meta-message-events.json', 'meta-read-receipts.json'];
  const sourceWorkflows = inputFiles.map(file => JSON.parse(fs.readFileSync(path.join(workflowDir, file), 'utf8')));
  const workflowNames = new Set(sourceWorkflows.map(item => item.name));
  const nodeNames = new Set(sourceWorkflows.flatMap(item => item.nodes.map(node => node.name)));
  const source = byName('Project Safe Error Fields').parameters.jsCode;
  const workflowAllowlist = source.match(/const allowedWorkflows = (\[[^;]+\]);/);
  const nodeAllowlist = source.match(/const allowedNodes = (\[[^;]+\]);/);
  assert.ok(workflowAllowlist);
  assert.ok(nodeAllowlist);
  assert.deepEqual(new Set(JSON.parse(workflowAllowlist[1])), workflowNames);
  assert.deepEqual(new Set(JSON.parse(nodeAllowlist[1])), nodeNames);
});
