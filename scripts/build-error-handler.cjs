'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { applySafeExecutionSettings } = require('./workflow-safety-settings.cjs');
const root = path.join(__dirname, '..');
const workflowDir = path.join(root, 'workflows');
const sourcePath = path.join(workflowDir, 'error-handler-normalize.js');
const outputPath = path.join(workflowDir, 'error-handler.json');
const inputWorkflowPaths = [
  'lead-intake.json',
  'profile-enrichment.json',
  'meta-message-events.json',
  'meta-read-receipts.json',
];
const inputs = inputWorkflowPaths.map(filename => JSON.parse(fs.readFileSync(path.join(workflowDir, filename), 'utf8')));
const allowedWorkflows = [...new Set(inputs.map(workflow => workflow.name))].sort();
const allowedNodes = [...new Set(inputs.flatMap(workflow => workflow.nodes.map(node => node.name)))].sort();

let code = fs.readFileSync(sourcePath, 'utf8').trimEnd();
code = code.replace('/*__ALLOWED_WORKFLOWS__*/', JSON.stringify(allowedWorkflows));
code = code.replace('/*__ALLOWED_NODES__*/', JSON.stringify(allowedNodes));
if (code.includes('/*__ALLOWED_')) throw new Error('Failed to inject allowlists into Error Log normalizer');

const profileWorkflow = JSON.parse(fs.readFileSync(path.join(workflowDir, 'profile-enrichment.json'), 'utf8'));
const sheetsTemplate = profileWorkflow.nodes.find(node => node.name === 'Upsert Enriched Lead');
if (!sheetsTemplate) throw new Error('Missing Google Sheets append-or-update template');
const columns = [
  'error_id', 'occurred_at', 'workflow_name', 'node_name',
  'execution_id', 'error_code', 'retryable', 'resolution_status',
];
const sheetNode = structuredClone(sheetsTemplate);
sheetNode.id = 'bdbb6ce1-0189-420e-8d9d-2b3cfdd85e29';
sheetNode.name = 'Upsert Redacted Error Log';
sheetNode.position = [640, 300];
sheetNode.parameters.sheetName.value = 'Error Log';
sheetNode.parameters.columns.value = Object.fromEntries(columns.map(field => [field, `={{ $json.${field} }}`]));
sheetNode.parameters.columns.matchingColumns = ['error_id'];
sheetNode.parameters.columns.schema = columns.map(id => ({
  id,
  displayName: id,
  required: false,
  display: true,
  type: 'string',
  canBeUsedToMatch: id === 'error_id',
}));

const output = {
  name: 'Outreach CRM - Redacted Error Log',
  nodes: [
    {
      parameters: {},
      id: '14e6429d-3862-45c5-9616-fb98f7e85b02',
      name: 'Error Trigger',
      type: 'n8n-nodes-base.errorTrigger',
      typeVersion: 1,
      position: [260, 300],
    },
    {
      parameters: { mode: 'runOnceForEachItem', jsCode: code },
      id: '32850643-a513-44a9-8e18-0a0d3e72ebf8',
      name: 'Project Safe Error Fields',
      type: 'n8n-nodes-base.code',
      typeVersion: 2,
      position: [450, 300],
    },
    sheetNode,
  ],
  connections: {
    'Error Trigger': { main: [[{ node: 'Project Safe Error Fields', type: 'main', index: 0 }]] },
    'Project Safe Error Fields': { main: [[{ node: 'Upsert Redacted Error Log', type: 'main', index: 0 }]] },
  },
  active: false,
  settings: { executionOrder: 'v1' },
  versionId: '403be8f4-8930-4dd6-bd51-98dc8455293b',
  meta: { templateCredsSetupCompleted: false },
  pinData: {},
  tags: [],
};

applySafeExecutionSettings(output);
fs.writeFileSync(outputPath, `${JSON.stringify(output, null, 2)}\n`);
