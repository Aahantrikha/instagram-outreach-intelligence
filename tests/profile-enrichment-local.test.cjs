'use strict';

const assert = require('node:assert/strict');
const test = require('node:test');
const { SCHEMAS, createSheetsCRM } = require('../backend/sheets-crm.js');

function fakeSheets(seed = {}) {
  const tabs = Object.fromEntries(Object.entries(SCHEMAS).map(([name, headers]) => [name, [headers, ...(seed[name] || [])]]));
  let writeCalls = 0;
  const sheets = {
    async batchGetValues(ranges) { return ranges.map(range => {
      const rows = structuredClone(tabs[/^'([^']+)'!/.exec(range)[1]]);
      const rowRange = /!A(\d+):[A-Z]+(\d+)$/.exec(range);
      return rowRange ? rows.slice(Number(rowRange[1]) - 1, Number(rowRange[2])) : rows;
    }); },
    async batchWriteValues(writes) {
      writeCalls += 1;
      const parsed = writes.map(write => {
        const [, tab, row] = /^'([^']+)'!A(\d+):[A-Z]+\d+$/.exec(write.range);
        return { tab, row: Number(row), values: write.values[0] };
      });
      for (const item of parsed) tabs[item.tab][item.row - 1] = structuredClone(item.values);
    },
  };
  return { sheets, tabs, get writeCalls() { return writeCalls; } };
}
function row(tab, value) { return SCHEMAS[tab].map(header => value[header] ?? ''); }
function record(tab, values) { return Object.fromEntries(SCHEMAS[tab].map((header, index) => [header, values[index] ?? ''])); }
const request = { username: '@Target.Creator', callerInstagramAccountId: '17841400000000000', requestId: 'request_20261223_000001' };

test('local official enrichment validates, calls Graph v27 with a bearer token, and records provenance/history idempotently', async () => {
  const existing = {
    lead_id: 'lead-1', username: 'target.creator', status: 'qualified', cohort: 'winter', source: 'manual', notes: 'keep',
    follower_count: 1000, follower_source: 'manual_user_verified', follower_observed_at: '2026-12-20T10:00:00.000Z',
    following_count: 100, following_source: 'manual_user_verified', following_observed_at: '2026-12-20T10:00:00.000Z',
    created_at: '2026-12-01T00:00:00.000Z',
  };
  const fake = fakeSheets({ Leads: [row('Leads', existing)] });
  let apiUrl; let auth; let apiCalls = 0;
  const crm = createSheetsCRM(fake.sheets, {
    now: () => '2026-12-23T10:00:00.000Z', metaAccessToken: 'synthetic-meta-access-token',
    fetchImpl: async (url, options) => {
      apiCalls += 1;
      apiUrl = new URL(url); auth = options.headers.Authorization;
      return { ok: true, json: async () => ({ business_discovery: {
        id: '17849999999999999', username: 'target.creator', biography: '=creator bio', followers_count: 2500, media_count: 30,
      } }) };
    },
  });
  const result = await crm.enrichProfile(request);
  assert.deepEqual(result, { status: 'updated', username: 'target.creator', requestId: request.requestId, leadId: 'lead-1', observedAt: '2026-12-23T10:00:00.000Z' });
  assert.equal(apiUrl.pathname, '/v27.0/17841400000000000');
  assert.match(apiUrl.searchParams.get('fields'), /business_discovery\.username\(target\.creator\)/);
  assert.equal(auth, 'Bearer synthetic-meta-access-token');
  const lead = record('Leads', fake.tabs.Leads[1]);
  assert.equal(lead.status, 'qualified'); assert.equal(lead.cohort, 'winter'); assert.equal(lead.notes, 'keep');
  assert.equal(lead.follower_count, 2500); assert.equal(lead.follower_source, 'official_api');
  assert.equal(lead.following_count, 100); assert.equal(lead.following_source, 'manual_user_verified');
  assert.equal(lead.follower_following_ratio, 25); assert.equal(lead.ratio_source, 'derived_from_latest_known_counts');
  assert.equal(lead.bio, "'=creator bio"); assert.equal(lead.instagram_account_id_source, 'official_api');
  assert.equal(fake.tabs.MetricHistory.length, 3);
  assert.equal(record('MetricHistory', fake.tabs.MetricHistory[1]).metric_observation_id, `lead-1|followers|${request.requestId}`);
  assert.equal(record('MetricHistory', fake.tabs.MetricHistory[2]).metric_name, 'posts');
  await crm.enrichProfile(request);
  assert.equal(fake.tabs.MetricHistory.length, 3, 'retries reuse request-scoped metric IDs');
  assert.equal(apiCalls, 1, 'successful request ID retries do not call Meta a second time');
});

test('local enrichment rejects invalid data and refuses identity conflicts without Sheets writes', async () => {
  const fake = fakeSheets({ Leads: [row('Leads', { username: 'same.user', lead_id: 'lead-a' }), row('Leads', { username: 'same.user', lead_id: 'lead-b' })] });
  const crm = createSheetsCRM(fake.sheets, { metaAccessToken: 'synthetic-token-value-123', fetchImpl: async () => { throw new Error('must not call API'); } });
  assert.equal((await crm.enrichProfile({ ...request, username: 'same.user' })).status, 'identity_conflict');
  await assert.rejects(crm.enrichProfile({ ...request, requestId: 'short' }), /idempotency key/);
  await assert.rejects(crm.enrichProfile({ ...request, callerInstagramAccountId: 'abc' }), /Caller Instagram account ID/);
  assert.equal(fake.writeCalls, 0);
});

test('Meta errors, username mismatches, and unsupported responses never write', async () => {
  for (const body of [
    { error: { code: 10, message: 'private detail' } },
    { business_discovery: { username: 'other.user', followers_count: 4 } },
    { business_discovery: { username: 'target.creator', followers_count: -1, media_count: 'bad' } },
  ]) {
    const fake = fakeSheets({ Leads: [row('Leads', { username: 'target.creator', lead_id: 'lead-1' })] });
    const crm = createSheetsCRM(fake.sheets, { metaAccessToken: 'synthetic-token-value-123', fetchImpl: async () => ({ ok: true, json: async () => body }) });
    const result = await crm.enrichProfile(request);
    assert.notEqual(result.status, 'updated');
    assert.equal(fake.writeCalls, 0);
  }
});

test('biography-only enrichment is persisted in request history and retries skip Meta', async () => {
  const fake = fakeSheets({ Leads: [row('Leads', { username: 'target.creator', lead_id: 'lead-1' })] });
  let apiCalls = 0;
  const crm = createSheetsCRM(fake.sheets, {
    now: () => '2026-12-23T10:00:00.000Z', metaAccessToken: 'synthetic-token-value-123',
    fetchImpl: async () => { apiCalls += 1; return { ok: true, json: async () => ({ business_discovery: { username: 'target.creator', biography: 'Bio only' } }) }; },
  });
  assert.equal((await crm.enrichProfile(request)).status, 'updated');
  const history = record('EnrichmentHistory', fake.tabs.EnrichmentHistory[1]);
  assert.equal(history.enrichment_request_id, `lead-1|${request.requestId}`);
  assert.equal(history.returned_fields_json, '["username","biography"]');
  await crm.enrichProfile(request);
  assert.equal(apiCalls, 1);
  assert.equal(fake.tabs.EnrichmentHistory.length, 2);
});
