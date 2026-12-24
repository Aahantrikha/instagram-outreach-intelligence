const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawn, execFile } = require('node:child_process');
const { test } = require('node:test');
const { SCHEMAS, createSheetsCRM } = require('../backend/sheets-crm.js');
const { createCrmServer } = require('../backend/crm-server.js');
const { createSerialWriteQueue } = require('../backend/write-queue.js');

const CRM_PORT = 8789;
const PROFILE_PREFIX = 'outreach-chrome-e2e-';
const EXTENSION_DIR = path.resolve(__dirname, '..', 'extension');
const CHROME_PATH = process.env.CHROME_FOR_TESTING_PATH || '';
const SCREENSHOT_PATH = process.env.OUTREACH_E2E_SCREENSHOT_PATH || '';
const API_TOKEN = 'synthetic-direct-crm-token-long-enough-for-test';

function memorySheets() {
  const tabs = Object.fromEntries(Object.entries(SCHEMAS).map(([name, headers]) => [name, [headers]]));
  const existing = { lead_id: 'synthetic-existing-lead', username: 'previous.e2e', created_at: '2026-12-01T00:00:00.000Z' };
  tabs.Leads.push(SCHEMAS.Leads.map(header => existing[header] ?? ''));
  return {
    tabs,
    async batchGetValues(ranges) {
      return ranges.map(range => {
        const title = /^'(.+)'!/.exec(range)[1].replace(/''/g, "'");
        const rows = structuredClone(tabs[title] || []);
        const rowRange = /!A(\d+):[A-Z]+(\d+)$/.exec(range);
        if (rowRange) return rows.slice(Number(rowRange[1]) - 1, Number(rowRange[2]));
        return range.endsWith('!A:A') ? rows.map(row => row.slice(0, 1)) : rows;
      });
    },
    async batchWriteValues(writes) {
      for (const write of writes) {
        const match = /^'(.+)'!A(\d+):[A-Z]+\d+$/.exec(write.range);
        if (!match) throw new Error('Unexpected Sheets range in browser fixture');
        const title = match[1].replace(/''/g, "'");
        tabs[title][Number(match[2]) - 1] = structuredClone(write.values[0]);
      }
      return { totalUpdatedRows: writes.length };
    },
  };
}

class CdpClient {
  constructor(socket) {
    this.socket = socket;
    this.sequence = 0;
    this.pending = new Map();
    this.events = [];
    socket.addEventListener('message', event => {
      let message;
      try { message = JSON.parse(event.data); } catch { return; }
      if (!message.id) { this.events.push(message); return; }
      const pending = this.pending.get(message.id);
      if (!pending) return;
      clearTimeout(pending.timer);
      this.pending.delete(message.id);
      if (message.error) pending.reject(new Error(message.error.message || 'Chrome DevTools command failed'));
      else pending.resolve(message.result || {});
    });
    socket.addEventListener('close', () => {
      for (const pending of this.pending.values()) {
        clearTimeout(pending.timer);
        pending.reject(new Error('Chrome DevTools connection closed'));
      }
      this.pending.clear();
    });
  }

  static connect(url) {
    return new Promise((resolve, reject) => {
      const socket = new WebSocket(url);
      socket.addEventListener('open', () => resolve(new CdpClient(socket)), { once: true });
      socket.addEventListener('error', () => reject(new Error('Could not connect to Chrome DevTools')) , { once: true });
    });
  }

  send(method, params = {}, sessionId) {
    const id = ++this.sequence;
    const message = { id, method, params };
    if (sessionId) message.sessionId = sessionId;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(id);
        reject(new Error(`Chrome DevTools timed out: ${method}`));
      }, 15000);
      this.pending.set(id, { resolve, reject, timer });
      try { this.socket.send(JSON.stringify(message)); }
      catch (error) {
        clearTimeout(timer);
        this.pending.delete(id);
        reject(error);
      }
    });
  }

  close() {
    try { this.socket.close(); } catch {}
  }
}

