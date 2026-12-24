'use strict';

const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const crypto = require('node:crypto');

const defaultDataDir = () => process.platform === 'darwin'
  ? path.join(os.homedir(), 'Library', 'Application Support', 'Instagram Outreach CRM')
  : path.join(os.homedir(), '.local', 'share', 'instagram-outreach-crm');

function loadEnvFile(file = path.join(__dirname, '.env')) {
  if (!fs.existsSync(file)) return;
  try { fs.chmodSync(file, 0o600); } catch { /* Windows uses inherited ACLs. */ }
  for (const line of fs.readFileSync(file, 'utf8').split(/\r?\n/)) {
    const match = /^\s*([A-Z][A-Z0-9_]*)\s*=\s*(.*?)\s*$/.exec(line);
    if (!match || match[2].startsWith('#') || Object.hasOwn(process.env, match[1])) continue;
    process.env[match[1]] = match[2].replace(/^(["'])(.*)\1$/, '$2');
  }
}

function ensureDataDirectory(dataDir = process.env.CRM_DATA_DIR || defaultDataDir()) {
  fs.mkdirSync(dataDir, { recursive: true, mode: 0o700 });
  try { fs.chmodSync(dataDir, 0o700); } catch { /* Platform ACLs may replace POSIX mode bits. */ }
  return dataDir;
}

function readCredential(dataDir, name) {
  const file = path.join(dataDir, name);
  try { return fs.readFileSync(file, 'utf8').trim(); }
  catch (error) { if (error.code === 'ENOENT') return ''; throw new Error(`Could not read protected local credential ${name}`); }
}

function writeCredential(dataDir, name, value) {
  if (typeof value !== 'string' || !value || /[\r\n]/.test(value)) throw new Error('Invalid credential value');
  const file = path.join(dataDir, name);
  const temporary = `${file}.${crypto.randomUUID()}.tmp`;
  try {
    fs.writeFileSync(temporary, value, { mode: 0o600, flag: 'wx' });
    try { fs.chmodSync(temporary, 0o600); } catch { /* Windows uses ACLs. */ }
    fs.renameSync(temporary, file);
    try { fs.chmodSync(file, 0o600); } catch { /* Windows uses ACLs. */ }
  } finally {
    try { fs.rmSync(temporary, { force: true }); } catch { /* Ignore cleanup failure. */ }
  }
  return file;
}

function writeEnvValue(file, key, value) {
  if (!/^[A-Z][A-Z0-9_]*$/.test(key) || typeof value !== 'string' || /[\r\n]/.test(value)) throw new Error('Invalid local configuration update');
  let lines = fs.existsSync(file) ? fs.readFileSync(file, 'utf8').split(/\r?\n/) : [];
  let found = false;
  lines = lines.map(line => {
    if (!new RegExp(`^\\s*${key}\\s*=`).test(line)) return line;
    if (found) throw new Error(`Duplicate ${key} entries in backend/.env; remove duplicates before retrying`);
    found = true;
    return `${key}=${value}`;
  });
  if (!found) lines.push(`${key}=${value}`);
  const contents = lines.join('\n').replace(/\n+$/, '') + '\n';
  const temporary = `${file}.${crypto.randomUUID()}.tmp`;
  try {
    fs.writeFileSync(temporary, contents, { mode: 0o600, flag: 'wx' });
    try { fs.chmodSync(temporary, 0o600); } catch { /* Windows uses ACLs. */ }
    fs.renameSync(temporary, file);
    try { fs.chmodSync(file, 0o600); } catch { /* Windows uses ACLs. */ }
  } finally { try { fs.rmSync(temporary, { force: true }); } catch { /* Ignore cleanup failure. */ } }
}

module.exports = { defaultDataDir, loadEnvFile, ensureDataDirectory, readCredential, writeCredential, writeEnvValue };
