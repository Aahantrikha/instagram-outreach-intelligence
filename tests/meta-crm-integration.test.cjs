'use strict';

const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const http = require('node:http');
const { SCHEMAS } = require('../backend/sheets-crm.js');
const { createMetaSheetsCRM } = require('../backend/meta-sheets-crm.js');
const { createServer: createMetaRelay } = require('../backend/meta-relay.js');

function makeRow(tab, record) { return SCHEMAS[tab].map(header => record[header] ?? ''); }
function getRecord(tab, row) { return Object.fromEntries(SCHEMAS[tab].map((header, i) => [header, row[i] ?? ''])); }
function fakeSheets() {
  const tabs = Object.fromEntries(Object.entries(SCHEMAS).map(([name, headers]) => [name, [headers]]));
  return {
    tabs,
    async batchGetValues(ranges) {
      return ranges.map(range => structuredClone(tabs[/^'([^']+)'!/.exec(range)[1]]));
    },
    async batchWriteValues(batch) {
      for (const write of batch) {
        const [, tab, row] = /^'([^']+)'!A(\d+):[A-Z]+\d+$/.exec(write.range);
        tabs[tab][Number(row) - 1] = structuredClone(write.values[0]);
      }
    },
  };
}
async function listen(server) {
  await new Promise((resolve, reject) => { server.once('error', reject); server.listen(0, '127.0.0.1', resolve); });
  return server.address().port;
}
async function close(server) { await new Promise(resolve => server.close(resolve)); }

(async () => {
  const fake = fakeSheets();
  fake.tabs.IdentityMap.push(makeRow('IdentityMap', {
    platform_user_id: 'person-1', lead_id: 'lead-1', username: 'ada', account_id: 'business-1',
  }));
  fake.tabs.OutreachHistory.push(makeRow('OutreachHistory', {
    outreach_id: 'send-1', lead_id: 'lead-1', username: 'ada', occurred_at: '2026-12-15T09:00:00.000Z',
    event_type: 'sent_manual', sent_text: 'Hello', outcome: 'sent', provider_message_id: 'sent-mid',
    account_id: 'business-1', platform_user_id: 'person-1',
  }));
  const processor = createMetaSheetsCRM(fake);
  const relay = createMetaRelay({ appSecret: 'integration-app-secret', verifyToken: 'integration-verify', processEvents: processor.processEvents });
  const port = await listen(relay);
  try {
    const raw = Buffer.from(JSON.stringify({ object: 'instagram', entry: [{ id: 'business-1', messaging: [
      { sender: { id: 'person-1' }, recipient: { id: 'business-1' }, timestamp: Date.parse('2026-12-15T10:00:00.000Z'), message: { mid: 'reply-mid', text: 'Yes, tell me more', reply_to: { mid: 'sent-mid' } } },
      { sender: { id: 'person-1' }, recipient: { id: 'business-1' }, timestamp: Date.parse('2026-12-15T10:05:00.000Z'), read: { watermark: Date.parse('2026-12-15T10:05:00.000Z') } },
    ] }] }));
    const signature = `sha256=${crypto.createHmac('sha256', 'integration-app-secret').update(raw).digest('hex')}`;
    const response = await fetch(`http://127.0.0.1:${port}/meta/instagram`, {
      method: 'POST', headers: { 'content-type': 'application/json', 'x-hub-signature-256': signature }, body: raw,
    });
    assert.equal(response.status, 200);
    assert.deepEqual(await response.json(), { accepted: 2 });
    assert.equal(fake.tabs.MessageEvents.length, 2);
    assert.equal(fake.tabs.MessageReceipts.length, 2);
    const message = getRecord('MessageEvents', fake.tabs.MessageEvents[1]);
    assert.equal(message.lead_id, 'lead-1');
    assert.equal(message.original_outreach_id, 'send-1');
    assert.equal(message.response_time_seconds, 3600);
    assert.equal(getRecord('OutreachHistory', fake.tabs.OutreachHistory[1]).outcome, 'sent');
    assert.equal(getRecord('OutreachHistory', fake.tabs.OutreachHistory[2]).outcome, 'pending_review');
    process.stdout.write('PASS signed Meta callback to Sheets CRM integration assertions\n');
  } finally { await close(relay); }
})().catch(error => { process.stderr.write(`${error.stack || error}\n`); process.exitCode = 1; });