const delay = ms => new Promise(resolve => setTimeout(resolve, ms));

async function waitFor(fn, timeoutMs, description) {
  const deadline = Date.now() + timeoutMs;
  let lastError;
  while (Date.now() < deadline) {
    try {
      const value = await fn();
      if (value) return value;
    } catch (error) { lastError = error; }
    await delay(100);
  }
  throw new Error(`Timed out waiting for ${description}${lastError ? ` (${lastError.message})` : ''}`);
}

async function getDevtoolsEndpoint(profileDir, chromeProcess) {
  const activePortFile = path.join(profileDir, 'DevToolsActivePort');
  const lines = await waitFor(() => {
    if (chromeProcess.exitCode !== null) throw new Error(`Chrome exited with code ${chromeProcess.exitCode}`);
    if (!fs.existsSync(activePortFile)) return null;
    const content = fs.readFileSync(activePortFile, 'utf8').trim().split(/\r?\n/);
    return content.length >= 2 && /^\d+$/.test(content[0]) ? content : null;
  }, 20000, 'Chrome DevTools port file');
  const port = Number(lines[0]);
  if (port < 1 || port > 65535) throw new Error('Chrome wrote an invalid DevTools port');
  const response = await fetch(`http://127.0.0.1:${port}/json/version`);
  if (!response.ok) throw new Error(`Chrome DevTools endpoint returned HTTP ${response.status}`);
  const version = await response.json();
  return { port, webSocketDebuggerUrl: version.webSocketDebuggerUrl, product: version.Browser };
}

async function evaluate(cdp, sessionId, expression) {
  const result = await cdp.send('Runtime.evaluate', {
    expression,
    returnByValue: true,
    awaitPromise: true,
    userGesture: true,
  }, sessionId);
  if (result.exceptionDetails) {
    const description = result.exceptionDetails.exception?.description || result.exceptionDetails.text;
    throw new Error(`Chrome page script failed: ${description}`);
  }
  return result.result?.value;
}

function normalizedPath(value) {
  return path.resolve(value).replace(/\\/g, '/').toLowerCase();
}

function extensionIdFromPreferences(profileDir) {
  const preferencePaths = [
    path.join(profileDir, 'Default', 'Preferences'),
    path.join(profileDir, 'Default', 'Secure Preferences'),
  ];
  for (const preferencePath of preferencePaths) {
    try {
      const preferences = JSON.parse(fs.readFileSync(preferencePath, 'utf8'));
      const settings = preferences.extensions?.settings || {};
      for (const [id, setting] of Object.entries(settings)) {
        const storedPath = setting.path || setting.from_webstore_path;
        const name = setting.manifest?.name || setting.name;
        if ((storedPath && normalizedPath(storedPath) === normalizedPath(EXTENSION_DIR)) || name === 'Outreach Lead Logger') return id;
      }
    } catch {}
  }
  return '';
}

async function loadedExtensionId(cdp, profileDir) {
  const target = await cdp.send('Target.createTarget', { url: 'chrome://extensions/' });
  const attached = await cdp.send('Target.attachToTarget', { targetId: target.targetId, flatten: true });
  const sessionId = attached.sessionId;
  await cdp.send('Page.enable', {}, sessionId);
  await cdp.send('Runtime.enable', {}, sessionId);
  const listScript = `(() => {
    const manager = document.querySelector('extensions-manager');
    const list = manager?.shadowRoot?.querySelector('extensions-item-list');
    const items = [...(list?.shadowRoot?.querySelectorAll('extensions-item') || [])];
    return items.map(item => ({
      id: item.getAttribute('id') || item.id || item.data?.id || '',
      name: item.data?.name || item.shadowRoot?.querySelector('#name')?.textContent?.trim() || ''
    }));
  })()`;
  try {
    const id = await waitFor(async () => {
      const items = await evaluate(cdp, sessionId, listScript);
      return items?.find(item => item.name === 'Outreach Lead Logger' && item.id)?.id || '';
    }, 5000, 'the unpacked extension card');
    if (id) return id;
  } catch (error) {
    if (/Timed out waiting for the unpacked extension card/.test(error.message)) return '';
    throw error;
  } finally {
    try { await cdp.send('Target.closeTarget', { targetId: target.targetId }); } catch {}
  }
  return extensionIdFromPreferences(profileDir);
}

