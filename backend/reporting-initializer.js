'use strict';

const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { loadTemplates } = require('./prepare-workbook.js');
const { columnName } = require('./sheets-crm.js');

const REPORTING_SOURCE = path.join(__dirname, '..', 'scripts', 'setup-reporting.gs');
const ALIASES = [
  { title: 'Master Leads', source: 'Leads', lastColumn: 'AO' },
  { title: 'Message History', source: 'MessageEvents', lastColumn: 'AF' },
  { title: 'Profile History', source: 'MetricHistory', lastColumn: 'J' },
  { title: 'Weekly Tracker', source: 'Weekly', lastColumn: 'N' },
  { title: 'Follow-ups', source: 'OutreachHistory', lastColumn: 'R' },
];
const COHORT_CHUNK_ROWS = 20;
const MAX_UPDATE_BATCH_BYTES = 1_500_000;

function loadFormulaFunctions(source = fs.readFileSync(REPORTING_SOURCE, 'utf8')) {
  const sandbox = {};
  vm.runInNewContext(`${source}\n;globalThis.reportingExports = { weeklyFormulaRows_, cohortFormulaRows_, cohortListFormula_, dashboardCards_, dashboardMetricFormulas_ };`, sandbox, {
    filename: 'setup-reporting.gs',
    timeout: 1000,
  });
  return sandbox.reportingExports;
}

function toGridCell(value) {
  if (typeof value === 'string' && value.startsWith('=')) return { userEnteredValue: { formulaValue: value } };
  if (typeof value === 'number' && Number.isFinite(value)) return { userEnteredValue: { numberValue: value } };
  if (value instanceof Date && Number.isFinite(value.getTime())) return { userEnteredValue: { numberValue: value.getTime() / 86400000 + 25569 } };
  if (value === '' || value === null || value === undefined) return {};
  return { userEnteredValue: { stringValue: String(value) } };
}

function updateCells(sheetId, startRowIndex, startColumnIndex, grid) {
  if (!Array.isArray(grid) || !grid.length || !grid.every(row => Array.isArray(row))) throw new Error('Invalid reporting grid');
  return {
    updateCells: {
      range: {
        sheetId,
        startRowIndex,
        startColumnIndex,
        endRowIndex: startRowIndex + grid.length,
        endColumnIndex: startColumnIndex + Math.max(...grid.map(row => row.length)),
      },
      rows: grid.map(row => ({ values: row.map(toGridCell) })),
      fields: 'userEnteredValue',
    },
  };
}

function isBlankGrid(rows) {
  return rows.every(row => row.every(value => value === '' || value === null || value === undefined));
}

function matchesGrid(actual, expected) {
  for (let row = 0; row < expected.length; row++) {
    for (let column = 0; column < expected[row].length; column++) {
      const actualValue = actual[row]?.[column] ?? '';
      const expectedValue = expected[row][column] ?? '';
      if (typeof actualValue === 'number' && typeof expectedValue === 'number') {
        if (Math.abs(actualValue - expectedValue) > 1e-8) return false;
      } else if (normalizeKnownFormula(actualValue) !== normalizeKnownFormula(expectedValue)) return false;
    }
  }
  for (let row = expected.length; row < actual.length; row++) {
    if (actual[row].some(value => value !== '' && value !== null && value !== undefined)) return false;
  }
  for (let row = 0; row < Math.min(actual.length, expected.length); row++) {
    for (let column = expected[row].length; column < actual[row].length; column++) {
      const value = actual[row][column];
      if (value !== '' && value !== null && value !== undefined) return false;
    }
  }
  return true;
}

function normalizeKnownFormula(value) {
  if (typeof value !== 'string' || !value.startsWith('=')) return value;
  // Sheets rounds Number.MAX_SAFE_INTEGER in formulas. Accept only that known
  // prior scaffold expression so a rerun can migrate it to an unbounded band.
  return value.replace(/,Leads!J\$2:J<9007199254740990/g, '');
}

