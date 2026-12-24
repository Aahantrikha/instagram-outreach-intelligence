'use strict';

const assert = require('node:assert/strict');
const test = require('node:test');
const { SCHEMAS, columnName, createSheetsCRM, validTimestamp } = require('../backend/sheets-crm.js');

function fakeSheets(seed = {}) {
  const tabs = Object.fromEntries(Object.entries(SCHEMAS).map(([name, headers]) => [name, [[...headers], ...(seed[name] || [])]]));
  let writeCalls = 0;
  const sheets = {
    async batchGetValues(ranges) {
      return ranges.map(range => {
        const match = /^'([^']+)'!/.exec(range);
        return structuredClone(tabs[match[1]] || []);
      });
    },
    async batchWriteValues(writes) {
      writeCalls += 1;
      // Apply after validation to model the one-request atomic Sheets write.
      const parsed = writes.map(write => {
        const match = /^'([^']+)'!A(\d+):[A-Z]+\d+$/.exec(write.range);
        assert.ok(match, `unexpected range ${write.range}`);
        assert.ok(tabs[match[1]], `unexpected tab ${match[1]}`);
        return { tab: match[1], row: Number(match[2]), values: write.values[0] };
      });
      for (const item of parsed) tabs[item.tab][item.row - 1] = item.values;
      return { totalUpdatedRows: parsed.length };
    },
  };
  return { sheets, tabs, get writeCalls() { return writeCalls; } };
}
function record(tab, row) {
  const headers = SCHEMAS[tab];
  return Object.fromEntries(headers.map((header, i) => [header, row[i] ?? '']));
}

test('new lead intake writes lead, confirmed metric history and unsent initial draft in one batch', async () => {
  const fake = fakeSheets();
  const crm = createSheetsCRM(fake.sheets, { now: () => '2026-12-15T10:00:00.000Z', id: () => 'lead-1' });
  const result = await crm.saveLead({ username: '@Creator.Name', displayName: '=Name', notes: '  new lead  ', cohort: 'winter', initialDraft: 'Hello', followers: '1200', following: 100, postCount: 8, bio: null, capturedAt: '2026-12-15T09:00:00Z' });
  assert.deepEqual(result, { ok: true, action: 'created', leadId: 'lead-1' });
  assert.equal(fake.writeCalls, 1);
  assert.equal(fake.tabs.Leads.length, 2);
  const lead = record('Leads', fake.tabs.Leads[1]);
  assert.equal(lead.username, 'creator.name');
  assert.equal(lead.display_name, "'=Name");
  assert.equal(lead.follower_source, 'manual_user_verified');
  assert.equal(lead.follower_count, 1200);
  assert.equal(lead.follower_following_ratio, 12);
  assert.equal(fake.tabs.MetricHistory.length, 5);
  assert.equal(fake.tabs.OutreachHistory.length, 2);
  assert.equal(record('OutreachHistory', fake.tabs.OutreachHistory[1]).event_type, 'draft_created');
  assert.equal(record('OutreachHistory', fake.tabs.OutreachHistory[1]).sent_text, '');
});

test('updates preserve blank fields and stable identity; confirmed rename is idempotent', async () => {
  const fake = fakeSheets();
  const crm = createSheetsCRM(fake.sheets, { now: () => '2026-12-15T10:00:00.000Z', id: () => 'lead-1' });
  await crm.saveLead({ username: 'old.name', notes: 'keep this', initialDraft: 'first draft', followers: 12, capturedAt: '2026-12-15T09:00:00Z' });
  await crm.saveLead({ username: 'new.name', previousUsername: 'old.name', usernameChangeConfirmed: true, notes: '', followers: null, capturedAt: '2026-12-15T09:00:00Z', profileCapturedAt: '2026-12-15T09:30:00Z', initialDraft: 'replacement draft' });
  let lead = record('Leads', fake.tabs.Leads[1]);
  assert.equal(lead.lead_id, 'lead-1');
  assert.equal(lead.username, 'new.name');
  assert.equal(lead.notes, 'keep this');
  assert.equal(lead.follower_count, 12);
  assert.equal(fake.tabs.UsernameHistory.length, 2);
  assert.equal(record('OutreachHistory', fake.tabs.OutreachHistory[1]).draft_text, 'first draft');
  await crm.saveLead({ username: 'new.name', previousUsername: 'old.name', usernameChangeConfirmed: true, profileCapturedAt: '2026-12-15T09:30:00Z' });
  lead = record('Leads', fake.tabs.Leads[1]);
  assert.equal(lead.lead_id, 'lead-1');
  assert.equal(fake.tabs.UsernameHistory.length, 2);
  assert.equal(fake.tabs.Leads.length, 2);
});

