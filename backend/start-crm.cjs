'use strict';

const crypto = require('node:crypto');
const path = require('node:path');
const { loadEnvFile, ensureDataDirectory, readCredential, writeCredential } = require('./local-config.js');
const { createGoogleAccessTokenProvider, hasConfiguredOAuthClient } = require('./google-oauth.js');
const { GoogleSheetsClient } = require('./google-sheets.js');
const { createSheetsCRM } = require('./sheets-crm.js');
const { createMetaSheetsCRM } = require('./meta-sheets-crm.js');
const { createCrmServer } = require('./crm-server.js');
const { createServer: createMetaRelay } = require('./meta-relay.js');
const { createSerialWriteQueue } = require('./write-queue.js');

function makeSheetsClient({ env = process.env, dataDir = ensureDataDirectory(), fetchImpl = globalThis.fetch, requireSheetId = true } = {}) {
  if (requireSheetId && (!env.GOOGLE_SHEETS_ID || env.GOOGLE_SHEETS_ID.startsWith('replace-with-'))) throw new Error('Set GOOGLE_SHEETS_ID in backend/.env');
  if (!hasConfiguredOAuthClient(env.GOOGLE_OAUTH_CLIENT_ID, env.GOOGLE_OAUTH_CLIENT_SECRET)) throw new Error('Set the configured Google OAuth Desktop client ID and secret in backend/.env');
  const refreshToken = readCredential(dataDir, 'google-refresh-token');
  if (!refreshToken) throw new Error('Google Sheets is not authorized yet. Run: node backend/authorize-google.cjs');
  const accessToken = createGoogleAccessTokenProvider({ clientId: env.GOOGLE_OAUTH_CLIENT_ID, clientSecret: env.GOOGLE_OAUTH_CLIENT_SECRET, refreshToken, fetchImpl });
  return new GoogleSheetsClient({ spreadsheetId: requireSheetId ? env.GOOGLE_SHEETS_ID : '', getAccessToken: accessToken, fetchImpl });
}

function makeServer({ env = process.env, dataDir = ensureDataDirectory(), fetchImpl = globalThis.fetch } = {}) {
  if (!env.CRM_EXTENSION_ID || !/^[a-p]{32}$/.test(env.CRM_EXTENSION_ID)) throw new Error('Set CRM_EXTENSION_ID in backend/.env after loading the unpacked Chrome extension');
  const sheets = makeSheetsClient({ env, dataDir, fetchImpl });
  let apiToken = readCredential(dataDir, 'crm-api-token');
  let generatedApiToken = false;
  if (!apiToken) {
    apiToken = crypto.randomBytes(32).toString('base64url');
    writeCredential(dataDir, 'crm-api-token', apiToken);
    generatedApiToken = true;
  }
  const crm = createSheetsCRM(sheets, {
    fetchImpl,
    metaAccessToken: env.META_ACCESS_TOKEN || '',
    graphVersion: env.META_GRAPH_VERSION || 'v27.0',
  });
  const enqueueWrite = createSerialWriteQueue();
  const server = createCrmServer({ crm, token: apiToken, extensionId: env.CRM_EXTENSION_ID || '', enqueueWrite });
  const metaConfigured = Boolean(env.META_APP_SECRET || env.META_VERIFY_TOKEN);
  if (metaConfigured && (!env.META_APP_SECRET || !env.META_VERIFY_TOKEN)) throw new Error('Set both META_APP_SECRET and META_VERIFY_TOKEN to enable the Meta webhook');
  const metaServer = metaConfigured
    ? createMetaRelay({ appSecret: env.META_APP_SECRET, verifyToken: env.META_VERIFY_TOKEN, processEvents: createMetaSheetsCRM(sheets).processEvents, serializeWrite: enqueueWrite })
    : null;
  return { server, metaServer, apiToken, generatedApiToken };
}

if (require.main === module) {
  loadEnvFile();
  try {
    const dataDir = ensureDataDirectory();
    const { server, metaServer, apiToken, generatedApiToken } = makeServer({ dataDir });
    const port = Number(process.env.CRM_PORT || 8789);
    if (!Number.isInteger(port) || port < 1024 || port > 65535) throw new Error('CRM_PORT must be between 1024 and 65535');
    const metaPort = Number(process.env.META_RELAY_PORT || 8788);
    if (metaServer && (!Number.isInteger(metaPort) || metaPort < 1024 || metaPort > 65535 || metaPort === port)) throw new Error('META_RELAY_PORT must be a distinct port from 1024 to 65535');
    server.on('error', () => { process.stderr.write('Local CRM could not bind its loopback port.\n'); process.exitCode = 1; });
    server.listen(port, '127.0.0.1', () => {
      const tokenFile = path.join(dataDir, 'crm-api-token');
      process.stdout.write(`CRM listening on http://127.0.0.1:${port}. Press Ctrl+C to stop.\n`);
      process.stdout.write(`Local API token is stored outside the repo as ${path.basename(tokenFile)}.\n`);
      if (generatedApiToken) process.stdout.write(`Set this token in the extension now: ${apiToken}\n`);
      process.stdout.write(`Configure the extension URL as http://127.0.0.1:${port}/api/leads\n`);
      if (metaServer) {
        metaServer.on('error', () => { process.stderr.write('Meta webhook relay could not bind its loopback port.\n'); process.exitCode = 1; });
        metaServer.listen(metaPort, '127.0.0.1', () => process.stdout.write(`Meta webhook relay listening on http://127.0.0.1:${metaPort}/meta/instagram (configure a verified HTTPS proxy before enabling Meta delivery).\n`));
      }
    });
  } catch (error) {
    process.stderr.write(`${error.message}\n`);
    process.exitCode = 1;
  }
}

module.exports = { makeSheetsClient, makeServer };
