'use strict';

const assert = require('node:assert/strict');
const test = require('node:test');
const { loadTemplates } = require('../backend/prepare-workbook.js');
const { ALIASES, buildReportingPlan, initializeReporting, updateCells } = require('../backend/reporting-initializer.js');

const templates = loadTemplates();

function columnIndex(value) {
  return [...value].reduce((total, char) => total * 26 + char.charCodeAt(0) - 64, 0) - 1;
}

function parseRange(range) {
  const match = /^'((?:[^']|'')+)'!([A-Z]+)(\d+)(?::([A-Z]+)(\d+))?$/.exec(range);
  if (!match) throw new Error(`Unsupported test range: ${range}`);
  return {
    title: match[1].replace(/''/g, "'"),
    row: Number(match[3]) - 1,
    column: columnIndex(match[2]),
    endRow: (Number(match[5] || match[3]) - 1),
    endColumn: columnIndex(match[4] || match[2]),
  };
}

class FakeSheets {
  constructor({ timezone = 'Etc/UTC', mismatchHeader = '' } = {}) {
    this.timezone = timezone;
    this.calls = [];
    this.nextSheetId = 1;
    this.tabs = new Map();
    this.values = new Map();
    for (const template of templates) {
      this.tabs.set(template.title, { title: template.title, sheetId: this.nextSheetId++, gridProperties: { rowCount: 1000, columnCount: template.headers.length } });
      template.headers.forEach((header, column) => this.set(template.title, 0, column, template.title === mismatchHeader && column === 0 ? 'wrong' : header));
    }
  }

  key(title, row, column) { return `${title}:${row}:${column}`; }
  get(title, row, column) { return this.values.get(this.key(title, row, column)) ?? ''; }
  set(title, row, column, value) { this.values.set(this.key(title, row, column), value); }

  async getSpreadsheetMetadata() {
    return { properties: { timeZone: this.timezone }, sheets: [...this.tabs.values()].map(properties => ({ properties: { ...properties } })) };
  }

  async getValues(range, options) { return (await this.batchGetValues([range], options))[0]; }

  async batchGetValues(ranges, { valueRenderOption = 'UNFORMATTED_VALUE' } = {}) {
    return ranges.map(range => {
      const bounds = parseRange(range);
      const rows = [];
      let lastRow = -1;
      for (let row = bounds.row; row <= bounds.endRow; row++) {
        const line = [];
        let hasValue = false;
        for (let column = bounds.column; column <= bounds.endColumn; column++) {
          const value = this.get(bounds.title, row, column);
          line.push(value);
          if (value !== '') hasValue = true;
        }
        rows.push(line);
        if (hasValue) lastRow = row - bounds.row;
      }
      return lastRow < 0 ? [] : rows.slice(0, lastRow + 1);
    });
  }

  async batchUpdateSpreadsheet(requests) {
    this.calls.push(requests);
    for (const request of requests) {
      if (request.addSheet) {
        const { title, gridProperties = {} } = request.addSheet.properties;
        this.tabs.set(title, { title, sheetId: this.nextSheetId++, gridProperties });
      }
      if (!request.updateCells) continue;
      const { range, rows } = request.updateCells;
      const title = [...this.tabs.values()].find(tab => tab.sheetId === range.sheetId)?.title;
      assert.ok(title, 'update targets a known tab');
      rows.forEach((line, rowOffset) => line.values.forEach((cell, columnOffset) => {
        const value = cell.userEnteredValue || {};
        this.set(title, range.startRowIndex + rowOffset, range.startColumnIndex + columnOffset,
          value.formulaValue ?? value.stringValue ?? value.numberValue ?? '');
      }));
    }
  }
}

