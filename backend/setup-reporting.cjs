'use strict';

const { ensureDataDirectory, loadEnvFile } = require('./local-config.js');
const { makeSheetsClient } = require('./start-crm.cjs');
const { initializeReporting } = require('./reporting-initializer.js');

async function main() {
  loadEnvFile();
  const sheets = makeSheetsClient({ dataDir: ensureDataDirectory() });
  const result = await initializeReporting(sheets);
  process.stdout.write(`Reporting setup complete: ${result.canonicalTabs} canonical tabs, ${result.aliasTabs} compatibility views, ${result.dashboardMetrics} dashboard metrics, ${result.weeklyRows} weekly rows, ${result.cohortRows} cohort rows.\n`);
}

main().catch(error => {
  process.stderr.write(`${error.message}\n`);
  process.exitCode = 1;
});
