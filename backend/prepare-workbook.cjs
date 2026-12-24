'use strict';

const { loadEnvFile, ensureDataDirectory } = require('./local-config.js');
const { makeSheetsClient } = require('./start-crm.cjs');
const { prepareWorkbook } = require('./prepare-workbook.js');

async function main() {
  loadEnvFile();
  const sheets = makeSheetsClient({ dataDir: ensureDataDirectory() });
  const initializeBlankExisting = process.argv.includes('--initialize-blank-tabs');
  const result = await prepareWorkbook(sheets, undefined, { initializeBlankExisting });
  process.stdout.write(`Workbook checked: ${result.checkedTabs} tabs; created ${result.createdTabs.length}; initialized ${result.initializedHeaders.length} new headers.\n`);
}

main().catch(error => { process.stderr.write(`${error.message}\n`); process.exitCode = 1; });
