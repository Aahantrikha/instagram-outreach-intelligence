'use strict';

const fs = require('node:fs');
const path = require('node:path');
const root = path.join(__dirname, '..');
const { applySafeExecutionSettings } = require('./workflow-safety-settings.cjs');
const workflowPath = path.join(root, 'workflows', 'meta-message-events.json');
const workflow = JSON.parse(fs.readFileSync(workflowPath, 'utf8'));
if (workflow.active !== false) throw new Error('Refusing to build an active Meta workflow export');

const node = name => {
  const found = workflow.nodes.find(candidate => candidate.name === name);
  if (!found) throw new Error(`Missing workflow node: ${name}`);
  return found;
};
const source = filename => fs.readFileSync(path.join(root, 'workflows', filename), 'utf8').replace(/\r\n/g, '\n').trimEnd();
const classifierSource = fs.readFileSync(path.join(root, 'extension', 'crm-logic.js'), 'utf8').replace(/\r\n/g, '\n').trimEnd();
const aggregateSource = source('meta-message-events-context-aggregate.js');

node('Validate Message Events').parameters.jsCode = source('meta-message-events-validate.js');
node('Validate Message Events').parameters.mode = 'runOnceForAllItems';
node('Attach Lead Identity').parameters.jsCode = source('meta-message-events-identity.js');
node('Preserve Human Review Fields').parameters.jsCode = source('meta-message-events-preserve-review.js');
node('Build Follow-up Draft').parameters.jsCode = source('meta-message-events-draft.js');
node('Preserve Human Draft State').parameters.jsCode = source('meta-message-events-preserve-draft.js');
node('Prepare Suppression Record').parameters.jsCode = source('meta-message-events-suppression.js');
node('Collect Contact Draft Cancellations').parameters.jsCode = source('meta-message-events-cancel-drafts.js');

const classifierNodeCode = source('meta-message-events-classify.js').replace('/*__SHARED_CLASSIFIER_SOURCE__*/', classifierSource);
if (classifierNodeCode.includes('/*__SHARED_CLASSIFIER_SOURCE__*/')) throw new Error('Failed to inject shared classifier source');
const classifyNode = workflow.nodes.find(candidate => candidate.name === 'Classify Message Events');
if (classifyNode) {
  classifyNode.parameters.jsCode = classifierNodeCode;
  classifyNode.parameters.mode = 'runOnceForAllItems';
} else {
  workflow.nodes.push({
    parameters: { mode: 'runOnceForAllItems', jsCode: classifierNodeCode },
    id: '90b96f8b-499c-4c6b-bd75-7c1d74711a27',
    name: 'Classify Message Events',
    type: 'n8n-nodes-base.code',
    typeVersion: 2,
    position: [660, 500],
  });
}
workflow.connections['Validate Message Events'] = { main: [[{ node: 'Classify Message Events', type: 'main', index: 0 }]] };
workflow.connections['Classify Message Events'] = { main: [[{ node: 'Find Authorized Identity', type: 'main', index: 0 }]] };

