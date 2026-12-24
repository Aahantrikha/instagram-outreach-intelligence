const fs = require('node:fs');
const path = require('node:path');
const { applySafeExecutionSettings } = require('./workflow-safety-settings.cjs');

const root = path.join(__dirname, '..');
const code = filename => fs.readFileSync(path.join(root, 'workflows', filename), 'utf8').replace(/\r\n/g, '\n').trim();
const sheetId = { __rl: true, mode: 'list', value: 'REPLACE_WITH_GOOGLE_SHEET_ID' };
const sheetName = value => ({ __rl: true, mode: 'name', value });
const credential = (type, name) => ({ [type]: { name } });
const leadColumns = [
  'lead_id', 'username', 'profile_url', 'display_name', 'bio', 'status', 'cohort', 'source', 'notes',
  'follower_count', 'following_count', 'metrics_source', 'metrics_observed_at', 'created_at', 'updated_at',
  'last_contacted_at', 'last_replied_at', 'next_follow_up_at', 'instagram_account_id', 'post_count',
  'follower_source', 'follower_observed_at', 'following_source', 'following_observed_at',
  'post_source', 'post_observed_at', 'bio_source', 'bio_observed_at',
  'display_name_source', 'display_name_observed_at', 'instagram_account_id_source', 'instagram_account_id_observed_at',
  'account_type', 'account_type_source', 'account_type_observed_at', 'is_verified', 'verified_source', 'verified_observed_at',
  'follower_following_ratio', 'ratio_source', 'ratio_observed_at',
];
const leadSchema = leadColumns.map(id => ({
  id,
  displayName: id,
  required: false,
  display: true,
  type: 'string',
  canBeUsedToMatch: id === 'lead_id',
}));