async function attachPage(cdp, url) {
  const target = await cdp.send('Target.createTarget', { url });
  const attached = await cdp.send('Target.attachToTarget', { targetId: target.targetId, flatten: true });
  const sessionId = attached.sessionId;
  await cdp.send('Page.enable', {}, sessionId);
  await cdp.send('Runtime.enable', {}, sessionId);
  await waitFor(() => evaluate(cdp, sessionId, 'document.readyState === "complete"'), 10000, 'extension popup page load');
  return { targetId: target.targetId, sessionId };
}

function hasExited(child) {
  return child.exitCode !== null || child.signalCode !== null;
}

function waitForExit(child, timeoutMs) {
  if (hasExited(child)) return Promise.resolve(true);
  return new Promise(resolve => {
    const finish = () => {
      clearTimeout(timer);
      child.removeListener('exit', finish);
      child.removeListener('error', finish);
      resolve(true);
    };
    const timer = setTimeout(() => {
      child.removeListener('exit', finish);
      child.removeListener('error', finish);
      resolve(hasExited(child));
    }, timeoutMs);
    child.once('exit', finish);
    child.once('error', finish);
  });
}

function waitForSpawn(child) {
  return new Promise((resolve, reject) => {
    child.once('spawn', resolve);
    child.once('error', error => reject(new Error(`Could not start Chrome for Testing: ${error.message}`)));
  });
}

function killProcessTree(child) {
  if (process.platform !== 'win32' || !child.pid) {
    try { child.kill('SIGKILL'); } catch {}
    return Promise.resolve();
  }
  return new Promise(resolve => {
    execFile('taskkill.exe', ['/PID', String(child.pid), '/T', '/F'], { windowsHide: true }, () => resolve());
  });
}

async function closeProcess(child, timeoutMs = 5000) {
  if (await waitForExit(child, timeoutMs)) return true;
  await killProcessTree(child);
  return waitForExit(child, 5000);
}

