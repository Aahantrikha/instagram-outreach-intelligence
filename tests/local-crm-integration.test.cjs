'use strict';

const assert = require('node:assert/strict');
const test = require('node:test');
const { SCHEMAS } = require('../backend/sheets-crm.js');
const { createSheetsCRM } = require('../backend/sheets-crm.js');
const { createCrmServer } = require('../backend/crm-server.js');

function memorySheets() {
  const tabs = Object.fromEntries(Object.entries(SCHEMAS).map(([name, headers]) => [name, [headers]]));
  return {
    tabs,
    async batchGetValues(ranges) {
      return ranges.map(range => {
        const title = /^'(.+)'!/.exec(range)[1].replace(/''/g, "'");
        const rows = structuredClone(tabs[title] || []);
        const rowRange = /!A(\d+):[A-Z]+(\d+)$/.exec(range);
        if (rowRange) return rows.slice(Number(rowRange[1]) - 1, Number(rowRange[2]));
        return range.endsWith('!A:A') ? rows.map(row => row.slice(0, 1)) : rows;
      });
    },
    async batchWriteValues(writes) {
      const parsed = writes.map(write => {
        const match = /^'(.+)'!A(\d+):[A-Z]+\d+$/.exec(write.range);
        return { title: match[1].replace(/''/g, "'"), index: Number(match[2]) - 1, row: write.values[0] };
      });
      for (const item of parsed) this.tabs[item.title][item.index] = item.row;
      return { totalUpdatedRows: parsed.length };
    },
  };
}

test('extension-style local HTTP request persists complete lead intake to CRM spreadsheet tabs', async t => {
  const sheets = memorySheets();
  const crm = createSheetsCRM(sheets, { now: () => '2026-12-15T12:00:00.000Z', id: () => 'synthetic-lead-1' });
  const token = 'synthetic-local-api-token-longer-than-32-characters';
  const extensionId = 'c'.repeat(32);
  const server = createCrmServer({ crm, token, extensionId });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  t.after(() => new Promise(resolve => server.close(resolve)));
  const url = `http://127.0.0.1:${server.address().port}/api/leads`;
  const statusResponse = await fetch(`http://127.0.0.1:${server.address().port}/api/status`, {
    headers: { Origin: `chrome-extension://${extensionId}`, 'X-Outreach-Token': token },
  });
  assert.equal(statusResponse.status, 200);
  assert.deepEqual(await statusResponse.json(), {
    ok: true,
    service: 'instagram-outreach-crm',
    spreadsheet: { ok: true, tab: 'Leads', headersVerified: SCHEMAS.Leads.length },
  });
  const response = await fetch(url, {
    method: 'POST',
    headers: { Origin: `chrome-extension://${extensionId}`, 'X-Outreach-Token': token, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      username: 'example.creator', displayName: 'A Creator', notes: '=synthetic-note', cohort: 'test cohort', initialDraft: '+draft only',
      followers: '2400', following: '200', postCount: 42, bio: 'User-confirmed bio',
      instagramAccountId: '1234567890', accountType: 'creator', isVerified: false,
      capturedAt: '2026-12-15T11:00:00Z', profileCapturedAt: '2026-12-15T11:10:00Z',
    }),
  });
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), { ok: true, action: 'created', leadId: 'synthetic-lead-1' });
  const lead = Object.fromEntries(SCHEMAS.Leads.map((key, index) => [key, sheets.tabs.Leads[1][index]]));
  assert.equal(lead.username, 'example.creator');
  assert.equal(lead.notes, "'=synthetic-note");
  assert.equal(lead.is_verified, false);
  assert.equal(lead.bio_source, 'manual_user_verified');
  assert.equal(sheets.tabs.MetricHistory.length, 5); // header + follower, following, posts, ratio
  assert.equal(sheets.tabs.UsernameHistory.length, 1);
  const draft = Object.fromEntries(SCHEMAS.OutreachHistory.map((key, index) => [key, sheets.tabs.OutreachHistory[1][index]]));
  assert.equal(draft.event_type, 'draft_created');
  assert.equal(draft.draft_text, "'+draft only");
  assert.equal(draft.sent_text, '');

  const outreachResponse = await fetch(`http://127.0.0.1:${server.address().port}/api/outreach`, {
    method: 'POST',
    headers: { Origin: `chrome-extension://${extensionId}`, 'X-Outreach-Token': token, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      username: 'example.creator', eventType: 'sent_manual', channel: 'instagram',
      sentText: 'Synthetic message manually sent outside the CRM.', notes: 'Awaiting reply.',
      occurredAt: '2026-12-15T12:30:00Z',
    }),
  });
  assert.equal(outreachResponse.status, 200);
  const outreachResult = await outreachResponse.json();
  assert.equal(outreachResult.ok, true);
  assert.equal(outreachResult.action, 'created');
  assert.equal(outreachResult.leadId, 'synthetic-lead-1');
  assert.match(outreachResult.outreachId, /^manual-[a-f0-9]{32}$/);
  const sent = Object.fromEntries(SCHEMAS.OutreachHistory.map((key, index) => [key, sheets.tabs.OutreachHistory[2][index]]));
  assert.equal(sent.event_type, 'sent_manual');
  assert.equal(sent.sent_text, 'Synthetic message manually sent outside the CRM.');
  assert.equal(sent.source, 'manual');
  const updatedLead = Object.fromEntries(SCHEMAS.Leads.map((key, index) => [key, sheets.tabs.Leads[1][index]]));
  assert.equal(updatedLead.status, 'contacted');
  assert.equal(updatedLead.last_contacted_at, '2026-12-15T12:30:00.000Z');
});