const nodes = [
  {
    parameters: {
      httpMethod: 'POST',
      path: 'outreach/profile-enrichment',
      authentication: 'headerAuth',
      responseMode: 'responseNode',
      options: {},
    },
    id: 'c25a9c99-13ad-47b8-9a46-0801010577a0',
    name: 'Profile Enrichment Webhook',
    type: 'n8n-nodes-base.webhook',
    typeVersion: 2,
    position: [220, 320],
    credentials: credential('httpHeaderAuth', 'Outreach webhook token'),
    webhookId: '61ef2cb0-3394-4784-9cd0-d21a53783f36',
  },
  {
    parameters: { mode: 'runOnceForEachItem', jsCode: code('profile-enrichment-validate.js') },
    id: '8eae6da9-3323-4a2b-8e63-2e867ece62b6',
    name: 'Validate Request',
    type: 'n8n-nodes-base.code',
    typeVersion: 2,
    position: [430, 320],
  },
  {
    parameters: {
      authentication: 'oAuth2',
      resource: 'sheet',
      operation: 'read',
      documentId: sheetId,
      sheetName: sheetName('Leads'),
      filtersUI: { values: [{ lookupColumn: 'username', lookupValue: "={{ $('Validate Request').first().json.username }}" }] },
      options: { returnFirstMatch: false },
    },
    id: '4cffbbd9-c704-4863-a5d1-73be2d3d4796',
    name: 'Find Existing Lead',
    type: 'n8n-nodes-base.googleSheets',
    typeVersion: 4.7,
    position: [650, 320],
    credentials: credential('googleSheetsOAuth2Api', 'Google Sheets account'),
    alwaysOutputData: true,
  },
  {
    parameters: { mode: 'runOnceForAllItems', jsCode: code('profile-enrichment-resolve-lead.js') },
    id: 'ef879240-177b-4e68-b5b4-51995fd5f49d',
    name: 'Resolve Existing Lead',
    type: 'n8n-nodes-base.code',
    typeVersion: 2,
    position: [870, 320],
  },
  {
    parameters: {
      conditions: {
        options: { caseSensitive: true, leftValue: '', typeValidation: 'strict', version: 2 },
        conditions: [{
          id: '5b9736ab-4573-4f25-9739-bafceba7991f',
          leftValue: '={{ $json.status }}',
          rightValue: 'identity_conflict',
          operator: { type: 'string', operation: 'equals' },
        }],
        combinator: 'and',
      },
    },
    id: '2e083c98-e83c-489a-9bce-f5cbe785695b',
    name: 'Lead Identity Conflict?',
    type: 'n8n-nodes-base.if',
    typeVersion: 2.2,
    position: [1090, 320],
  },
  {
    parameters: {
      conditions: {
        options: { caseSensitive: true, leftValue: '', typeValidation: 'strict', version: 2 },
        conditions: [{
          id: '70c640ab-780f-4957-931f-355527a1ea82',
          leftValue: '={{ $json.lead_id }}',
          rightValue: '',
          operator: { type: 'string', operation: 'notEmpty' },
        }],
        combinator: 'and',
      },
    },
    id: 'c5a03c5f-8c93-45b6-9a3e-690915f4500c',
    name: 'Lead Exists?',
    type: 'n8n-nodes-base.if',
    typeVersion: 2.2,
    position: [1310, 320],
  },
  {
    parameters: {
      method: 'GET',
      url: "={{ 'https://graph.facebook.com/v27.0/' + $('Validate Request').first().json.caller_instagram_account_id }}",
      authentication: 'genericCredentialType',
      genericAuthType: 'httpBearerAuth',
      sendQuery: true,
      specifyQuery: 'keypair',
      queryParameters: {
        parameters: [{
          name: 'fields',
          value: "={{ 'business_discovery.username(' + $('Validate Request').first().json.username + '){username,id,biography,followers_count,media_count}' }}",
        }],
      },
      options: { timeout: 30000, response: { response: { responseFormat: 'json', neverError: true } } },
    },
    id: 'ee370b9f-4196-41e0-bf89-6862c0616b54',
    name: 'Fetch Business Discovery',
    type: 'n8n-nodes-base.httpRequest',
    typeVersion: 4.2,
    position: [1090, 240],
    credentials: credential('httpBearerAuth', 'Meta Facebook User Access Token'),
  },
  {
    parameters: { mode: 'runOnceForEachItem', jsCode: code('profile-enrichment-normalize.js') },
    id: '25ab55a9-1bed-4679-88bf-1648bc7e67a8',
    name: 'Normalize Business Discovery',
    type: 'n8n-nodes-base.code',
    typeVersion: 2,
    position: [1310, 240],
  },
  {
    parameters: {
      conditions: {
        options: { caseSensitive: true, leftValue: '', typeValidation: 'strict', version: 2 },
        conditions: [{
          id: '4b3420d4-a3a4-41dd-9494-69c0a326ec82',
          leftValue: '={{ $json.status }}',
          rightValue: 'ok',
          operator: { type: 'string', operation: 'equals' },
        }],
        combinator: 'and',
      },
    },
    id: '250bd15b-d55f-40b6-a76b-74db9f3e19df',
    name: 'Supported Data Available?',
    type: 'n8n-nodes-base.if',
    typeVersion: 2.2,
    position: [1530, 240],
  },
  {
    parameters: { mode: 'runOnceForAllItems', jsCode: code('profile-enrichment-merge.js') },
    id: '95ed8d1e-8067-46f2-a285-b99109a24a2c',
    name: 'Merge Existing Lead',
    type: 'n8n-nodes-base.code',
    typeVersion: 2,
    position: [1750, 160],
  },
  {
    parameters: {
      conditions: {
        options: { caseSensitive: true, leftValue: '', typeValidation: 'strict', version: 2 },
        conditions: [{
          id: '6677f363-94c4-45f3-8a89-2bb5fc134305',
          leftValue: '={{ $json.status }}',
          rightValue: 'identity_conflict',
          operator: { type: 'string', operation: 'equals' },
        }],
        combinator: 'and',
      },
    },
    id: '8c7d1883-8c89-4867-a7a0-0d043a3a8f30',
    name: 'Merged Identity Conflict?',
    type: 'n8n-nodes-base.if',
    typeVersion: 2.2,
    position: [1970, 160],
  },
  {
    parameters: {
      authentication: 'oAuth2',
      resource: 'sheet',
      operation: 'appendOrUpdate',
      documentId: sheetId,
      sheetName: sheetName('Leads'),
      columns: {
        mappingMode: 'defineBelow',
        value: Object.fromEntries(leadColumns.map(name => [name, `={{ $json.${name} }}`])),
        matchingColumns: ['lead_id'],
        schema: leadSchema,
      },
      options: {},
    },
    id: 'd7186d8f-83a3-4fdc-8932-359a5579137e',
    name: 'Upsert Enriched Lead',
    type: 'n8n-nodes-base.googleSheets',
    typeVersion: 4.7,
    position: [2190, 160],
    credentials: credential('googleSheetsOAuth2Api', 'Google Sheets account'),
  },
  {
    parameters: {
      conditions: {
        options: { caseSensitive: true, leftValue: '', typeValidation: 'strict', version: 2 },
        conditions: [{ id: '5e4df58a-c6f8-46de-9ae9-38f4cbc2f181', leftValue: "={{ $('Normalize Business Discovery').first().json.follower_count !== null || $('Normalize Business Discovery').first().json.post_count !== null }}", rightValue: true, operator: { type: 'boolean', operation: 'true', singleValue: true } }],
        combinator: 'and',
      },
    },
    id: 'e0b3e25d-e8cd-4d93-b0a4-ffb587c45865',
    name: 'Metrics Available?',
    type: 'n8n-nodes-base.if',
    typeVersion: 2.2,
    position: [2190, 160],
  },
  {
    parameters: { mode: 'runOnceForAllItems', jsCode: code('profile-enrichment-metrics.js') },
    id: 'd22d4d52-3e77-47dc-8788-7d3ec22a924d',
    name: 'Build Metric Observations',
    type: 'n8n-nodes-base.code',
    typeVersion: 2,
    position: [2410, 160],
  },
  {
    parameters: {
      authentication: 'oAuth2',
      resource: 'sheet',
      operation: 'appendOrUpdate',
      documentId: sheetId,
      sheetName: sheetName('MetricHistory'),
      columns: { mappingMode: 'autoMapInputData', value: {}, matchingColumns: ['metric_observation_id'], schema: [] },
      options: {},
    },
    id: '09be01ca-630d-41ad-a5c5-65db5f263740',
    name: 'Upsert Metric History',
    type: 'n8n-nodes-base.googleSheets',
    typeVersion: 4.7,
    position: [2630, 160],
    credentials: credential('googleSheetsOAuth2Api', 'Google Sheets account'),
  },
  {
    parameters: {
      respondWith: 'json',
      responseBody: "={{ {ok:true,status:'updated',username:$('Normalize Business Discovery').first().json.username,lead_id:$('Merge Existing Lead').first().json.lead_id,followers:$('Normalize Business Discovery').first().json.follower_count,posts:$('Normalize Business Discovery').first().json.post_count,observed_at:$('Normalize Business Discovery').first().json.observed_at} }}",
      options: { responseCode: 200 },
    },
    id: 'c758c8b1-3ae7-41ca-8e93-18495dcc8b87',
    name: 'Respond Success',
    type: 'n8n-nodes-base.respondToWebhook',
    typeVersion: 1.1,
    position: [2850, 160],
  },
  {
    parameters: {
      respondWith: 'json',
      responseBody: "={{ {ok:false,status:'lead_not_found',username:$('Validate Request').first().json.username} }}",
      options: { responseCode: 404 },
    },
    id: 'd8456e8b-30ad-49bf-b644-dad5aaf27ef8',
    name: 'Respond Lead Not Found',
    type: 'n8n-nodes-base.respondToWebhook',
    typeVersion: 1.1,
    position: [1090, 400],
  },
  {
    parameters: {
      respondWith: 'json',
      responseBody: "={{ {ok:false,status:'identity_conflict',reason:$json.reason,username:$json.username,request_id:$json.request_id} }}",
      options: { responseCode: 409 },
    },
    id: '28a50cf2-2618-4820-8c4d-08ac2c916117',
    name: 'Respond Identity Conflict',
    type: 'n8n-nodes-base.respondToWebhook',
    typeVersion: 1.1,
    position: [1310, 480],
  },
  {
    parameters: {
      respondWith: 'json',
      responseBody: '={{ {ok:false,status:$json.status,reason:$json.reason,username:$json.username,request_id:$json.request_id} }}',
      options: { responseCode: 200 },
    },
    id: '182dd406-6a61-4bb5-a903-3e37419ee9b0',
    name: 'Respond Unavailable',
    type: 'n8n-nodes-base.respondToWebhook',
    typeVersion: 1.1,
    position: [1750, 320],
  },
];

