'use strict';

const path = require('node:path');
const { loadEnvFile, ensureDataDirectory, writeCredential } = require('./local-config.js');
const { authorizeGoogleSheets } = require('./google-oauth.js');

async function main() {
  loadEnvFile();
  const { GOOGLE_OAUTH_CLIENT_ID: clientId, GOOGLE_OAUTH_CLIENT_SECRET: clientSecret } = process.env;
  if (!clientId || !clientSecret) throw new Error('Set GOOGLE_OAUTH_CLIENT_ID and GOOGLE_OAUTH_CLIENT_SECRET in backend/.env first');
  const dataDir = ensureDataDirectory();
  const refreshToken = await authorizeGoogleSheets({ clientId, clientSecret });
  const file = writeCredential(dataDir, 'google-refresh-token', refreshToken);
  process.stdout.write(`Google Sheets authorization saved to the protected local app-data folder (${path.basename(file)}).\n`);
}

main().catch(error => { process.stderr.write(`${error.message}\n`); process.exitCode = 1; });
