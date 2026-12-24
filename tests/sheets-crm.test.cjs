'use strict';

const assert = require('node:assert/strict');
const test = require('node:test');
const { SCHEMAS, columnName, createSheetsCRM, validTimestamp } = require('../backend/sheets-crm.js');
const { followUpPerformance } = require('../extension/reporting.js');

function fakeSheets(seed = {}) {
  const tabs = Object.fromEntries(Object.entries(SCHEMAS).map(([name, headers]) => [name, [[...headers], ...(seed[name] || [])]]));
  let writeCalls = 0;
  const sheets = {
    async batchGetValues(ranges) {
      return ranges.map(range => {
        const match = /^'([^']+)'!/.exec(range);
        const rows = tabs[match[1]] || [];
        const rowRange = /!A(\d+):[A-Z]+(\d+)$/.exec(range);
        return structuredClone(rowRange ? rows.slice(Number(rowRange[1]) - 1, Number(rowRange[2])) : rows);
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

test('lead writes scan compact identity columns and fetch full data only for the selected row', async () => {
  const fake = fakeSheets();
  const requested = [];
  const batchGetValues = fake.sheets.batchGetValues;
  fake.sheets.batchGetValues = async ranges => { requested.push([...ranges]); return batchGetValues(ranges); };
  const crm = createSheetsCRM(fake.sheets, { id: () => 'lead-compact' });
  await crm.saveLead({ username: 'compact.creator', displayName: 'First' });
  assert.ok(requested[0].includes("'Leads'!A:B"));
  assert.ok(!requested[0].some(range => range === `'Leads'!A1:${columnName(SCHEMAS.Leads.length)}`));
  requested.length = 0;
  await crm.saveLead({ username: 'compact.creator', displayName: 'Updated' });
  assert.ok(requested[0].includes("'Leads'!A:B"));
  assert.deepEqual(requested[1], [`'Leads'!A2:${columnName(SCHEMAS.Leads.length)}2`]);
  assert.equal(record('Leads', fake.tabs.Leads[1]).display_name, 'Updated');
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

test('manual outreach logging records a sent action and retries to one stable spreadsheet event', async () => {
  const fake = fakeSheets();
  const crm = createSheetsCRM(fake.sheets, { now: () => '2026-12-15T12:00:00.000Z', id: () => 'lead-outreach' });
  await crm.saveLead({ username: 'creator.example' });
  const input = {
    username: '@CREATOR.EXAMPLE', eventType: 'sent_manual', channel: 'instagram',
    sentText: 'Hello, I sent this manually.', notes: 'Asked about a collaboration.',
    outcome: 'awaiting reply', occurredAt: '2026-12-15T11:45:00Z',
  };
  const first = await crm.recordOutreach(input);
  const retry = await crm.recordOutreach(input);
  assert.deepEqual(first, { ok: true, action: 'created', leadId: 'lead-outreach', outreachId: first.outreachId });
  assert.match(first.outreachId, /^manual-[a-f0-9]{32}$/);
  assert.deepEqual(retry, { ...first, action: 'duplicate' });
  assert.equal(fake.tabs.OutreachHistory.length, 2, 'retry must not append a second send');
  assert.equal(fake.writeCalls, 2, 'one write creates the lead and one writes the outreach event');
  const event = record('OutreachHistory', fake.tabs.OutreachHistory[1]);
  assert.equal(event.event_type, 'sent_manual');
  assert.equal(event.sent_text, 'Hello, I sent this manually.');
  assert.equal(event.source, 'manual');
  assert.equal(event.outcome, 'awaiting reply');
  const lead = record('Leads', fake.tabs.Leads[1]);
  assert.equal(lead.status, 'contacted');
  assert.equal(lead.last_contacted_at, '2026-12-15T11:45:00.000Z');
});

test('manual outreach rejects unsupported, incomplete, and unknown-lead events before writes', async () => {
  const fake = fakeSheets();
  const crm = createSheetsCRM(fake.sheets);
  await assert.rejects(crm.recordOutreach({ username: 'missing.lead', eventType: 'sent_manual', channel: 'instagram', sentText: 'Hello', occurredAt: '2026-12-15T11:45:00Z' }), /Lead not found/);
  await assert.rejects(crm.recordOutreach({ username: 'missing.lead', eventType: 'sent_manual', channel: 'instagram', occurredAt: '2026-12-15T11:45:00Z' }), /Sent text is required/);
  await assert.rejects(crm.recordOutreach({ username: 'missing.lead', eventType: 'automated_send', channel: 'instagram', sentText: 'Hello', occurredAt: '2026-12-15T11:45:00Z' }), /Invalid outreach event type/);
  await assert.rejects(crm.recordOutreach({ username: 'missing.lead', eventType: 'call_note', channel: 'telegram', notes: 'Call', occurredAt: '2026-12-15T11:45:00Z' }), /Invalid outreach channel/);
  await assert.rejects(crm.recordOutreach({ username: 'missing.lead', eventType: 'call_note', channel: 'phone', notes: 'Call' }), /timestamp is required for retry-safe logging/);
  assert.equal(fake.writeCalls, 0);
});

test('manually sent initial draft updates its stable row and preserves draft-to-send tracking', async () => {
  const fake = fakeSheets();
  const crm = createSheetsCRM(fake.sheets, { now: () => '2026-12-15T12:00:00.000Z', id: () => 'lead-draft' });
  await crm.saveLead({ username: 'draft.creator', initialDraft: 'Original reviewed draft' });
  const result = await crm.recordOutreach({
    username: 'draft.creator', eventType: 'sent_manual', channel: 'instagram',
    sentText: 'Edited text that the user actually sent', useInitialDraft: true,
    notes: 'Sent manually after editing.', occurredAt: '2026-12-15T11:55:00Z',
  });
  assert.equal(result.action, 'created');
  assert.equal(result.outreachId, 'lead-draft|initial_draft');
  assert.equal(fake.tabs.OutreachHistory.length, 2, 'the original draft row is updated instead of adding a disconnected send');
  const row = record('OutreachHistory', fake.tabs.OutreachHistory[1]);
  assert.equal(row.event_type, 'sent_manual');
  assert.equal(row.draft_text, 'Original reviewed draft');
  assert.equal(row.sent_text, 'Edited text that the user actually sent');
  assert.equal(row.outcome, 'sent');
  assert.deepEqual(followUpPerformance([row], '2026-12-14'), {
    drafts_created: 1, drafts_sent: 1, pending_drafts: 0, draft_to_manual_send_rate: 1,
  });
  assert.deepEqual(await crm.recordOutreach({
    username: 'draft.creator', eventType: 'sent_manual', channel: 'instagram',
    sentText: 'Edited text that the user actually sent', useInitialDraft: true,
    notes: 'Sent manually after editing.', occurredAt: '2026-12-15T11:55:00Z',
  }), { ...result, action: 'duplicate' });
  assert.equal(fake.tabs.OutreachHistory.length, 2);
});

test('call notes are logged without being counted as sends or changing lead contact timestamps', async () => {
  const fake = fakeSheets();
  const crm = createSheetsCRM(fake.sheets, { now: () => '2026-12-15T12:00:00.000Z', id: () => 'lead-call' });
  await crm.saveLead({ username: 'call.creator' });
  const result = await crm.recordOutreach({
    username: 'call.creator', eventType: 'call_note', channel: 'phone',
    notes: 'No answer; left a short voicemail.', outcome: 'no_answer',
    occurredAt: '2026-12-15T11:50:00Z',
  });
  assert.equal(result.action, 'created');
  const event = record('OutreachHistory', fake.tabs.OutreachHistory[1]);
  assert.equal(event.event_type, 'call_note');
  assert.equal(event.sent_text, '');
  assert.equal(event.notes, 'No answer; left a short voicemail.');
  assert.deepEqual(followUpPerformance([event], '2026-12-14'), {
    drafts_created: 0, drafts_sent: 0, pending_drafts: 0, draft_to_manual_send_rate: null,
  });
  const lead = record('Leads', fake.tabs.Leads[1]);
  assert.equal(lead.last_contacted_at, '');
  assert.equal(lead.status, 'new');
});