function dateSerial(date) {
  return date.getTime() / 86400000 + 25569;
}

function buildReportingPlan({ now = new Date(), formulaFunctions = loadFormulaFunctions() } = {}) {
  if (!(now instanceof Date) || !Number.isFinite(now.getTime())) throw new Error('A valid reporting clock is required');
  const { weeklyFormulaRows_, cohortFormulaRows_, cohortListFormula_, dashboardCards_, dashboardMetricFormulas_ } = formulaFunctions;
  const weeklyCount = 52;
  const cohortsCount = 500;
  const monday = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
  monday.setUTCDate(monday.getUTCDate() - ((monday.getUTCDay() + 6) % 7));
  const weeklyDates = Array.from({ length: weeklyCount }, (_, index) => {
    const date = new Date(monday);
    date.setUTCDate(date.getUTCDate() - (weeklyCount - index - 1) * 7);
    return dateSerial(date);
  });
  const weeklyFormulas = weeklyFormulaRows_(weeklyCount);
  const cohortFormulas = cohortFormulaRows_(cohortsCount);
  const cards = dashboardCards_();
  const dashboardFormulas = dashboardMetricFormulas_();
  if (weeklyFormulas.length !== weeklyCount || weeklyFormulas.some(row => row.length !== 13)
    || cohortFormulas.length !== cohortsCount || cohortFormulas.some(row => row.length !== 21)
    || cards.length !== dashboardFormulas.length) throw new Error('Reporting source returned an unexpected formula shape');
  return { weeklyDates, weeklyFormulas, cohortFormulas, cohortListFormula: cohortListFormula_(), cards, dashboardFormulas };
}