const googleSheetsRead = (id, name, sheet, filters, returnFirstMatch, position) => ({
  parameters: {
    authentication: 'oAuth2',
    resource: 'sheet',
    operation: 'read',
    documentId: { __rl: true, mode: 'list', value: 'REPLACE_WITH_GOOGLE_SHEET_ID' },
    sheetName: { __rl: true, mode: 'name', value: sheet },
    ...(filters.length ? { filtersUI: { values: filters } } : {}),
    ...(filters.length > 1 ? { combineFilters: 'AND' } : {}),
    options: { returnFirstMatch },
  },
  id,
  name,
  type: 'n8n-nodes-base.googleSheets',
  typeVersion: 4.7,
  position,
  alwaysOutputData: true,
});
const addNode = value => {
  const existing = workflow.nodes.find(candidate => candidate.name === value.name);
  if (existing) Object.assign(existing, value);
  else workflow.nodes.push(value);
};
addNode(googleSheetsRead('add48b4f-e038-42a6-ad1f-020997391df4', 'Find Lead Profile For Draft', 'Leads', [
  { lookupColumn: 'lead_id', lookupValue: "={{ $('Preserve Human Review Fields').item.json.lead_id }}" },
], true, [2220, 300]));
addNode(googleSheetsRead('2eb2fc19-9419-4be5-a64d-2c37ae4a0b01', 'Find Contact Message History For Draft', 'MessageEvents', [
  { lookupColumn: 'account_id', lookupValue: "={{ $('Preserve Human Review Fields').item.json.account_id }}" },
  { lookupColumn: 'platform_user_id', lookupValue: "={{ $('Preserve Human Review Fields').item.json.platform_user_id }}" },
], false, [2440, 300]));
addNode(googleSheetsRead('5e1e8da8-001a-42d5-a94c-08ae6c49e090', 'Find Prior Outreach For Draft', 'OutreachHistory', [
  { lookupColumn: 'lead_id', lookupValue: '={{ $json.context_event.lead_id }}' },
], false, [2880, 300]));
addNode(googleSheetsRead('65f26e23-9754-424d-bdde-1eb479237ca5', 'Read Draft Configuration', 'Configuration', [], false, [3320, 300]));
addNode(googleSheetsRead('04b70db2-6e30-48f2-974b-22e18b01aa30', 'Find Exact Original Outreach', 'OutreachHistory', [
  { lookupColumn: 'provider_message_id', lookupValue: "={{ $('Attach Lead Identity').item.json.reply_to_message_id }}" },
  { lookupColumn: 'lead_id', lookupValue: "={{ $('Attach Lead Identity').item.json.lead_id }}" },
  { lookupColumn: 'account_id', lookupValue: "={{ $('Attach Lead Identity').item.json.account_id }}" },
  { lookupColumn: 'platform_user_id', lookupValue: "={{ $('Attach Lead Identity').item.json.platform_user_id }}" },
  { lookupColumn: 'event_type', lookupValue: 'sent_manual' },
  { lookupColumn: 'outcome', lookupValue: 'sent' },
], true, [1340, 500]));
addNode({
  parameters: { mode: 'runOnceForEachItem', jsCode: source('meta-message-events-link-outreach.js') },
  id: '74b8504f-6fcf-413d-a092-f8ee187f8ad7',
  name: 'Attach Original Outreach Link',
  type: 'n8n-nodes-base.code',
  typeVersion: 2,
  position: [1560, 500],
});
workflow.connections['Attach Lead Identity'] = { main: [[{ node: 'Find Exact Original Outreach', type: 'main', index: 0 }]] };
workflow.connections['Find Exact Original Outreach'] = { main: [[{ node: 'Attach Original Outreach Link', type: 'main', index: 0 }]] };
workflow.connections['Attach Original Outreach Link'] = { main: [[{ node: 'Find Existing Message', type: 'main', index: 0 }]] };
const aggregateNode = (id, name, field, position) => ({
  parameters: { mode: 'runOnceForAllItems', jsCode: aggregateSource.replace('/*__CONTEXT_FIELD__*/', field) },
  id,
  name,
  type: 'n8n-nodes-base.code',
  typeVersion: 2,
  position,
});
const contextTagNode = (id, name, filename, position) => ({
  parameters: { mode: 'runOnceForEachItem', jsCode: source(filename) },
  id,
  name,
  type: 'n8n-nodes-base.code',
  typeVersion: 2,
  position,
});
addNode(contextTagNode('0e9a962f-7b37-4750-b1fa-852c3df21f6f', 'Tag Message History For Draft', 'meta-message-events-tag-message-context.js', [2550, 300]));
addNode(contextTagNode('aeb23632-753f-4442-ac1b-5358bb9cf4d2', 'Tag Prior Outreach For Draft', 'meta-message-events-tag-outreach-context.js', [2990, 300]));
addNode(contextTagNode('9207aada-34d6-4ba1-a234-fe455124bf31', 'Tag Draft Configuration For Draft', 'meta-message-events-tag-config-context.js', [3430, 300]));
addNode(aggregateNode('f56ed96c-8455-433f-b89a-b775864b5042', 'Bundle Contact Message History For Draft', 'message_history', [2660, 300]));
addNode(aggregateNode('ab64d857-b244-4c35-8566-5608e0d0cfdc', 'Bundle Prior Outreach For Draft', 'prior_outreach', [3100, 300]));
addNode(aggregateNode('e79516dd-581c-4734-af05-51a9f2ef654f', 'Bundle Draft Configuration', 'draft_configuration', [3540, 300]));
addNode({
  parameters: { mode: 'runOnceForEachItem', jsCode: source('meta-message-events-personalize.js') },
  id: '8c6a6010-c8c1-4e60-9784-d33955203a75',
  name: 'Personalize Follow-up Draft',
  type: 'n8n-nodes-base.code',
  typeVersion: 2,
  position: [3760, 300],
});
workflow.connections['Needs Follow-up Draft'] = { main: [
  [{ node: 'Find Lead Profile For Draft', type: 'main', index: 0 }],
  [{ node: 'Find Existing Suppression Record', type: 'main', index: 0 }],
] };
workflow.connections['Find Lead Profile For Draft'] = { main: [[{ node: 'Find Contact Message History For Draft', type: 'main', index: 0 }]] };
workflow.connections['Find Contact Message History For Draft'] = { main: [[{ node: 'Bundle Contact Message History For Draft', type: 'main', index: 0 }]] };
workflow.connections['Find Contact Message History For Draft'] = { main: [[{ node: 'Tag Message History For Draft', type: 'main', index: 0 }]] };
workflow.connections['Tag Message History For Draft'] = { main: [[{ node: 'Bundle Contact Message History For Draft', type: 'main', index: 0 }]] };
workflow.connections['Bundle Contact Message History For Draft'] = { main: [[{ node: 'Find Prior Outreach For Draft', type: 'main', index: 0 }]] };
workflow.connections['Find Prior Outreach For Draft'] = { main: [[{ node: 'Tag Prior Outreach For Draft', type: 'main', index: 0 }]] };
workflow.connections['Tag Prior Outreach For Draft'] = { main: [[{ node: 'Bundle Prior Outreach For Draft', type: 'main', index: 0 }]] };
workflow.connections['Bundle Prior Outreach For Draft'] = { main: [[{ node: 'Read Draft Configuration', type: 'main', index: 0 }]] };
workflow.connections['Read Draft Configuration'] = { main: [[{ node: 'Tag Draft Configuration For Draft', type: 'main', index: 0 }]] };
workflow.connections['Tag Draft Configuration For Draft'] = { main: [[{ node: 'Bundle Draft Configuration', type: 'main', index: 0 }]] };
workflow.connections['Bundle Draft Configuration'] = { main: [[{ node: 'Personalize Follow-up Draft', type: 'main', index: 0 }]] };
workflow.connections['Personalize Follow-up Draft'] = { main: [[{ node: 'Find Existing Draft', type: 'main', index: 0 }]] };
workflow.nodes.find(candidate => candidate.name === 'Find Existing Draft').position = [3980, 300];
workflow.nodes.find(candidate => candidate.name === 'Preserve Human Draft State').position = [4200, 300];
workflow.nodes.find(candidate => candidate.name === 'Upsert Follow-up Draft').position = [4420, 300];

const headers = fs.readFileSync(path.join(root, 'docs', 'MessageEvents.csv'), 'utf8').trim().split(',');
const required = ['provider_event_id', 'classification', 'classification_confidence', 'classification_source', 'classification_reviewed', 'triage_schema_version', 'intent', 'sentiment', 'summary', 'follow_up_needed', 'suggested_follow_up_date', 'priority', 'suggested_reply', 'reply_to_message_id', 'original_outreach_id', 'linkage_source', 'response_time_seconds', 'response_time_source'];
for (const field of required) if (!headers.includes(field)) throw new Error(`MessageEvents.csv is missing required field ${field}`);
node('Upsert Message Events').parameters.columns.schema = headers.map(id => ({
  id,
  displayName: id,
  required: false,
  display: true,
  // n8n's Google Sheets v4.7 resource mapper describes discovered header
  // columns as strings; keep the imported schema consistent with that source.
  type: 'string',
  canBeUsedToMatch: id === 'provider_event_id',
}));
node('Upsert Message Events').parameters.columns.matchingColumns = ['provider_event_id'];

applySafeExecutionSettings(workflow);
fs.writeFileSync(workflowPath, `${JSON.stringify(workflow, null, 2)}\n`);