test('Chrome for Testing saves and retries a lead through the direct local CRM', async t => {
  if (process.versions.node.split('.')[0] < 22) {
    t.skip('Built-in WebSocket support requires Node.js 22 or newer.');
    return;
  }
  if (!CHROME_PATH || !fs.existsSync(CHROME_PATH)) {
    t.skip('Set CHROME_FOR_TESTING_PATH to a Chrome for Testing executable; regular Chrome is not used.');
    return;
  }
  const manifestPath = path.join(EXTENSION_DIR, 'manifest.json');
  if (!fs.existsSync(manifestPath)) throw new Error('Extension directory is missing its manifest.');
  const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
  assert.equal(manifest.action?.default_popup, 'popup.html', 'toolbar action is configured to open the tested popup');

  let chromeProcess;
  let chromeSpawned = false;
  let cdp;
  let crmServer;
  let sheets;
  const requests = [];
  let profileDir;
  let profileOwned = false;
  t.after(async () => {
    let browserStopped = true;
    try {
      if (cdp) {
        try { await cdp.send('Browser.close', {}); } catch {}
      }
      if (chromeProcess && chromeSpawned) browserStopped = await closeProcess(chromeProcess);
      if (cdp) cdp.close();
      if (browserStopped && profileOwned && profileDir && path.dirname(profileDir) === os.tmpdir() && path.basename(profileDir).startsWith(PROFILE_PREFIX)) {
        await fs.promises.rm(profileDir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
        if (fs.existsSync(profileDir)) throw new Error('Owned Chrome test profile was not removed.');
      }
    } finally {
      if (crmServer?.listening) await new Promise(resolve => crmServer.close(resolve));
    }
    if (!browserStopped) throw new Error('Chrome did not exit; preserved the isolated profile for safe cleanup.');
  });

  profileDir = await fs.promises.mkdtemp(path.join(os.tmpdir(), PROFILE_PREFIX));
  profileOwned = true;
  const args = [
    `--user-data-dir=${profileDir}`,
    '--remote-debugging-address=127.0.0.1',
    '--remote-debugging-port=0',
    '--remote-allow-origins=*',
    `--disable-extensions-except=${EXTENSION_DIR}`,
    `--load-extension=${EXTENSION_DIR}`,
    '--no-first-run',
    '--no-default-browser-check',
    '--disable-background-networking',
    '--disable-component-update',
    '--disable-sync',
    '--disable-default-apps',
  ];
  if (SCREENSHOT_PATH) args.push('--headless=new', '--window-size=520,1800');
  else args.push('--window-position=-32000,-32000');
  chromeProcess = spawn(CHROME_PATH, args, { cwd: path.dirname(CHROME_PATH), stdio: 'ignore', windowsHide: true });
  await waitForSpawn(chromeProcess);
  chromeSpawned = true;
  const endpoint = await getDevtoolsEndpoint(profileDir, chromeProcess);
  cdp = await CdpClient.connect(endpoint.webSocketDebuggerUrl);
  const browserVersion = await cdp.send('Browser.getVersion');
  t.diagnostic(`Isolated browser: ${browserVersion.product}`);

  const extensionId = await loadedExtensionId(cdp, profileDir);
  if (!extensionId) {
    t.skip('This Chrome build did not load the unpacked extension from --load-extension; use the approved Chrome for Testing build.');
    return;
  }
  assert.match(extensionId, /^[a-p]{32}$/);

  sheets = memorySheets();
  const actualCrm = createSheetsCRM(sheets, { now: () => '2026-12-23T10:00:00.000Z' });
  const crm = {
    async saveLead(input) {
      requests.push(structuredClone(input));
      if (requests.length === 1) {
        await delay(250);
        throw new Error('Synthetic transient Sheets failure');
      }
      await delay(250);
      return actualCrm.saveLead(input);
    },
    recordOutreach: input => actualCrm.recordOutreach(input),
    checkConnection: () => actualCrm.checkConnection(),
    readTabs: () => actualCrm.readTabs(),
  };
  crmServer = createCrmServer({ crm, token: API_TOKEN, extensionId, enqueueWrite: createSerialWriteQueue() });
  try {
    await new Promise((resolve, reject) => {
      crmServer.once('error', reject);
      crmServer.listen(CRM_PORT, '127.0.0.1', resolve);
    });
  } catch (error) {
    if (error.code === 'EADDRINUSE') {
      t.skip(`127.0.0.1:${CRM_PORT} is occupied; left the existing service untouched.`);
      return;
    }
    throw error;
  }
  const crmPort = CRM_PORT;
  const observedRequests = [];
  crmServer.on('request', (req, res) => {
    const observed = { method: req.method, path: req.url, origin: req.headers.origin || '', status: 0, finished: false, responseHeaders: {} };
    observedRequests.push(observed);
    res.on('finish', () => {
      observed.status = res.statusCode;
      observed.finished = true;
      observed.responseHeaders = Object.fromEntries(Object.entries(res.getHeaders()).filter(([name]) => name.startsWith('access-control-')));
    });
  });
  const popupUrl = `chrome-extension://${extensionId}/popup.html`;
  try {
    await cdp.send('Browser.setPermission', { permission: { name: 'loopback-network' }, setting: 'granted', origin: `chrome-extension://${extensionId}` });
    t.diagnostic('Granted Chrome local-network access to the isolated extension origin for this synthetic test.');
  } catch (error) {
    t.diagnostic(`Chrome local-network permission override unavailable: ${error.message}`);
  }
  const page = await attachPage(cdp, popupUrl);
  await cdp.send('Network.enable', {}, page.sessionId);
  assert.equal(await evaluate(cdp, page.sessionId, "navigator.permissions.query({name:'loopback-network'}).then(permission=>permission.state)"), 'granted', 'isolated browser grants the extension local CRM access');
  t.diagnostic(`Direct CRM listener on 127.0.0.1:${crmPort}; extension ID matched its CORS origin.`);
  t.diagnostic(`Extension CRM permission check: ${await evaluate(cdp, page.sessionId, `JSON.stringify({hosts:chrome.runtime.getManifest().host_permissions, allowed:OutreachN8nEndpoint.isAllowedCrmEndpoint('http://127.0.0.1:${crmPort}/api/leads')})`)}`);
  t.diagnostic(`Granted host permissions: ${await evaluate(cdp, page.sessionId, `chrome.permissions.getAll().then(p=>JSON.stringify(p))`)}`);
  const setupScript = `(() => {
    const set = (id, value) => {
      const element = document.getElementById(id);
      if (!element) throw new Error('Missing popup field: ' + id);
      element.value = value;
      element.dispatchEvent(new Event('input', { bubbles: true }));
      element.dispatchEvent(new Event('change', { bubbles: true }));
    };
    set('endpoint', 'http://127.0.0.1:${crmPort}/api/leads');
    set('token', '${API_TOKEN}');
    set('username', '@E2E.Lead');
    set('previous-username', 'previous.e2e');
    document.getElementById('username-change-confirmed').checked = true;
    set('name', 'Test Lead');
    set('notes', 'Chrome E2E fixture only');
    set('cohort', 'Q4 E2E');
    set('initial-draft', 'Hello from a saved draft; this must not be sent.');
    set('followers', '125');
    set('following', '');
    set('bio', 'Public fixture biography — manually confirmed.');
    set('post-count', '53');
    set('instagram-account-id', '17841400000000001');
    set('account-type', 'creator');
    set('is-verified', 'true');
    return true;
  })()`;
  t.diagnostic('Populating the local CRM endpoint and synthetic lead fields.');
  assert.equal(await evaluate(cdp, page.sessionId, setupScript), true, 'synthetic lead fields are displayed before submission');
  await evaluate(cdp, page.sessionId, 'document.getElementById("check-connection").click()');
  const connectionStatus = await waitFor(async () => {
    const text = await evaluate(cdp, page.sessionId, 'document.getElementById("status")?.textContent || ""');
    return text.includes('Google Sheets connection works.') ? text : '';
  }, 5000, `the direct CRM health-check status; popup ${await evaluate(cdp, page.sessionId, 'JSON.stringify({status:document.getElementById("status")?.textContent,endpoint:document.getElementById("endpoint")?.value,tokenLength:document.getElementById("token")?.value.length,checkDisabled:document.getElementById("check-connection")?.disabled})')}; requests ${JSON.stringify(observedRequests)}; network ${JSON.stringify(cdp.events.filter(event => event.method?.startsWith('Network.')).slice(-8).map(({method,params})=>({method,url:params?.request?.url,error:params?.errorText,status:params?.response?.status})))}`);
  assert.equal(connectionStatus, `Google Sheets connection works. Verified the Leads header (${SCHEMAS.Leads.length} columns).`);
  if (SCREENSHOT_PATH) {
    await evaluate(cdp, page.sessionId, 'document.querySelectorAll("details")[1].open = true');
    const metrics = await cdp.send('Page.getLayoutMetrics', {}, page.sessionId);
    const size = metrics.cssContentSize;
    if (!size?.width || !size?.height) throw new Error('Could not determine extension popup size for screenshot');
    const contentHeight = await evaluate(cdp, page.sessionId, 'Math.max(document.documentElement.scrollHeight, document.body.scrollHeight)');
    const screenshot = await cdp.send('Page.captureScreenshot', {
      format: 'png',
      fromSurface: true,
      captureBeyondViewport: true,
      clip: { x: 0, y: 0, width: size.width, height: Math.min(size.height, contentHeight || size.height), scale: 1 },
    }, page.sessionId);
    fs.mkdirSync(path.dirname(SCREENSHOT_PATH), { recursive: true });
    fs.writeFileSync(SCREENSHOT_PATH, Buffer.from(screenshot.data, 'base64'));
    t.diagnostic(`Saved synthetic popup screenshot to ${SCREENSHOT_PATH}`);
  }
  const submitScript = `(() => {
    const save = document.getElementById('save');
    save.click();
    const disabledDuringRequest = save.disabled;
    save.click();
    return disabledDuringRequest;
  })()`;
  assert.equal(await evaluate(cdp, page.sessionId, submitScript), true, 'save is disabled immediately while the local CRM responds');
  const firstStatus = await waitFor(async () => {
    const text = await evaluate(cdp, page.sessionId, 'document.getElementById("status")?.textContent || ""');
    return text && text !== 'Saving…' ? text : '';
  }, 10000, `the first CRM response; popup state ${await evaluate(cdp, page.sessionId, 'JSON.stringify({status:document.getElementById("status")?.textContent, endpoint:document.getElementById("endpoint")?.value, disabled:document.getElementById("save")?.disabled})')}; server requests ${JSON.stringify(observedRequests)}; network ${JSON.stringify(cdp.events.filter(event => event.method?.startsWith('Network.')).slice(-12).map(({method,params})=>({method,url:params?.request?.url,requestMethod:params?.request?.method,error:params?.errorText,status:params?.response?.status})))}`);
  assert.equal(requests.length, 1, `the first request reached the local CRM (popup status: ${firstStatus})`);
  assert.equal(requests.length, 1, 'a repeat click while pending sends only one request');
  const failureStatus = await waitFor(async () => {
    const text = await evaluate(cdp, page.sessionId, 'document.getElementById("status")?.textContent || ""');
    return text.startsWith('Could not save:') ? text : '';
  }, 10000, 'the recoverable failure status');
  assert.match(failureStatus, /Could not save.*entries are still here.*retry/i);
  assert.equal(await evaluate(cdp, page.sessionId, 'document.getElementById("username").value'), '@E2E.Lead', 'failed save preserves the exact user-entered username for review/retry');
  assert.equal(await evaluate(cdp, page.sessionId, 'document.getElementById("initial-draft").value'), 'Hello from a saved draft; this must not be sent.');
  assert.equal(await evaluate(cdp, page.sessionId, 'document.getElementById("save").disabled'), false);
  await evaluate(cdp, page.sessionId, 'document.getElementById("save").click()');
  const status = await waitFor(async () => {
    const text = await evaluate(cdp, page.sessionId, 'document.getElementById("status")?.textContent || ""');
    return text && text !== 'Saving…' ? text : '';
  }, 10000, 'the extension success status');
  assert.equal(status, 'Lead updated.');
  assert.equal(requests.length, 2, 'the explicit retry sends once after the failed attempt');
  const captured = requests[0];
  const retried = requests[1];
  for (const field of ['username','previousUsername','usernameChangeConfirmed','displayName','notes','cohort','initialDraft','followers','following','metricsSource','bio','postCount','instagramAccountId','accountType','isVerified','capturedAt','profileCapturedAt']) assert.equal(retried[field], captured[field], `retry preserves ${field}`);
  assert.deepEqual(Object.keys(captured).sort(), ['capturedAt','cohort','displayName','following','followers','initialDraft','metricsSource','notes','username','previousUsername','usernameChangeConfirmed','bio','postCount','instagramAccountId','accountType','isVerified','profileCapturedAt'].sort());
  assert.equal(captured.username, 'e2e.lead');
  assert.equal(captured.previousUsername, 'previous.e2e');
  assert.equal(captured.usernameChangeConfirmed, true);
  assert.equal(captured.displayName, 'Test Lead');
  assert.equal(captured.notes, 'Chrome E2E fixture only');
  assert.equal(captured.cohort, 'Q4 E2E');
  assert.equal(captured.initialDraft, 'Hello from a saved draft; this must not be sent.');
  assert.equal(captured.followers, 125);
  assert.equal(captured.following, null);
  assert.equal(captured.metricsSource, 'manual_user_verified');
  assert.equal(captured.bio, 'Public fixture biography — manually confirmed.');
  assert.equal(captured.postCount, 53);
  assert.equal(captured.instagramAccountId, '17841400000000001', 'Instagram account ID is transported as exact text');
  assert.equal(captured.accountType, 'creator');
  assert.equal(captured.isVerified, true);
  assert.equal(new Date(captured.profileCapturedAt).toISOString(), captured.profileCapturedAt);
  assert.equal(new Date(captured.capturedAt).toISOString(), captured.capturedAt);
  const savedLead = Object.fromEntries(SCHEMAS.Leads.map((header, index) => [header, sheets.tabs.Leads[1][index]]));
  assert.equal(savedLead.username, 'e2e.lead');
  assert.equal(savedLead.lead_id, 'synthetic-existing-lead');
  assert.equal(sheets.tabs.OutreachHistory.length, 2, 'the initial outreach is saved as one history event');
  const draft = Object.fromEntries(SCHEMAS.OutreachHistory.map((header, index) => [header, sheets.tabs.OutreachHistory[1][index]]));
  assert.equal(draft.event_type, 'draft_created');
  assert.equal(draft.draft_text, 'Hello from a saved draft; this must not be sent.');
  assert.equal(draft.sent_text, '', 'Chrome E2E saved a draft and sent no messages');

  const outreachSetup = `(() => {
    const set = (id, value) => {
      const element = document.getElementById(id);
      element.value = value;
      element.dispatchEvent(new Event('input', { bubbles: true }));
      element.dispatchEvent(new Event('change', { bubbles: true }));
    };
    set('outreach-username', 'e2e.lead');
    set('outreach-event-type', 'sent_manual');
    set('outreach-channel', 'instagram');
    set('outreach-sent-text', 'Synthetic text manually sent outside the CRM.');
    set('outreach-notes', 'Synthetic outcome: waiting for reply.');
    document.getElementById('outreach-use-initial-draft').checked = true;
    document.getElementById('outreach-use-initial-draft').dispatchEvent(new Event('change', { bubbles: true }));
    document.getElementById('record-outreach').click();
    return document.getElementById('record-outreach').disabled;
  })()`;
  assert.equal(await evaluate(cdp, page.sessionId, outreachSetup), true, 'outreach logging disables repeat submission while pending');
  const outreachStatus = await waitFor(async () => {
    const text = await evaluate(cdp, page.sessionId, 'document.getElementById("outreach-status")?.textContent || ""');
    return text.includes('Outreach recorded in the spreadsheet.') ? text : '';
  }, 10000, 'manual outreach log completion');
  assert.equal(outreachStatus, 'Outreach recorded in the spreadsheet. Nothing was sent by the CRM.');
  assert.equal(sheets.tabs.OutreachHistory.length, 2, 'the saved draft row is updated, not duplicated');
  const sentDraft = Object.fromEntries(SCHEMAS.OutreachHistory.map((header, index) => [header, sheets.tabs.OutreachHistory[1][index]]));
  assert.equal(sentDraft.event_type, 'sent_manual');
  assert.equal(sentDraft.draft_text, 'Hello from a saved draft; this must not be sent.');
  assert.equal(sentDraft.sent_text, 'Synthetic text manually sent outside the CRM.');
  const contactedLead = Object.fromEntries(SCHEMAS.Leads.map((header, index) => [header, sheets.tabs.Leads[1][index]]));
  assert.equal(contactedLead.status, 'contacted');
  assert.ok(contactedLead.last_contacted_at);
  assert.deepEqual(observedRequests.filter(request => request.method === 'POST').map(request => request.path), ['/api/leads', '/api/leads', '/api/outreach']);
});
