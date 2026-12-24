'use strict';

const assert = require('node:assert/strict');
const test = require('node:test');
const { prepareWorkbook, createNewWorkbook } = require('../backend/prepare-workbook.js');

function fakeWorkbook(existing = {}) {
  const tabs = structuredClone(existing);
  const calls = [];
  return {
    tabs, calls,
    async getSpreadsheetMetadata() { calls.push('metadata'); return { sheets: Object.keys(tabs).map(title => ({ properties: { title } })) }; },
    async batchGetValues(ranges) {
      calls.push('read');
      return ranges.map(range => {
        const name = /^'(.+)'!/.exec(range)[1].replace(/''/g, "'");
        return tabs[name] ? [tabs[name][0]] : [];
      });
    },
    async batchUpdateSpreadsheet(requests) {
      calls.push('create');
      for (const request of requests) tabs[request.addSheet.properties.title] = [];
      return {};
    },
    async batchWriteValues(writes) {
      calls.push('headers');
      for (const write of writes) {
        const title = /^'(.+)'!/.exec(write.range)[1].replace(/''/g, "'");
        tabs[title] = [write.values[0]];
      }
      return {};
    },
  };
}

test('workbook preparation creates only missing tabs and initializes their headers', async () => {
  const existing = { Leads: [['lead_id', 'username', 'notes']] };
  const fake = fakeWorkbook(existing);
  const result = await prepareWorkbook(fake, [
    { title: 'Leads', headers: ['lead_id', 'username', 'notes'] },
    { title: 'Message Events', headers: ['event_id'] },
  ]);
  assert.deepEqual(result, { createdTabs: ['Message Events'], initializedHeaders: ['Message Events'], checkedTabs: 2 });
  assert.deepEqual(fake.tabs['Message Events'], [['event_id']]);
  assert.deepEqual(fake.tabs.Leads, existing.Leads);
  assert.deepEqual(fake.calls, ['metadata', 'read', 'create', 'headers']);
});

test('workbook preparation refuses existing missing or mismatched headers before mutation', async () => {
  const mismatch = fakeWorkbook({ Leads: [['lead_id', 'different']] });
  await assert.rejects(prepareWorkbook(mismatch, [{ title: 'Leads', headers: ['lead_id', 'username'] }, { title: 'New Tab', headers: ['x'] }]), /header does not match/);
  assert.deepEqual(mismatch.calls, ['metadata', 'read']);
  const blank = fakeWorkbook({ Leads: [] });
  await assert.rejects(prepareWorkbook(blank, [{ title: 'Leads', headers: ['lead_id'] }]), /already exists without the expected header/);
  assert.deepEqual(blank.calls, ['metadata', 'read']);
});

test('explicit recovery can initialize a blank workbook after a failed first header write', async () => {
  const blank = fakeWorkbook({ Leads: [] });
  const result = await prepareWorkbook(blank, [{ title: 'Leads', headers: ['lead_id', 'username'] }], { initializeBlankExisting: true });
  assert.deepEqual(result.initializedHeaders, ['Leads']);
  assert.deepEqual(blank.tabs.Leads, [['lead_id', 'username']]);
  assert.deepEqual(blank.calls, ['metadata', 'read', 'headers']);
});

test('new CRM workbook creates the complete template tabs and headers in UTC', async () => {
  let metadata; let written;
  const templates = [{ title: 'Leads', headers: ['lead_id', 'username'] }, { title: 'Error Log', headers: ['error_id'] }];
  const result = await createNewWorkbook({
    async createSpreadsheetDocument(value) { metadata = value; return { spreadsheetId: 'new_sheet_id_0123456789', spreadsheetUrl: 'https://docs.google.com/spreadsheets/d/new_sheet_id_0123456789/edit' }; },
    async batchWriteValues(value) { written = value; return {}; },
  }, 'Instagram Outreach CRM', templates);
  assert.equal(metadata.timeZone, 'Etc/UTC');
  assert.deepEqual(metadata.sheets, [{ title: 'Leads', columnCount: 2 }, { title: 'Error Log', columnCount: 1 }]);
  assert.deepEqual(written.map(write => write.values[0]), [['lead_id', 'username'], ['error_id']]);
  assert.equal(result.tabs.length, 2);
  assert.equal(result.spreadsheetId, 'new_sheet_id_0123456789');
});