const connections = {
  'Profile Enrichment Webhook': { main: [[{ node: 'Validate Request', type: 'main', index: 0 }]] },
  'Validate Request': { main: [[{ node: 'Find Existing Lead', type: 'main', index: 0 }]] },
  'Find Existing Lead': { main: [[{ node: 'Resolve Existing Lead', type: 'main', index: 0 }]] },
  'Resolve Existing Lead': { main: [[{ node: 'Lead Identity Conflict?', type: 'main', index: 0 }]] },
  'Lead Identity Conflict?': { main: [
    [{ node: 'Respond Identity Conflict', type: 'main', index: 0 }],
    [{ node: 'Lead Exists?', type: 'main', index: 0 }],
  ] },
  'Lead Exists?': { main: [
    [{ node: 'Fetch Business Discovery', type: 'main', index: 0 }],
    [{ node: 'Respond Lead Not Found', type: 'main', index: 0 }],
  ] },
  'Fetch Business Discovery': { main: [[{ node: 'Normalize Business Discovery', type: 'main', index: 0 }]] },
  'Normalize Business Discovery': { main: [[{ node: 'Supported Data Available?', type: 'main', index: 0 }]] },
  'Supported Data Available?': { main: [
    [{ node: 'Merge Existing Lead', type: 'main', index: 0 }],
    [{ node: 'Respond Unavailable', type: 'main', index: 0 }],
  ] },
  'Merge Existing Lead': { main: [[{ node: 'Merged Identity Conflict?', type: 'main', index: 0 }]] },
  'Merged Identity Conflict?': { main: [
    [{ node: 'Respond Identity Conflict', type: 'main', index: 0 }],
    [{ node: 'Upsert Enriched Lead', type: 'main', index: 0 }],
  ] },
  'Upsert Enriched Lead': { main: [[{ node: 'Metrics Available?', type: 'main', index: 0 }]] },
  'Metrics Available?': { main: [[{ node: 'Build Metric Observations', type: 'main', index: 0 }], [{ node: 'Respond Success', type: 'main', index: 0 }]] },
  'Build Metric Observations': { main: [[{ node: 'Upsert Metric History', type: 'main', index: 0 }]] },
  'Upsert Metric History': { main: [[{ node: 'Respond Success', type: 'main', index: 0 }]] },
};

const workflow = {
  name: 'Outreach CRM - Official Profile Enrichment (Business Discovery)',
  nodes,
  connections,
  active: false,
  settings: { executionOrder: 'v1' },
  versionId: '1b35e99c-a60c-43c6-87fc-78bff4a0e689',
  meta: { templateCredsSetupCompleted: false },
  tags: [],
};

applySafeExecutionSettings(workflow);
fs.writeFileSync(path.join(root, 'workflows', 'profile-enrichment.json'), `${JSON.stringify(workflow, null, 2)}\n`);