async function initializeReporting(sheets, { now = new Date(), templates = loadTemplates(), formulaFunctions } = {}) {
  if (!sheets || typeof sheets.getSpreadsheetMetadata !== 'function' || typeof sheets.batchGetValues !== 'function'
    || typeof sheets.batchUpdateSpreadsheet !== 'function') throw new Error('Google Sheets client with reporting setup support is required');
  const metadata = await sheets.getSpreadsheetMetadata();
  if (metadata.properties?.timeZone !== 'Etc/UTC') throw new Error('Set the Google Sheet time zone to Etc/UTC before reporting setup; no reporting changes were made');
  const byName = new Map((metadata.sheets || []).map(item => [item.properties?.title, item.properties]));
  const canonicalNames = templates.map(template => template.title);
  if (canonicalNames.some(name => !byName.has(name))) throw new Error('The workbook is missing canonical CRM tabs; prepare its headers before reporting setup');

  const headerRanges = templates.map(template => `'${template.title.replace(/'/g, "''")}'!A1:${columnName(template.headers.length)}1`);
  const headerValues = await sheets.batchGetValues(headerRanges);
  templates.forEach((template, index) => {
    const actual = headerValues[index]?.[0] || [];
    if (template.headers.some((value, column) => actual[column] !== value)) throw new Error(`${template.title} header mismatch; no reporting changes were made`);
  });

  const weeklyTemplate = templates.find(template => template.title === 'Weekly');
  const cohortTemplate = templates.find(template => template.title === 'Cohorts');
  const dashboardTemplate = templates.find(template => template.title === 'Dashboard');
  if (!weeklyTemplate || !cohortTemplate || !dashboardTemplate) throw new Error('Canonical reporting templates are incomplete');
  const plan = buildReportingPlan({ now, formulaFunctions });
  const dashboardRows = plan.cards.map(([metric, definition], index) => [metric, plan.dashboardFormulas[index], definition, '=NOW()']);
  const weeklyRows = plan.weeklyDates.map((date, index) => [date, ...plan.weeklyFormulas[index]]);
  const cohortRows = plan.cohortFormulas.map((row, index) => {
    const fullRow = [...row.slice(0, 2), index === 0 ? plan.cohortListFormula : '', ...row.slice(2)];
    return fullRow;
  });
  const preflightRanges = [
    `'Dashboard'!A2:D${plan.cards.length + 1}`,
    `'Weekly'!A2:N53`,
    `'Cohorts'!A2:V501`,
  ];
  const existingReporting = await sheets.batchGetValues(preflightRanges, { valueRenderOption: 'FORMULA' });
  const expectedReporting = [dashboardRows, weeklyRows, cohortRows];
  for (let index = 0; index < preflightRanges.length; index++) {
    const actual = existingReporting[index] || [];
    if (!isBlankGrid(actual) && !matchesGrid(actual, expectedReporting[index])) {
      throw new Error(`${preflightRanges[index]} contains user data or a non-scaffold formula; no reporting changes were made`);
    }
  }
  for (const alias of ALIASES) {
    const existing = byName.get(alias.title);
    if (!existing) continue;
    const formula = (await sheets.getValues(`'${alias.title}'!A1`, { valueRenderOption: 'FORMULA' }))[0]?.[0];
    const expected = new Set([
      `=ARRAYFORMULA('${alias.source}'!A:${alias.lastColumn})`,
      `=ARRAYFORMULA(${alias.source}!A:${alias.lastColumn})`,
    ]);
    if (!expected.has(formula)) throw new Error(`${alias.title}!A1 is not the expected compatibility view; no reporting changes were made`);
  }

  const missingAliases = ALIASES.filter(alias => !byName.has(alias.title));
  if (missingAliases.length) {
    await sheets.batchUpdateSpreadsheet(missingAliases.map(alias => ({ addSheet: { properties: { title: alias.title, gridProperties: { rowCount: 1000, columnCount: 1 } } } })));
  }
  const afterAdd = missingAliases.length ? await sheets.getSpreadsheetMetadata() : metadata;
  const sheetIds = new Map((afterAdd.sheets || []).map(item => [item.properties?.title, item.properties?.sheetId]));
  for (const name of [...canonicalNames, ...ALIASES.map(alias => alias.title)]) {
    if (!Number.isSafeInteger(sheetIds.get(name))) throw new Error(`Google Sheets did not return a valid tab ID for ${name}`);
  }

  const writeRequests = [];
  for (const alias of missingAliases) {
    const formula = `=ARRAYFORMULA('${alias.source}'!A:${alias.lastColumn})`;
    writeRequests.push(updateCells(sheetIds.get(alias.title), 0, 0, [[formula]]));
  }

  writeRequests.push(updateCells(sheetIds.get('Dashboard'), 1, 0, dashboardRows));
  writeRequests.push(updateCells(sheetIds.get('Weekly'), 1, 0, weeklyRows));
  writeRequests.push(updateCells(sheetIds.get('Cohorts'), 1, 2, [[plan.cohortListFormula]]));
  for (let start = 0; start < plan.cohortFormulas.length; start += COHORT_CHUNK_ROWS) {
    const group = plan.cohortFormulas.slice(start, start + COHORT_CHUNK_ROWS);
    writeRequests.push(updateCells(sheetIds.get('Cohorts'), 1 + start, 0, group.map(row => row.slice(0, 2))));
    writeRequests.push(updateCells(sheetIds.get('Cohorts'), 1 + start, 3, group.map(row => row.slice(2))));
  }
  if (writeRequests.length > 100) throw new Error('Reporting setup exceeds the safe request batch size');
  let updateBatch = [];
  for (const request of writeRequests) {
    const candidate = [...updateBatch, request];
    if (candidate.length > 20 || Buffer.byteLength(JSON.stringify({ requests: candidate }), 'utf8') > MAX_UPDATE_BATCH_BYTES) {
      if (!updateBatch.length) throw new Error('A reporting update exceeds the safe batch size');
      await sheets.batchUpdateSpreadsheet(updateBatch);
      updateBatch = [request];
      if (Buffer.byteLength(JSON.stringify({ requests: updateBatch }), 'utf8') > MAX_UPDATE_BATCH_BYTES) throw new Error('A reporting update exceeds the safe batch size');
    } else updateBatch = candidate;
  }
  if (updateBatch.length) await sheets.batchUpdateSpreadsheet(updateBatch);

  const formatRequests = [];
  for (const template of templates) {
    const sheetId = sheetIds.get(template.title);
    formatRequests.push({ updateSheetProperties: { properties: { sheetId, gridProperties: { frozenRowCount: 1 } }, fields: 'gridProperties.frozenRowCount' } });
    formatRequests.push({ repeatCell: { range: { sheetId, startRowIndex: 0, endRowIndex: 1, startColumnIndex: 0, endColumnIndex: template.headers.length }, cell: { userEnteredFormat: { textFormat: { bold: true }, backgroundColor: { red: 0.91, green: 0.93, blue: 0.97 } } }, fields: 'userEnteredFormat(textFormat.bold,backgroundColor)' } });
  }
  for (const alias of ALIASES) {
    const sheetId = sheetIds.get(alias.title);
    formatRequests.push({ updateSheetProperties: { properties: { sheetId, gridProperties: { frozenRowCount: 1 } }, fields: 'gridProperties.frozenRowCount' } });
  }
  formatRequests.push({ repeatCell: { range: { sheetId: sheetIds.get('Weekly'), startRowIndex: 1, endRowIndex: 53, startColumnIndex: 6, endColumnIndex: 8 }, cell: { userEnteredFormat: { numberFormat: { type: 'PERCENT', pattern: '0.0%' } } }, fields: 'userEnteredFormat.numberFormat' } });
  formatRequests.push({ repeatCell: { range: { sheetId: sheetIds.get('Weekly'), startRowIndex: 1, endRowIndex: 53, startColumnIndex: 11, endColumnIndex: 12 }, cell: { userEnteredFormat: { numberFormat: { type: 'PERCENT', pattern: '0.0%' } } }, fields: 'userEnteredFormat.numberFormat' } });
  formatRequests.push({ repeatCell: { range: { sheetId: sheetIds.get('Cohorts'), startRowIndex: 1, endRowIndex: 501, startColumnIndex: 9, endColumnIndex: 10 }, cell: { userEnteredFormat: { numberFormat: { type: 'PERCENT', pattern: '0.0%' } } }, fields: 'userEnteredFormat.numberFormat' } });
  formatRequests.push({ repeatCell: { range: { sheetId: sheetIds.get('Cohorts'), startRowIndex: 1, endRowIndex: 501, startColumnIndex: 19, endColumnIndex: 20 }, cell: { userEnteredFormat: { numberFormat: { type: 'PERCENT', pattern: '0.0%' } } }, fields: 'userEnteredFormat.numberFormat' } });
  formatRequests.push({ repeatCell: { range: { sheetId: sheetIds.get('Dashboard'), startRowIndex: 5, endRowIndex: 6, startColumnIndex: 1, endColumnIndex: 2 }, cell: { userEnteredFormat: { numberFormat: { type: 'PERCENT', pattern: '0.0%' } } }, fields: 'userEnteredFormat.numberFormat' } });
  formatRequests.push({ repeatCell: { range: { sheetId: sheetIds.get('Dashboard'), startRowIndex: 17, endRowIndex: 18, startColumnIndex: 1, endColumnIndex: 2 }, cell: { userEnteredFormat: { numberFormat: { type: 'PERCENT', pattern: '0.0%' } } }, fields: 'userEnteredFormat.numberFormat' } });
  for (let start = 0; start < formatRequests.length; start += 100) await sheets.batchUpdateSpreadsheet(formatRequests.slice(start, start + 100));

  return { canonicalTabs: canonicalNames.length, aliasTabs: ALIASES.length, dashboardMetrics: plan.cards.length, weeklyRows: plan.weeklyFormulas.length, cohortRows: plan.cohortFormulas.length };
}

module.exports = { ALIASES, buildReportingPlan, initializeReporting, isBlankGrid, loadFormulaFunctions, matchesGrid, normalizeKnownFormula, toGridCell, updateCells };