assert.equal(ALIASES.length, 5);
assert.deepEqual(Array.from(buildReportingPlan({ now: new Date('2026-12-25T12:00:00Z') }).weeklyFormulas, row => row.length), Array(52).fill(13));
assert.equal(buildReportingPlan({ now: new Date('2026-12-25T12:00:00Z') }).cohortFormulas.length, 500);
assert.equal(updateCells(4, 0, 0, [['label', '=SUM(A1:A2)']]).updateCells.range.endColumnIndex, 2);

test('direct reporting initializer writes a safe repeatable scaffold and rejects conflicting data', async () => {
  const sheets = new FakeSheets();
  const result = await initializeReporting(sheets, { now: new Date('2026-12-25T12:00:00Z') });
  assert.deepEqual(result, { canonicalTabs: 13, aliasTabs: 5, dashboardMetrics: 19, weeklyRows: 52, cohortRows: 500 });
  assert.equal(sheets.tabs.size, 18);
  assert.equal(sheets.get('Dashboard', 1, 0), 'active_leads');
  assert.match(sheets.get('Dashboard', 1, 1), /^=COUNTIFS\(/);
  assert.match(sheets.get('Weekly', 1, 1), /^=IFERROR\(/);
  assert.match(sheets.get('Cohorts', 1, 2), /^=IFERROR\(SORT\(UNIQUE\(/);
  assert.match(sheets.get('Master Leads', 0, 0), /^=ARRAYFORMULA\(/);
  assert.match(sheets.get('Cohorts', 1, 16), /Leads!J\$2:J>=100000/);
  assert.doesNotMatch(sheets.get('Cohorts', 1, 16), /J\$2:J<900719925474099/);
  assert.equal(sheets.get('Leads', 1, 0), '', 'initializer does not write synthetic CRM data');
  const callsAfterSetup = sheets.calls.length;
  assert.ok(callsAfterSetup >= 3, 'large formula payload is split into bounded API requests');
  const oldRoundedFormula = sheets.get('Cohorts', 1, 16).replace('Leads!J$2:J>=100000', 'Leads!J$2:J>=100000,Leads!J$2:J<9007199254740990');
  sheets.set('Cohorts', 1, 16, oldRoundedFormula);
  await assert.doesNotReject(() => initializeReporting(sheets, { now: new Date('2026-12-25T12:00:00Z') }), 'an exact scaffold rerun is accepted');
  assert.equal(sheets.tabs.size, 18, 'rerun does not duplicate tabs');
  assert.doesNotMatch(sheets.get('Cohorts', 1, 16), /J\$2:J<900719925474099/,'rerun migrates the rounded follower-band formula');
  sheets.set('Master Leads', 0, 0, '=ARRAYFORMULA(Leads!A:AO)');
  await assert.doesNotReject(() => initializeReporting(sheets, { now: new Date('2026-12-25T12:00:00Z') }), 'Sheets-normalized unquoted alias formulas are accepted');

  const occupied = new FakeSheets();
  occupied.set('Weekly', 4, 0, 'user data');
  await assert.rejects(initializeReporting(occupied), /contains user data or a non-scaffold formula/);
  assert.equal(occupied.calls.length, 0, 'preflight rejection happens before any writes');

  const wrongTimezone = new FakeSheets({ timezone: 'Asia/Kolkata' });
  await assert.rejects(initializeReporting(wrongTimezone), /Etc\/UTC/);
  assert.equal(wrongTimezone.calls.length, 0);

  const wrongHeader = new FakeSheets({ mismatchHeader: 'Leads' });
  await assert.rejects(initializeReporting(wrongHeader), /header mismatch/);
  assert.equal(wrongHeader.calls.length, 0);

  const conflictingAlias = new FakeSheets();
  conflictingAlias.tabs.set('Master Leads', { title: 'Master Leads', sheetId: conflictingAlias.nextSheetId++, gridProperties: { rowCount: 1000, columnCount: 41 } });
  conflictingAlias.set('Master Leads', 0, 0, 'custom content');
  await assert.rejects(initializeReporting(conflictingAlias), /not the expected compatibility view/);
  assert.equal(conflictingAlias.calls.length, 0);
});
