const byId = id => document.getElementById(id);
const status = byId('status');
let saveInFlight = false;
let connectionCheckInFlight = false;
// Keep one metric observation timestamp across explicit retries after an
// ambiguous network failure. A changed pair of counts starts a new observation.
let pendingMetricObservation = null;
let pendingProfileObservation = null;
let pendingEnrichmentRequest = null;
let pendingManualOutreach = null;
async function loopbackAccessDenied() {
  try {
    return (await navigator.permissions.query({ name: 'loopback-network' })).state === 'denied';
  } catch { return false; }
}
byId('use-current').addEventListener('click', async () => {
  try {
    const [tab] = await chrome.tabs.query({active:true,currentWindow:true});
    const username = OutreachProfileUrl.usernameFromProfileUrl(tab?.url || '');
    if (!username) { status.textContent = 'Open an Instagram profile first.'; return; }
    byId('username').value = username.toLowerCase();
    status.textContent = 'Username filled from the current profile URL. Review and edit before saving.';
  } catch { status.textContent = 'Could not read the current tab URL.'; }
});
chrome.storage.local.get(['endpoint'], ({endpoint}) => { if(endpoint) byId('endpoint').value = endpoint; });
chrome.storage.local.get(['callerInstagramAccountId'], ({callerInstagramAccountId}) => { if(callerInstagramAccountId) byId('caller-account-id').value = callerInstagramAccountId; });
chrome.storage.session.get(['token'], ({token}) => { if(token) byId('token').value = token; });
byId('endpoint').addEventListener('change', () => chrome.storage.local.set({endpoint: byId('endpoint').value.trim()}));
byId('caller-account-id').addEventListener('change', () => chrome.storage.local.set({callerInstagramAccountId: byId('caller-account-id').value.trim()}));
byId('token').addEventListener('change', () => chrome.storage.session.set({token: byId('token').value}));
for (const id of ['outreach-username', 'outreach-event-type', 'outreach-channel', 'outreach-sent-text', 'outreach-use-initial-draft', 'outreach-notes', 'outreach-outcome']) {
  byId(id).addEventListener('input', () => { pendingManualOutreach = null; });
  byId(id).addEventListener('change', () => { pendingManualOutreach = null; });
}
byId('record-outreach').addEventListener('click', async () => {
  if (saveInFlight || connectionCheckInFlight) return;
  const username = byId('outreach-username').value.trim().replace(/^@+/, '').toLowerCase();
  const eventType = byId('outreach-event-type').value;
  const channel = byId('outreach-channel').value;
  const sentText = byId('outreach-sent-text').value.trim();
  const useInitialDraft = byId('outreach-use-initial-draft').checked;
  const notes = byId('outreach-notes').value.trim();
  const outcome = byId('outreach-outcome').value.trim();
  const outreachStatus = byId('outreach-status');
  if (!/^[a-z0-9._]{1,30}$/.test(username)) { outreachStatus.textContent = 'Enter a valid Instagram username.'; return; }
  if (!['sent_manual', 'call_note', 'other'].includes(eventType)) { outreachStatus.textContent = 'Choose a supported outreach action.'; return; }
  if (!['instagram', 'email', 'phone', 'other'].includes(channel)) { outreachStatus.textContent = 'Choose a supported outreach channel.'; return; }
  if (eventType === 'sent_manual' && !sentText) { outreachStatus.textContent = 'Enter the exact message you sent.'; return; }
  if (useInitialDraft && eventType !== 'sent_manual') { outreachStatus.textContent = 'Only a manual send can update a saved draft.'; return; }
  if (eventType !== 'sent_manual' && !notes) { outreachStatus.textContent = 'Add a note for this outreach action.'; return; }
  if (sentText.length > 4000 || notes.length > 2000 || outcome.length > 120) { outreachStatus.textContent = 'Outreach text exceeds the allowed length.'; return; }
  const endpoint = byId('endpoint').value.trim() || 'http://127.0.0.1:8789/api/leads';
  if (!OutreachN8nEndpoint.isAllowedCrmEndpoint(endpoint) || new URL(endpoint).port !== '8789' || !endpoint.endsWith('/api/leads')) {
    outreachStatus.textContent = 'Manual outreach logging requires the direct local CRM.'; return;
  }
  const token = byId('token').value;
  if (!token) { outreachStatus.textContent = 'Set the local API token in Local CRM connection.'; return; }
  if (!pendingManualOutreach) {
    pendingManualOutreach = { username, eventType, channel, sentText, useInitialDraft, notes, outcome, occurredAt: new Date().toISOString() };
  }
  const button = byId('record-outreach');
  saveInFlight = true;
  button.disabled = true;
  byId('save').disabled = true;
  byId('enrich').disabled = true;
  outreachStatus.textContent = 'Recording outreach…';
  try {
    const response = await fetch(endpoint.replace(/\/api\/leads$/, '/api/outreach'), {
      method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Outreach-Token': token },
      body: JSON.stringify(pendingManualOutreach),
    });
    let result = {};
    try { result = await response.json(); } catch {}
    if (!response.ok) throw new Error(result?.message || `Local CRM returned HTTP ${response.status}`);
    outreachStatus.textContent = result.action === 'duplicate' ? 'This outreach was already recorded.' : 'Outreach recorded in the spreadsheet. Nothing was sent by the CRM.';
    for (const id of ['outreach-username', 'outreach-sent-text', 'outreach-notes', 'outreach-outcome']) byId(id).value = '';
    byId('outreach-use-initial-draft').checked = false;
    byId('outreach-event-type').value = 'sent_manual';
    byId('outreach-channel').value = 'instagram';
    pendingManualOutreach = null;
  } catch (error) {
    const blocked = await loopbackAccessDenied();
    outreachStatus.textContent = blocked
      ? 'Chrome denied local CRM access. Allow Loopback network access, then retry.'
      : `Could not record outreach: ${error.message}. Your entries are still here; retry is safe.`;
  } finally {
    saveInFlight = false;
    button.disabled = false;
    byId('save').disabled = false;
    byId('enrich').disabled = false;
  }
});
byId('check-connection').addEventListener('click', async () => {
  if (saveInFlight || connectionCheckInFlight) return;
  const endpoint = byId('endpoint').value.trim() || 'http://127.0.0.1:8789/api/leads';
  const endpointUrl = OutreachN8nEndpoint.isAllowedCrmEndpoint(endpoint) ? new URL(endpoint) : null;
  if (!endpointUrl || endpointUrl.port !== '8789' || !/\/api\/(?:leads|enrich)$/.test(endpointUrl.pathname)) {
    status.textContent = 'Set the direct local CRM URL before checking the connection.';
    return;
  }
  connectionCheckInFlight = true;
  const button = byId('check-connection');
  button.disabled = true;
  byId('save').disabled = true;
  byId('enrich').disabled = true;
  status.textContent = 'Checking the local CRM…';
  try {
    const healthUrl = endpoint.replace(/\/api\/(?:leads|enrich)$/, '/health');
    const response = await fetch(healthUrl, { method: 'GET', cache: 'no-store' });
    let result = {};
    try { result = await response.json(); } catch {}
    if (!response.ok || result.ok !== true || result.service !== 'instagram-outreach-crm') {
      throw new Error(`Local CRM returned HTTP ${response.status}`);
    }
    const token = byId('token').value;
    if (!token) {
      status.textContent = 'Local CRM is reachable. Enter the local API token to verify Google Sheets.';
      return;
    }
    const sheetResponse = await fetch(endpoint.replace(/\/api\/(?:leads|enrich)$/, '/api/status'), {
      method: 'GET', cache: 'no-store', headers: { 'X-Outreach-Token': token },
    });
    let sheetResult = {};
    try { sheetResult = await sheetResponse.json(); } catch {}
    if (!sheetResponse.ok || sheetResult.ok !== true || sheetResult.spreadsheet?.tab !== 'Leads') {
      throw new Error(sheetResult.message || `Google Sheets check returned HTTP ${sheetResponse.status}`);
    }
    status.textContent = `Google Sheets connection works. Verified the Leads header (${sheetResult.spreadsheet.headersVerified} columns).`;
  } catch (error) {
    const blocked = await loopbackAccessDenied();
    status.textContent = blocked
      ? 'Chrome denied local CRM access. Allow Loopback network access for Outreach Lead Logger in Chrome site settings, then retry.'
      : `Could not reach the local CRM: ${error.message}. Check that it is running, then retry.`;
  } finally {
    connectionCheckInFlight = false;
    button.disabled = false;
    byId('save').disabled = false;
    byId('enrich').disabled = false;
  }
});
byId('enrich').addEventListener('click', async () => {
  if (saveInFlight || connectionCheckInFlight) return;
  const username = byId('username').value.trim().replace(/^@+/, '').toLowerCase();
  const callerInstagramAccountId = byId('caller-account-id').value.trim();
  if (!/^[a-z0-9._]{1,30}$/.test(username)) { status.textContent = 'Enter or fill the target username first.'; return; }
  if (!/^\d{5,30}$/.test(callerInstagramAccountId)) { status.textContent = 'Enter your professional Instagram account ID (5 to 30 digits).'; return; }
  const endpoint = byId('endpoint').value.trim() || 'http://127.0.0.1:8789/api/leads';
  if (!OutreachN8nEndpoint.isAllowedCrmEndpoint(endpoint) || !endpoint.endsWith('/api/leads')) { status.textContent = 'Official enrichment requires the local CRM endpoint.'; return; }
  const token = byId('token').value;
  if (!token) { status.textContent = 'Set the local API token in Local CRM connection.'; return; }
  const key = JSON.stringify([username, callerInstagramAccountId]);
  if (!pendingEnrichmentRequest || pendingEnrichmentRequest.key !== key) pendingEnrichmentRequest = { key, requestId: crypto.randomUUID() };
  saveInFlight = true;
  byId('save').disabled = true; byId('enrich').disabled = true; status.textContent = 'Checking official profile fields…';
  try {
    const response = await fetch(endpoint.replace(/\/api\/leads$/, '/api/enrich'), {
      method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Outreach-Token': token },
      body: JSON.stringify({ username, callerInstagramAccountId, requestId: pendingEnrichmentRequest.requestId }),
    });
    let result = {};
    try { result = await response.json(); } catch {}
    if (!response.ok) throw new Error(result?.message || `Local CRM returned HTTP ${response.status}`);
    if (result.status === 'updated') status.textContent = 'Official profile fields saved to the existing lead.';
    else if (result.status === 'lead_not_found') status.textContent = 'Save this lead first, then enrich its profile.';
    else if (result.status === 'identity_conflict') status.textContent = 'Identity conflict. Resolve duplicate Leads rows before enrichment.';
    else status.textContent = `Profile unavailable: ${result.reason || 'no supported fields returned'}.`;
    if (result.status !== 'unavailable') pendingEnrichmentRequest = null;
  } catch (error) {
    const blocked = await loopbackAccessDenied();
    status.textContent = blocked
      ? 'Chrome denied local CRM access. Allow Loopback network access for Outreach Lead Logger in Chrome site settings, then retry.'
      : `Enrichment failed: ${error.message}. Entries are unchanged; retry is safe.`;
  } finally {
    saveInFlight = false; byId('save').disabled = false; byId('enrich').disabled = false;
  }
});
// Do not scrape DOM or read cookies. Profile fields and counts are entered and confirmed by the user.
byId('save').addEventListener('click', async () => {
  // The disabled button prevents normal repeat clicks; this guard also covers
  // synthetic/keyboard events dispatched while the first request is pending.
  if (saveInFlight || connectionCheckInFlight) return;
  const username = byId('username').value.trim().replace(/^@/, '').toLowerCase();
  if (!/^[a-z0-9._]{1,30}$/.test(username)) { status.textContent = 'Enter a valid Instagram username.'; return; }
  const previousUsername = byId('previous-username').value.trim().replace(/^@+/, '').toLowerCase();
  const usernameChangeConfirmed = byId('username-change-confirmed').checked;
  if (previousUsername && !/^[a-z0-9._]{1,30}$/.test(previousUsername)) { status.textContent = 'Enter a valid previous Instagram username.'; return; }
  if (previousUsername && previousUsername === username) { status.textContent = 'Previous username must differ from the current username.'; return; }
  if (previousUsername && !usernameChangeConfirmed) { status.textContent = 'Confirm that the previous and current usernames belong to the same profile.'; return; }
  if (!previousUsername && usernameChangeConfirmed) { status.textContent = 'Enter the previous username before confirming a username change.'; return; }
  const textValidation = OutreachLeadText.validateLeadText(byId('name').value, byId('notes').value, byId('cohort').value, byId('initial-draft').value);
  if (!textValidation.valid) { status.textContent = textValidation.message; return; }
  const { displayName, notes, cohort, initialDraft } = textValidation;
  const endpoint = byId('endpoint').value.trim() || 'http://127.0.0.1:8789/api/leads';
  if (!OutreachN8nEndpoint.isAllowedCrmEndpoint(endpoint)) { status.textContent = 'Use the local CRM at http://127.0.0.1:8789/api/leads or a local n8n webhook.'; return; }
  const count = id => {
    const v = byId(id).value.trim();
    if (v === '') return null;
    if (!/^\d+$/.test(v)) return NaN;
    const parsed = Number(v);
    // Keep metric values within the 15 decimal digits reliably retained by Sheets.
    return Number.isSafeInteger(parsed) && parsed <= 999999999999999 ? parsed : NaN;
  };
  const followers = count('followers'), following = count('following');
  if ([followers, following].some(Number.isNaN)) { status.textContent = 'Counts must be whole numbers from 0 to 999,999,999,999,999 or blank.'; return; }
  const bioText = byId('bio').value;
  if (bioText.length > 2000) { status.textContent = 'Biography must be 2,000 characters or fewer.'; return; }
  const bioEmptyConfirmed = byId('bio-empty-confirmed').checked;
  if (bioEmptyConfirmed && bioText.trim() !== '') { status.textContent = 'Clear the biography text before confirming that the profile has no biography.'; return; }
  const bio = bioText.trim() !== '' ? bioText : bioEmptyConfirmed ? '' : null;
  const postCount = count('post-count');
  if (Number.isNaN(postCount)) { status.textContent = 'Post count must be a whole number from 0 to 999,999,999,999,999 or blank.'; return; }
  const accountIdText = byId('instagram-account-id').value.trim();
  if (accountIdText !== '' && !/^\d{1,50}$/.test(accountIdText)) { status.textContent = 'Instagram account ID must contain 1 to 50 digits or be blank.'; return; }
  const instagramAccountId = accountIdText === '' ? null : accountIdText;
  const accountTypeValue = byId('account-type').value;
  if (!['', 'business', 'creator', 'personal'].includes(accountTypeValue)) { status.textContent = 'Choose Business, Creator, Personal, or Unknown for account type.'; return; }
  const accountType = accountTypeValue || null;
  const verifiedValue = byId('is-verified').value;
  if (!['', 'true', 'false'].includes(verifiedValue)) { status.textContent = 'Choose Yes, No, or Unknown for verified status.'; return; }
  const isVerified = verifiedValue === '' ? null : verifiedValue === 'true';
  const metricKey = JSON.stringify([followers, following]);
  if (!pendingMetricObservation || pendingMetricObservation.key !== metricKey) {
    pendingMetricObservation = {
      key: metricKey,
      capturedAt: followers === null && following === null ? null : new Date().toISOString(),
    };
  }
  const profileKey = JSON.stringify([displayName, bio, postCount, instagramAccountId, accountType, isVerified, previousUsername, usernameChangeConfirmed]);
  const hasProfileData = displayName !== '' || bio !== null || postCount !== null || instagramAccountId !== null || accountType !== null || isVerified !== null || previousUsername !== '';
  if (!pendingProfileObservation || pendingProfileObservation.key !== profileKey) {
    pendingProfileObservation = {
      key: profileKey,
      profileCapturedAt: hasProfileData ? new Date().toISOString() : null,
    };
  }
  saveInFlight = true;
  byId('save').disabled = true; status.textContent = 'Saving…';
  try {
    const token = byId('token').value;
    if (!token) throw new Error('Set the local API token in Local CRM connection.');
    const response = await fetch(endpoint, {method:'POST', headers:{'Content-Type':'application/json','X-Outreach-Token':token}, body:JSON.stringify({username, previousUsername: previousUsername || null, usernameChangeConfirmed, displayName, notes, cohort, initialDraft, followers, following, metricsSource: followers === null && following === null ? null : 'manual_user_verified', capturedAt: pendingMetricObservation.capturedAt, bio, postCount, instagramAccountId, accountType, isVerified, profileCapturedAt: pendingProfileObservation.profileCapturedAt})});
    let result = {};
    try { result = await response.json(); } catch {}
    if (!response.ok || result?.ok === false) throw new Error(result?.message || `Local CRM returned HTTP ${response.status}`);
    status.textContent = result.action === 'updated' ? 'Lead updated.' : 'New lead saved.';
    for (const id of ['username','previous-username','name','notes','cohort','initial-draft','followers','following','bio','post-count','instagram-account-id']) byId(id).value = '';
    byId('bio-empty-confirmed').checked = false;
    byId('username-change-confirmed').checked = false;
    byId('account-type').value = '';
    byId('is-verified').value = '';
    pendingMetricObservation = null;
    pendingProfileObservation = null;
  } catch (e) {
    const blocked = await loopbackAccessDenied();
    status.textContent = blocked
      ? 'Chrome denied local CRM access. Allow Loopback network access for Outreach Lead Logger in Chrome site settings, then retry.'
      : `Could not save: ${e.message}. Your entries are still here; check the local CRM connection and retry.`;
  } finally {
    saveInFlight = false;
    byId('save').disabled = false;
  }
});

