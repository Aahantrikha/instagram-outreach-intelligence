const fs = require('node:fs');
const path = require('node:path');
const root = path.join(__dirname, '..');
const { applySafeExecutionSettings } = require('./workflow-safety-settings.cjs');
const workflowPath = path.join(root, 'workflows', 'lead-intake.json');
const workflow = JSON.parse(fs.readFileSync(workflowPath, 'utf8'));
const node = name => {
  const found = workflow.nodes.find(candidate => candidate.name === name);
  if (!found) throw new Error(`Missing required workflow node: ${name}`);
  return found;
};
const source = filename => fs.readFileSync(path.join(root, 'workflows', filename), 'utf8').replace(/\r\n/g, '\n').trimEnd();
const leadSheet = node('Upsert Lead').parameters;
const credential = { googleSheetsOAuth2Api: { name: 'Google Sheets account' } };

// The profile-enrichment workflow owns API bio observations. Lead intake must
// carry those columns through untouched so a new manual lead retry cannot erase them.
const leadSchemaById = new Map(leadSheet.columns.schema.map(column => [column.id, column]));
leadSheet.columns.matchingColumns = ['lead_id'];
leadSchemaById.get('lead_id').canBeUsedToMatch = true;
leadSchemaById.get('username').canBeUsedToMatch = false;
for (const id of [
  'bio_source', 'bio_observed_at', 'display_name_source', 'display_name_observed_at',
  'instagram_account_id_source', 'instagram_account_id_observed_at', 'account_type',
  'account_type_source', 'account_type_observed_at', 'is_verified', 'verified_source',
  'verified_observed_at', 'follower_following_ratio', 'ratio_source', 'ratio_observed_at',
]) {
  leadSheet.columns.value[id] = `={{ $json.${id} }}`;
  if (!leadSchemaById.has(id)) {
    const column = { id, displayName: id, required: false, display: true, type: 'string', canBeUsedToMatch: false };
    leadSheet.columns.schema.push(column);
    leadSchemaById.set(id, column);
  }
}

// Keep editable Code-node sources in sync with the importable export.
node('Lead Intake Webhook').parameters.responseMode = 'responseNode';
node('Normalize Lead').parameters.jsCode = source('lead-intake.js');
node('Merge Existing Lead').parameters.jsCode = source('lead-intake-merge.js');
node('Build Metric Observations').parameters.jsCode = source('lead-intake-metrics.js');
node('Find Existing Lead').parameters.filtersUI.values[0].lookupValue = "={{ $('Normalize Lead').first().json.previous_username || $('Normalize Lead').first().json.username }}";
node('Find Existing Lead').parameters.options.returnFirstMatch = false;

