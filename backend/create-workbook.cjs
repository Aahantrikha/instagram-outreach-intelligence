'use strict';

const path = require('node:path');
const { loadEnvFile, ensureDataDirectory, writeEnvValue } = require('./local-config.js');
const { makeSheetsClient } = require('./start-crm.cjs');
const { createNewWorkbook, loadTemplates } = require('./prepare-workbook.js');

async function main() {
  const envFile = path.join(__dirname, '.env');
  loadEnvFile(envFile);
  const currentId = process.env.GOOGLE_SHEETS_ID || '';
  if (currentId && !currentId.startsWith('replace-with-')) throw new Error('GOOGLE_SHEETS_ID is already set. Use node backend/prepare-workbook.cjs for that spreadsheet.');
  const sheets = makeSheetsClient({ dataDir: ensureDataDirectory(), requireSheetId: false });
  const title = process.env.CRM_SHEET_TITLE || 'Instagram Outreach CRM';
  let created;
  let sheetIdSaved = false;
  let workbook;
  try {
    workbook = await createNewWorkbook(sheets, title, loadTemplates(), { onCreated: async sheet => {
      created = sheet;
      writeEnvValue(envFile, 'GOOGLE_SHEETS_ID', sheet.spreadsheetId);
      sheetIdSaved = true;
    } });
  } catch (error) {
    if (created?.spreadsheetUrl) {
      const recovery = sheetIdSaved
        ? 'The Sheet ID is saved, but header initialization failed. If this is still the blank workbook created by this command, run node backend/prepare-workbook.cjs --initialize-blank-tabs.'
        : `The Sheet ID was not saved. Set GOOGLE_SHEETS_ID=${created.spreadsheetId} in backend/.env before using it.`;
      process.stderr.write(`${recovery}\n${created.spreadsheetUrl}\n`);
    }
    throw error;
  }
  process.stdout.write(`Created ${workbook.title} with ${workbook.tabs.length} project tabs, UTC timezone, and headers only.\n${workbook.spreadsheetUrl}\n`);
}

main().catch(error => { process.stderr.write(`${error.message}\n`); process.exitCode = 1; });
