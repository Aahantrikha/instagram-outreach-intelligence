'use strict';

const assert = require('node:assert/strict');
const test = require('node:test');
const { SCHEMAS } = require('../backend/sheets-crm.js');
const { createMetaSheetsCRM: createMetaProcessor } = require('../backend/meta-sheets-crm.js');

function fakeSheets(seed = {}) {
  const tabs = Object.fromEntries(Object.entries(SCHEMAS).map(([name, headers]) => [name, [headers, ...(seed[name] || [])]]));
  const writes = [];
  let largestWriteBatch = 0;
  const sheets = {
    async batchGetValues(ranges) {
      return ranges.map(range => {
        const match = /^'([^']+)'!/.exec(range);
        return structuredClone(tabs[match[1]] || []);
      });
    },
    async batchWriteValues(batch) {
      largestWriteBatch = Math.max(largestWriteBatch, batch.length);
      const parsed = batch.map(item => {
        const match = /^'([^']+)'!A(\d+):[A-Z]+\d+$/.exec(item.range);
        assert.ok(match, `bad A1 range ${item.range}`);
        return { tab: match[1], row: Number(match[2]), values: item.values[0] };
      });
      for (const write of parsed) tabs[write.tab][write.row - 1] = structuredClone(write.values);
      writes.push(...parsed);
    },
  };
  return { sheets, tabs, writes, get largestWriteBatch() { return largestWriteBatch; } };
}
function makeRow(tab, value) { return SCHEMAS[tab].map(header => value[header] ?? ''); }
function object(tab, row) { return Object.fromEntries(SCHEMAS[tab].map((header, i) => [header, row[i] ?? ''])); }
function message(id, text, extra = {}) {
  return {
    event_kind: 'message', provider_event_id: id, provider_message_id: id,
    account_id: 'business-1', platform_user_id: 'person-1', direction: 'inbound',
    event_at: '2026-12-15T10:00:00.000Z', received_at: '2026-12-15T10:01:00.000Z',
    message_text: text, message_type: 'text', reply_to_message_id: '', ...extra,
  };
}

test('direct Meta Sheets path stores message, exact identity, review-only draft, and retry state', async () => {
  const fake = fakeSheets({ IdentityMap: [makeRow('IdentityMap', {
    platform_user_id: 'person-1', lead_id: 'lead-1', username: 'ada', account_id: 'business-1',
  })] });
  const processor = createMetaProcessor(fake.sheets, { now: () => '2026-12-15T10:02:00.000Z' });
  const event = message('mid-1', 'Yes, tell me more');
  assert.deepEqual(await processor.processEvents([event]), { ok: true, accepted: 1, messages: 1, receipts: 0 });
  const saved = object('MessageEvents', fake.tabs.MessageEvents[1]);
  const draft = object('OutreachHistory', fake.tabs.OutreachHistory[1]);
  assert.equal(saved.lead_id, 'lead-1');
  assert.equal(saved.username, 'ada');
  assert.equal(saved.intent, 'request_information');
  assert.equal(saved.processing_status, 'draft_created');
  assert.equal(draft.outcome, 'pending_review');
  assert.match(draft.draft_text, /^Hi ada,/);
  assert.equal(draft.sent_text, '');
  await processor.processEvents([event]);
  assert.equal(fake.tabs.MessageEvents.length, 2);
  assert.equal(fake.tabs.OutreachHistory.length, 2);
  assert.equal(fake.writes.filter(row => row.tab === 'MessageEvents').length, 2);
});

test('direct Meta path preserves human triage and draft edits and suppresses pending drafts on opt-out', async () => {
  const original = message('mid-positive', 'Yes, tell me more');
  const fake = fakeSheets();
  const processor = createMetaProcessor(fake.sheets);
  await processor.processEvents([original]);
  const msg = object('MessageEvents', fake.tabs.MessageEvents[1]);
  msg.classification_reviewed = true;
  msg.classification = 'positive';
  msg.intent = 'interested';
  msg.suggested_reply = 'Human edited draft';
  fake.tabs.MessageEvents[1] = makeRow('MessageEvents', msg);
  const draft = object('OutreachHistory', fake.tabs.OutreachHistory[1]);
  draft.draft_text = 'Human reviewed draft';
  fake.tabs.OutreachHistory[1] = makeRow('OutreachHistory', draft);
  await processor.processEvents([original]);
  assert.equal(object('MessageEvents', fake.tabs.MessageEvents[1]).intent, 'interested');
  assert.equal(object('OutreachHistory', fake.tabs.OutreachHistory[1]).draft_text, 'Human reviewed draft');
  await processor.processEvents([message('mid-stop', 'Please stop contacting me')]);
  const suppressed = object('OutreachHistory', fake.tabs.OutreachHistory[1]);
  assert.equal(suppressed.outcome, 'suppressed_no_contact');
  assert.equal(suppressed.draft_text, '');
});

test('direct Meta path stores opaque read receipts once and only links the exact sent MID', async () => {
  const fake = fakeSheets({
    IdentityMap: [makeRow('IdentityMap', { platform_user_id: 'person-1', lead_id: 'lead-1', username: 'ada', account_id: 'business-1' })],
    OutreachHistory: [makeRow('OutreachHistory', {
      outreach_id: 'send-1', lead_id: 'lead-1', username: 'ada', occurred_at: '2026-12-15T09:00:00.000Z',
      event_type: 'sent_manual', sent_text: 'Hello', outcome: 'sent', provider_message_id: 'sent-mid',
      account_id: 'business-1', platform_user_id: 'person-1',
    })],
  });
  const processor = createMetaProcessor(fake.sheets);
  const receipt = { event_kind: 'read_receipt', receipt_event_id: 'seen-1', account_id: 'business-1', sender_id: 'person-1', recipient_id: 'business-1', event_at: '2026-12-15T09:30:00.000Z', received_at: '2026-12-15T09:31:00.000Z', read_payload_json: '{"watermark":1}' };
  await processor.processEvents([receipt, receipt]);
  assert.equal(fake.tabs.MessageReceipts.length, 2);
  await processor.processEvents([message('mid-reply', 'Yes, tell me more', { reply_to_message_id: 'sent-mid' })]);
  const saved = object('MessageEvents', fake.tabs.MessageEvents[1]);
  assert.equal(saved.original_outreach_id, 'send-1');
  assert.equal(saved.linkage_source, 'official_reply_to_mid');
  assert.equal(saved.response_time_seconds, 3600);
});

test('direct Meta writer formula-escapes saved user text after raw-text triage', async () => {
  const fake = fakeSheets();
  const processor = createMetaProcessor(fake.sheets);
  await processor.processEvents([message('mid-formula', '=IMPORTXML("x")')]);
  const saved = object('MessageEvents', fake.tabs.MessageEvents[1]);
  assert.equal(saved.message_text, "'=IMPORTXML(\"x\")");
  assert.equal(saved.classification, 'needs_review');
});

test('direct Meta processor chunks a maximum-size synthetic webhook batch into bounded Sheets writes', async () => {
  const fake = fakeSheets();
  const processor = createMetaProcessor(fake.sheets);
  const events = Array.from({ length: 1000 }, (_, index) => message(`load-${index}`, 'Thanks for sharing'));
  const result = await processor.processEvents(events);
  assert.equal(result.accepted, 1000);
  assert.equal(result.messages, 1000);
  assert.equal(fake.tabs.MessageEvents.length, 1001);
  assert.equal(fake.tabs.OutreachHistory.length, 1001);
  assert.ok(fake.largestWriteBatch <= 100);
});