// Lead upsert continues into an optional initial-draft branch, then rejoins the
// existing metric-history dispatcher. Both draft-present and draft-blank paths
// reach exactly one response; no node sends outbound messages.
const historyHeaders = fs.readFileSync(path.join(root, 'docs', 'OutreachHistory.csv'), 'utf8').trim().split(',');
const historySchema = historyHeaders.map(id => ({ id, displayName: id, required: false, display: true, type: 'string', canBeUsedToMatch: id === 'outreach_id' }));
const existingNames = new Set(workflow.nodes.map(item => item.name));
const ensureNode = value => { if (!existingNames.has(value.name)) { workflow.nodes.push(value); existingNames.add(value.name); } };
const existingLeadTemplate = node('Find Existing Lead');
ensureNode({
  ...structuredClone(existingLeadTemplate),
  id: 'd0cd3bfb-7cf8-4d01-8f14-bd9a048c5aa1',
  name: 'Find Current Username Collision',
  position: [870, 420],
  parameters: {
    ...structuredClone(existingLeadTemplate.parameters),
    filtersUI: { values: [{ lookupColumn: 'username', lookupValue: "={{ $('Normalize Lead').first().json.username }}" }] },
    options: { returnFirstMatch: false },
  },
});
ensureNode({
  ...structuredClone(existingLeadTemplate),
  id: '3ed8e769-0839-4bdd-a5c9-07a83cfe3e0f',
  name: 'Find Existing Username Change',
  position: [1090, 560],
  parameters: {
    ...structuredClone(existingLeadTemplate.parameters),
    sheetName: { __rl: true, mode: 'name', value: 'UsernameHistory' },
    filtersUI: { combineFilters: 'AND', values: [
      { lookupColumn: 'previous_username', lookupValue: "={{ $('Normalize Lead').first().json.previous_username }}" },
      { lookupColumn: 'current_username', lookupValue: "={{ $('Normalize Lead').first().json.username }}" },
    ] },
    options: { returnFirstMatch: false },
  },
  alwaysOutputData: true,
});
ensureNode({
  parameters: { conditions: { options: { caseSensitive: true, leftValue: '', typeValidation: 'strict', version: 2 }, conditions: [{ id: 'a3612b12-7e4d-4cad-a9ac-6d713cf59b27', leftValue: '={{ $json.identity_conflict === true }}', rightValue: true, operator: { type: 'boolean', operation: 'true', singleValue: true } }], combinator: 'and' } },
  id: '48661fa9-b226-40e4-91f7-7f3542e54234',
  name: 'Identity Conflict?',
  type: 'n8n-nodes-base.if',
  typeVersion: 2.2,
  position: [1090, 420],
});
ensureNode({
  parameters: { respondWith: 'json', responseBody: "={{ {ok:false,status:'identity_conflict',message:$json.conflict_message || 'Review the lead identity before retrying.'} }}", options: { responseCode: 409 } },
  id: '9900f51e-5c47-49c1-b9ca-3558ab7af0a0',
  name: 'Respond Identity Conflict',
  type: 'n8n-nodes-base.respondToWebhook',
  typeVersion: 1.1,
  position: [1310, 400],
});
ensureNode({
  parameters: { conditions: { options: { caseSensitive: true, leftValue: '', typeValidation: 'strict', version: 2 }, conditions: [{ id: 'd21dbe17-d8dd-4b2e-9d4b-f29da58672bb', leftValue: "={{ $('Merge Existing Lead').first().json.username_changed === true }}", rightValue: true, operator: { type: 'boolean', operation: 'true', singleValue: true } }], combinator: 'and' } },
  id: '5968a01f-721b-42f5-b925-811b05fa2ded',
  name: 'Username Changed?',
  type: 'n8n-nodes-base.if',
  typeVersion: 2.2,
  position: [1310, 300],
});
const usernameHistoryHeaders = fs.readFileSync(path.join(root, 'docs', 'UsernameHistory.csv'), 'utf8').trim().split(',');
const usernameHistorySchema = usernameHistoryHeaders.map(id => ({ id, displayName: id, required: false, display: true, type: 'string', canBeUsedToMatch: id === 'username_change_id' }));
ensureNode({
  parameters: { mode: 'runOnceForAllItems', jsCode: source('lead-intake-username-history.js') },
  id: 'c5e9f11e-3cf2-4568-96aa-bb135489a750',
  name: 'Build Username Change Record',
  type: 'n8n-nodes-base.code',
  typeVersion: 2,
  position: [1530, 240],
});
ensureNode({
  parameters: { authentication: 'oAuth2', resource: 'sheet', operation: 'appendOrUpdate', documentId: leadSheet.documentId, sheetName: { __rl: true, mode: 'name', value: 'UsernameHistory' }, columns: { mappingMode: 'defineBelow', value: Object.fromEntries(usernameHistoryHeaders.map(field => [field, `={{ $json.${field} }}`])), matchingColumns: ['username_change_id'], schema: usernameHistorySchema }, options: {} },
  id: '2ad91465-a6dd-47be-92f9-7339843272b1',
  name: 'Upsert Username History',
  type: 'n8n-nodes-base.googleSheets',
  typeVersion: 4.7,
  position: [1750, 240],
  credentials: credential,
});
node('Find Current Username Collision').parameters.filtersUI.values[0].lookupValue = "={{ $('Normalize Lead').first().json.username }}";
node('Find Current Username Collision').parameters.options.returnFirstMatch = false;
node('Find Existing Username Change').parameters.filtersUI.combineFilters = 'AND';
node('Find Existing Username Change').parameters.options.returnFirstMatch = false;
node('Build Username Change Record').parameters.jsCode = source('lead-intake-username-history.js');
node('Upsert Username History').parameters.columns.matchingColumns = ['username_change_id'];
ensureNode({
  parameters: { mode: 'runOnceForAllItems', jsCode: source('lead-intake-restore-after-history.js') },
  id: '98f0a3c3-22ca-4a0f-86df-e3625952a934',
  name: 'Restore Lead After Username History',
  type: 'n8n-nodes-base.code',
  typeVersion: 2,
  position: [1970, 240],
});
node('Restore Lead After Username History').parameters.jsCode = source('lead-intake-restore-after-history.js');
ensureNode({
  parameters: { conditions: { options: { caseSensitive: true, leftValue: '', typeValidation: 'strict', version: 2 }, conditions: [{ id: '2d9121cc-3553-47da-8eac-6a633c5e2405', leftValue: "={{ $('Normalize Lead').first().json.initial_draft !== '' }}", rightValue: true, operator: { type: 'boolean', operation: 'true', singleValue: true } }], combinator: 'and' } },
  id: 'c2bc3247-b0fa-495e-a3dd-021aa32f80f5', name: 'Initial Draft Present?', type: 'n8n-nodes-base.if', typeVersion: 2.2, position: [1310, 520],
});
ensureNode({
  parameters: { authentication: 'oAuth2', resource: 'sheet', operation: 'read', documentId: leadSheet.documentId, sheetName: { __rl: true, mode: 'name', value: 'OutreachHistory' }, filtersUI: { values: [{ lookupColumn: 'outreach_id', lookupValue: "={{ $('Merge Existing Lead').first().json.lead_id + '|initial_draft' }}" }] }, options: { returnFirstMatch: true } },
  id: '53772ac6-d1fc-4a76-b9af-0780b8570dfd', name: 'Find Existing Initial Draft', type: 'n8n-nodes-base.googleSheets', typeVersion: 4.7, position: [1530, 460], credentials: credential, alwaysOutputData: true,
});
ensureNode({
  parameters: { mode: 'runOnceForAllItems', jsCode: source('lead-intake-draft-merge.js') },
  id: 'b51f5f4b-b561-4de2-9b0b-5a2c64d069e9', name: 'Merge Existing Initial Draft', type: 'n8n-nodes-base.code', typeVersion: 2, position: [1750, 460],
});
node('Merge Existing Initial Draft').parameters.jsCode = source('lead-intake-draft-merge.js');
const draftValues = Object.fromEntries(historyHeaders.map(field => [field, `={{ $json.${field} }}`]));
ensureNode({
  parameters: { authentication: 'oAuth2', resource: 'sheet', operation: 'appendOrUpdate', documentId: leadSheet.documentId, sheetName: { __rl: true, mode: 'name', value: 'OutreachHistory' }, columns: { mappingMode: 'defineBelow', value: draftValues, matchingColumns: ['outreach_id'], schema: historySchema }, options: {} },
  id: '94d187bf-2685-42e8-b859-d71be3063955', name: 'Upsert Initial Draft', type: 'n8n-nodes-base.googleSheets', typeVersion: 4.7, position: [1970, 460], credentials: credential,
});

