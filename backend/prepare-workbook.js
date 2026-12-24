'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { columnName } = require('./sheets-crm.js');

function loadTemplates(docsDir = path.join(__dirname, '..', 'docs')) {
  return fs.readdirSync(docsDir).filter(name => name.endsWith('.csv')).sort().map(file => {
    const title = path.basename(file, '.csv');
    const firstLine = fs.readFileSync(path.join(docsDir, file), 'utf8').replace(/^\uFEFF/, '').split(/\r?\n/, 1)[0];
    const headers = firstLine.split(',');
    if (!title || headers.some(header => !header)) throw new Error(`Invalid spreadsheet header template: ${file}`);
    return { title, headers };
  });
}

async function prepareWorkbook(sheets, templates = loadTemplates(), { initializeBlankExisting = false } = {}) {
  if (!sheets || typeof sheets.getSpreadsheetMetadata !== 'function' || typeof sheets.batchUpdateSpreadsheet !== 'function'
    || typeof sheets.batchGetValues !== 'function' || typeof sheets.batchWriteValues !== 'function') throw new Error('Google Sheets client with workbook setup support is required');
  const workbook = await sheets.getSpreadsheetMetadata();
  const existing = new Set((workbook.sheets || []).map(sheet => sheet.properties?.title).filter(Boolean));
  const missing = templates.filter(template => !existing.has(template.title));
  const preexisting = templates.filter(template => existing.has(template.title));
  const current = preexisting.length ? await sheets.batchGetValues(preexisting.map(({ title, headers }) => `'${title.replace(/'/g, "''")}'!A1:${columnName(headers.length)}1`)) : [];
  const blankExisting = [];
  preexisting.forEach((template, index) => {
    const currentHeader = current[index]?.[0] || [];
    if (currentHeader.length === 0 || currentHeader.every(value => value === '')) {
      if (!initializeBlankExisting) throw new Error(`${template.title} already exists without the expected header; use --initialize-blank-tabs only if this is an empty project workbook`);
      blankExisting.push(template);
      return;
    }
    if (template.headers.some((expected, column) => currentHeader[column] !== expected)) {
      throw new Error(`${template.title} header does not match the project schema; no spreadsheet changes were made`);
    }
  });
  if (missing.length) {
    await sheets.batchUpdateSpreadsheet(missing.map(({ title, headers }) => ({ addSheet: { properties: { title, gridProperties: { rowCount: 1000, columnCount: headers.length } } } })));
  }
  const toInitialize = [...missing, ...blankExisting].map(template => ({ range: `'${template.title.replace(/'/g, "''")}'!A1:${columnName(template.headers.length)}1`, values: [template.headers] }));
  if (toInitialize.length) await sheets.batchWriteValues(toInitialize);
  return { createdTabs: missing.map(template => template.title), initializedHeaders: [...missing, ...blankExisting].map(template => template.title), checkedTabs: templates.length };
}

async function createNewWorkbook(sheets, title = 'Instagram Outreach CRM', templates = loadTemplates(), { onCreated = async () => {} } = {}) {
  if (!sheets || typeof sheets.createSpreadsheetDocument !== 'function' || typeof sheets.batchWriteValues !== 'function') throw new Error('Google Sheets client with spreadsheet creation support is required');
  if (sheets.spreadsheetId) throw new Error('New workbook creation requires a Google Sheets client without a spreadsheet ID');
  const created = await sheets.createSpreadsheetDocument({
    title,
    timeZone: 'Etc/UTC',
    sheets: templates.map(template => ({ title: template.title, columnCount: template.headers.length })),
  });
  if (typeof created.spreadsheetId !== 'string' || !/^[A-Za-z0-9_-]{10,200}$/.test(created.spreadsheetId)) throw new Error('Google did not return a valid spreadsheet ID');
  const workbook = { spreadsheetId: created.spreadsheetId, spreadsheetUrl: created.spreadsheetUrl, title, timeZone: 'Etc/UTC', tabs: templates.map(template => template.title) };
  await onCreated(workbook);
  if (Object.hasOwn(sheets, 'spreadsheetId')) sheets.spreadsheetId = created.spreadsheetId;
  const writes = templates.map(template => ({
    range: `'${template.title.replace(/'/g, "''")}'!A1:${columnName(template.headers.length)}1`,
    values: [template.headers],
  }));
  await sheets.batchWriteValues(writes);
  return workbook;
}

module.exports = { loadTemplates, prepareWorkbook, createNewWorkbook };
