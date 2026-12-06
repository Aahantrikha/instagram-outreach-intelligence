const byId = id => document.getElementById(id);
const status = byId('status');
let saveInFlight = false;
// Keep one metric observation timestamp across explicit retries after an
// ambiguous network failure. A changed pair of counts starts a new observation.
let pendingMetricObservation = null;
let pendingProfileObservation = null;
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
chrome.storage.session.get(['token'], ({token}) => { if(token) byId('token').value = token; });
byId('endpoint').addEventListener('change', () => chrome.storage.local.set({endpoint: byId('endpoint').value.trim()}));
byId('token').addEventListener('change', () => chrome.storage.session.set({token: byId('token').value}));
// Do not scrape DOM or read cookies. Profile fields and counts are entered and confirmed by the user.
byId('save').addEventListener('click', async () => {
  // The disabled button prevents normal repeat clicks; this guard also covers
  // synthetic/keyboard events dispatched while the first request is pending.
  if (saveInFlight) return;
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
  const endpoint = byId('endpoint').value.trim() || 'http://localhost:5678/webhook/outreach/leads-v2';
  if (!OutreachN8nEndpoint.isAllowedN8nEndpoint(endpoint)) { status.textContent = 'Use the local n8n URL http://localhost:5678/...'; return; }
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
    if (!token) throw new Error('Set the n8n webhook token in Local n8n setup.');
    const response = await fetch(endpoint, {method:'POST', headers:{'Content-Type':'application/json','X-Outreach-Token':token}, body:JSON.stringify({username, previousUsername: previousUsername || null, usernameChangeConfirmed, displayName, notes, cohort, initialDraft, followers, following, metricsSource: followers === null && following === null ? null : 'manual_user_verified', capturedAt: pendingMetricObservation.capturedAt, bio, postCount, instagramAccountId, accountType, isVerified, profileCapturedAt: pendingProfileObservation.profileCapturedAt})});
    let result = {};
    try { result = await response.json(); } catch {}
    if (!response.ok || result?.ok === false) throw new Error(result?.message || `n8n returned HTTP ${response.status}`);
    status.textContent = result.action === 'updated' ? 'Lead updated.' : 'New lead saved.';
    for (const id of ['username','previous-username','name','notes','cohort','initial-draft','followers','following','bio','post-count','instagram-account-id']) byId(id).value = '';
    byId('bio-empty-confirmed').checked = false;
    byId('username-change-confirmed').checked = false;
    byId('account-type').value = '';
    byId('is-verified').value = '';
    pendingMetricObservation = null;
    pendingProfileObservation = null;
  } catch (e) {
    status.textContent = `Could not save: ${e.message}. Your entries are still here; check the local n8n connection and retry.`;
  } finally {
    saveInFlight = false;
    byId('save').disabled = false;
  }
});