const metricMapping = node('Upsert Metric History').parameters.columns;
const metricHeaders = fs.readFileSync(path.join(root, 'docs', 'MetricHistory.csv'), 'utf8').trim().split(',');
const metricOld = new Map(metricMapping.schema.map(column => [column.id, column]));
metricMapping.schema = metricHeaders.map(id => metricOld.get(id) || ({ id, displayName: id, required: false, display: true, type: 'string', canBeUsedToMatch: id === 'metric_observation_id' }));

workflow.connections['Find Existing Lead'] = { main: [[{ node: 'Find Current Username Collision', type: 'main', index: 0 }]] };
workflow.connections['Find Current Username Collision'] = { main: [[{ node: 'Find Existing Username Change', type: 'main', index: 0 }]] };
workflow.connections['Find Existing Username Change'] = { main: [[{ node: 'Merge Existing Lead', type: 'main', index: 0 }]] };
workflow.connections['Merge Existing Lead'] = { main: [[{ node: 'Identity Conflict?', type: 'main', index: 0 }]] };
workflow.connections['Identity Conflict?'] = { main: [
  [{ node: 'Respond Identity Conflict', type: 'main', index: 0 }],
  [{ node: 'Username Changed?', type: 'main', index: 0 }],
] };
workflow.connections['Username Changed?'] = { main: [
  [{ node: 'Build Username Change Record', type: 'main', index: 0 }],
  [{ node: 'Upsert Lead', type: 'main', index: 0 }],
] };
workflow.connections['Upsert Lead'] = { main: [[{ node: 'Initial Draft Present?', type: 'main', index: 0 }]] };
workflow.connections['Build Username Change Record'] = { main: [[{ node: 'Upsert Username History', type: 'main', index: 0 }]] };
workflow.connections['Upsert Username History'] = { main: [[{ node: 'Restore Lead After Username History', type: 'main', index: 0 }]] };
workflow.connections['Restore Lead After Username History'] = { main: [[{ node: 'Upsert Lead', type: 'main', index: 0 }]] };
workflow.connections['Initial Draft Present?'] = { main: [
  [{ node: 'Find Existing Initial Draft', type: 'main', index: 0 }],
  [{ node: 'Build Metric Observations', type: 'main', index: 0 }],
] };
workflow.connections['Find Existing Initial Draft'] = { main: [[{ node: 'Merge Existing Initial Draft', type: 'main', index: 0 }]] };
workflow.connections['Merge Existing Initial Draft'] = { main: [[{ node: 'Upsert Initial Draft', type: 'main', index: 0 }]] };
workflow.connections['Upsert Initial Draft'] = { main: [[{ node: 'Build Metric Observations', type: 'main', index: 0 }]] };

applySafeExecutionSettings(workflow);
fs.writeFileSync(workflowPath, `${JSON.stringify(workflow, null, 2)}\n`);