test('identity conflicts and invalid values never write', async () => {
  const seed = { Leads: [SCHEMAS.Leads.map(header => ({ lead_id: 'lead-x', username: 'taken.user' }[header] || ''))] };
  const fake = fakeSheets(seed);
  const crm = createSheetsCRM(fake.sheets);
  await assert.rejects(crm.saveLead({ username: 'taken.user', previousUsername: 'missing.user', usernameChangeConfirmed: true }), /Identity conflict/);
  await assert.rejects(crm.saveLead({ username: 'ok.name', followers: '-1' }), /Follower count/);
  assert.equal(fake.writeCalls, 0);
});

test('confirmed account-ID changes fail closed and unknown metric provenance never yields a ratio', async () => {
  const leadHeaders = SCHEMAS.Leads;
  const row = Object.fromEntries(leadHeaders.map(header => [header, '']));
  Object.assign(row, { lead_id: 'lead-existing', username: 'known.creator', follower_count: 1000, following_count: 100, follower_source: 'unknown', following_source: 'unknown', instagram_account_id: '123456789' });
  const fake = fakeSheets({ Leads: [leadHeaders.map(header => row[header])] });
  const crm = createSheetsCRM(fake.sheets);
  await assert.rejects(crm.saveLead({ username: 'known.creator', instagramAccountId: '987654321' }), /Identity conflict/);
  assert.equal(fake.writeCalls, 0);
  const result = await crm.saveLead({ username: 'known.creator' });
  assert.equal(result.action, 'updated');
  const lead = record('Leads', fake.tabs.Leads[1]);
  assert.equal(lead.follower_following_ratio, '');
  assert.equal(lead.ratio_source, 'unknown');
});

test('sheet range helpers use the correct A1 column labels', () => {
  assert.equal(columnName(1), 'A');
  assert.equal(columnName(26), 'Z');
  assert.equal(columnName(27), 'AA');
  assert.equal(columnName(42), 'AP');
});

test('timestamps reject impossible calendar dates and timezone offsets', () => {
  assert.equal(validTimestamp('2026-12-15T10:00:00Z', 'capturedAt', ''), '2026-12-15T10:00:00.000Z');
  assert.throws(() => validTimestamp('2026-02-31T10:00:00Z', 'capturedAt', ''), /ISO-8601/);
  assert.throws(() => validTimestamp('2026-12-15T10:00:00+24:00', 'capturedAt', ''), /ISO-8601/);
});

test('CRM connection check reads and verifies the exact Leads header without writes', async () => {
  const fake = fakeSheets();
  let requested;
  const batchGetValues = fake.sheets.batchGetValues;
  fake.sheets.batchGetValues = async ranges => { requested = ranges; return batchGetValues(ranges); };
  const crm = createSheetsCRM(fake.sheets);
  assert.deepEqual(await crm.checkConnection(), { ok: true, tab: 'Leads', headersVerified: SCHEMAS.Leads.length });
  assert.deepEqual(requested, [`'Leads'!A1:${columnName(SCHEMAS.Leads.length)}1`]);
  assert.equal(fake.writeCalls, 0);

  fake.tabs.Leads[0] = fake.tabs.Leads[0].slice();
  fake.tabs.Leads[0][1] = 'wrong_header';
  await assert.rejects(crm.checkConnection(), /expected Leads header/);
  assert.equal(fake.writeCalls, 0);
});
