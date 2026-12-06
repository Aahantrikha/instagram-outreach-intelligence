const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const root = path.join(__dirname, '..');
const { validateLeadText } = require('../extension/lead-text.js');

function createPopup(activeTabUrl = 'https://www.instagram.com/fixture.lead/') {
  const ids = ['status','use-current','username','previous-username','username-change-confirmed','name','notes','cohort','initial-draft','followers','following','bio','bio-empty-confirmed','post-count','instagram-account-id','account-type','is-verified','save','endpoint','token'];
  const elements = Object.fromEntries(ids.map(id => [id, {
    value: id === 'username' ? 'fixture.lead' : id === 'token' ? 'fixture-token' : '',
    checked: false,
    disabled: false,
    listeners: {},
    addEventListener(event, callback) { this.listeners[event] = callback; }
  }]));
  const calls = [];
  const context = {
    document: { getElementById: id => elements[id] },
    chrome: {
      tabs: { query: async () => [{ url: activeTabUrl }] },
      storage: {
        local: { get: (_keys, callback) => callback({}), set: async () => {} },
        session: { get: (_keys, callback) => callback({ token: 'fixture-token' }), set: async () => {} }
      }
    },
    fetch: async (endpoint, options) => {
      calls.push({ endpoint, options });
      return { ok: true, json: async () => ({ action: 'created' }) };
    },
    URL,
    Date,
  };
  vm.createContext(context);
  for (const file of ['profile-url.js','n8n-endpoint.js','lead-text.js','popup.js']) {
    vm.runInContext(fs.readFileSync(path.join(root, 'extension', file), 'utf8'), context, { filename: file });
  }
  return { elements, calls, context };
}

test('popup text validation matches workflow limits at and over the boundaries', async () => {
  assert.equal(validateLeadText('D'.repeat(120), 'N'.repeat(2000)).valid, true);
  assert.equal(validateLeadText('D'.repeat(121), '').message, 'Display name must be 120 characters or fewer.');
  assert.equal(validateLeadText('', 'N'.repeat(2001)).message, 'Notes must be 2000 characters or fewer.');
  assert.equal(validateLeadText('', '', 'C'.repeat(80), 'D'.repeat(4000)).valid, true);
  assert.equal(validateLeadText('', '', 'C'.repeat(81), '').message, 'Cohort must be 80 characters or fewer.');
  assert.equal(validateLeadText('', '', '', 'D'.repeat(4001)).message, 'Initial draft must be 4000 characters or fewer.');

  const { elements, calls } = createPopup();
  elements.name.value = 'D'.repeat(120);
  elements.notes.value = 'N'.repeat(2000);
  elements.cohort.value = '  Q4 campaign  ';
  elements['initial-draft'].value = '  Hello, this is a saved draft.  ';
  await elements.save.listeners.click();
  assert.equal(calls.length, 1, elements.status.textContent);
  assert.equal(JSON.parse(calls[0].options.body).displayName.length, 120);
  assert.equal(JSON.parse(calls[0].options.body).notes.length, 2000);
  assert.equal(JSON.parse(calls[0].options.body).cohort, 'Q4 campaign');
  assert.equal(JSON.parse(calls[0].options.body).initialDraft, 'Hello, this is a saved draft.');
  assert.equal(JSON.parse(calls[0].options.body).sentText, undefined, 'a draft is not represented as sent text');

  elements.name.value = 'D'.repeat(121);
  elements.notes.value = '';
  elements.username.value = 'fixture.lead';
  await elements.save.listeners.click();
  assert.equal(calls.length, 1, 'overlong display name must be rejected before fetch');
  assert.equal(elements.status.textContent, 'Display name must be 120 characters or fewer.');

  elements.name.value = '';
  elements.notes.value = 'N'.repeat(2001);
  elements.username.value = 'fixture.lead';
  await elements.save.listeners.click();
  assert.equal(calls.length, 1, 'overlong notes must be rejected before fetch');
  assert.equal(elements.status.textContent, 'Notes must be 2000 characters or fewer.');

  elements.notes.value = '';
  elements.cohort.value = 'C'.repeat(81);
  await elements.save.listeners.click();
  assert.equal(calls.length, 1, 'overlong cohort must be rejected before fetch');
  assert.equal(elements.status.textContent, 'Cohort must be 80 characters or fewer.');

  elements.cohort.value = '';
  elements['initial-draft'].value = 'D'.repeat(4001);
  await elements.save.listeners.click();
  assert.equal(calls.length, 1, 'overlong initial draft must be rejected before fetch');
  assert.equal(elements.status.textContent, 'Initial draft must be 4000 characters or fewer.');

  const html = fs.readFileSync(path.join(root, 'extension', 'popup.html'), 'utf8');
  assert.match(html, /id="name"[^>]*maxlength="120"/);
  assert.match(html, /id="notes"[^>]*maxlength="2000"/);
  assert.match(html, /id="cohort"[^>]*maxlength="80"/);
  assert.match(html, /id="initial-draft"[^>]*maxlength="4000"/);
  assert.match(html, /id="bio"[^>]*maxlength="2000"/);
  assert.match(html, /id="instagram-account-id"[^>]*maxlength="50"/);
  assert.match(html, /does not read profile-page text, cookies, or private endpoints/);
  assert.match(html, /saved as a draft only; never sent/);
});

test('Use current Instagram profile fills the normalized username and asks for review', async () => {
  const { elements, calls } = createPopup('https://www.instagram.com/Ada.Lovelace/?utm_source=fixture');
  elements.username.value = 'previous.entry';
  await elements['use-current'].listeners.click();
  assert.equal(elements.username.value, 'ada.lovelace');
  assert.equal(elements.status.textContent, 'Username filled from the current profile URL. Review and edit before saving.');
  assert.equal(calls.length, 0, 'filling the form must not submit a lead');
});

test('Use current profile rejects non-Instagram URLs without overwriting the username', async () => {
  const { elements, calls } = createPopup('https://example.com/Ada.Lovelace');
  elements.username.value = 'keep.this';
  await elements['use-current'].listeners.click();
  assert.equal(elements.username.value, 'keep.this');
  assert.equal(elements.status.textContent, 'Open an Instagram profile first.');
  assert.equal(calls.length, 0, 'invalid profile URLs must not submit a lead');
});

test('popup preserves the 15-digit Sheets metric limit and rejects larger counts before fetch', async () => {
  const { elements, calls } = createPopup();
  const maxMetricCount = 999999999999999;
  elements.followers.value = String(maxMetricCount);
  await elements.save.listeners.click();
  assert.equal(calls.length, 1);
  assert.equal(JSON.parse(calls[0].options.body).followers, maxMetricCount);

  elements.username.value = 'fixture.lead';
  elements.followers.value = String(maxMetricCount + 1);
  await elements.save.listeners.click();
  assert.equal(calls.length, 1, 'over-limit count must be rejected before fetch');
  assert.equal(elements.status.textContent, 'Counts must be whole numbers from 0 to 999,999,999,999,999 or blank.');
});

test('popup sends unknown counts as null and preserves zero as a known count', async () => {
  const { elements, calls } = createPopup();
  await elements.save.listeners.click();
  const unknown = JSON.parse(calls[0].options.body);
  assert.equal(unknown.followers, null);
  assert.equal(unknown.following, null);
  assert.equal(unknown.metricsSource, null);

  elements.username.value = 'fixture.lead';
  elements.following.value = '0';
  await elements.save.listeners.click();
  const knownZero = JSON.parse(calls[1].options.body);
  assert.equal(knownZero.followers, null);
  assert.equal(knownZero.following, 0);
  assert.equal(knownZero.metricsSource, 'manual_user_verified');
});

test('username changes require explicit same-profile confirmation and preserve retry timestamp', async () => {
  const { elements, calls, context } = createPopup();
  elements['previous-username'].value = 'old.handle';
  await elements.save.listeners.click();
  assert.equal(calls.length, 0, 'a prior username without confirmation must not be submitted');
  assert.match(elements.status.textContent, /Confirm that the previous and current usernames/);

  elements['username-change-confirmed'].checked = true;
  let now = Date.parse('2026-12-06T10:00:00.000Z');
  let attempt = 0;
  elements.username.value = 'new.handle';
  context.Date = class extends Date { constructor(...args) { super(...(args.length ? args : [now])); } };
  context.fetch = async (endpoint, options) => {
    calls.push({ endpoint, options });
    attempt += 1;
    now += 60_000;
    return attempt === 1 ? { ok: false, status: 503 } : { ok: true, json: async () => ({ action: 'updated' }) };
  };
  await elements.save.listeners.click();
  assert.equal(calls.length, 1);
  const first = JSON.parse(calls[0].options.body);
  assert.equal(first.previousUsername, 'old.handle');
  assert.equal(first.usernameChangeConfirmed, true);
  assert.equal(typeof first.profileCapturedAt, 'string');
  assert.match(elements.status.textContent, /retry/i);
  await elements.save.listeners.click();
  const retry = JSON.parse(calls[1].options.body);
  assert.equal(retry.previousUsername, first.previousUsername);
  assert.equal(retry.usernameChangeConfirmed, first.usernameChangeConfirmed);
  assert.equal(retry.profileCapturedAt, first.profileCapturedAt);
  assert.equal(elements.status.textContent, 'Lead updated.');
});

test('save blocks duplicate in-flight submits and keeps entered data available for retry', async () => {
  const { elements, calls, context } = createPopup();
  let finishFirstRequest;
  context.fetch = async (endpoint, options) => {
    calls.push({ endpoint, options });
    return new Promise(resolve => { finishFirstRequest = resolve; });
  };
  const first = elements.save.listeners.click();
  const duplicate = elements.save.listeners.click();
  assert.equal(calls.length, 1, 'a second submit event is ignored while the first request is pending');
  assert.equal(elements.save.disabled, true);
  assert.equal(elements.status.textContent, 'Saving…');
  finishFirstRequest({ ok: true, json: async () => ({ action: 'created' }) });
  await Promise.all([first, duplicate]);
  assert.equal(elements.status.textContent, 'New lead saved.');
  assert.equal(elements.username.value, '', 'success clears the submitted form');

  elements.username.value = 'fixture.lead';
  elements.notes.value = 'retry notes';
  let attempt = 0;
  context.fetch = async (endpoint, options) => {
    calls.push({ endpoint, options });
    attempt += 1;
    return attempt === 1
      ? { ok: false, status: 503 }
      : { ok: true, json: async () => ({ action: 'updated' }) };
  };
  await elements.save.listeners.click();
  assert.match(elements.status.textContent, /HTTP 503.*entries are still here.*retry/i);
  assert.equal(elements.username.value, 'fixture.lead');
  assert.equal(elements.notes.value, 'retry notes');
  assert.equal(elements.save.disabled, false, 'failed request leaves the form ready for an explicit retry');
  const failedBody = JSON.parse(calls[1].options.body);
  await elements.save.listeners.click();
  const retriedBody = JSON.parse(calls[2].options.body);
  assert.equal(retriedBody.username, failedBody.username);
  assert.equal(retriedBody.notes, failedBody.notes);
  assert.equal(elements.status.textContent, 'Lead updated.');
  assert.equal(elements.username.value, '', 'successful retry clears the form');
});

test('ambiguous metric retries retain observation time while a changed count starts a new observation', async () => {
  const { elements, calls, context } = createPopup();
  let now = Date.parse('2026-12-06T10:00:00.000Z');
  context.Date = class extends Date {
    constructor(...args) { super(...(args.length ? args : [now])); }
  };
  let attempt = 0;
  context.fetch = async (endpoint, options) => {
    calls.push({ endpoint, options });
    attempt += 1;
    if (attempt === 1) {
      now += 60_000;
      return { ok: false, status: 503 };
    }
    return { ok: true, json: async () => ({ action: 'updated' }) };
  };
  elements.followers.value = '120';
  const firstObservedAt = JSON.parse((await elements.save.listeners.click(), calls[0].options.body)).capturedAt;
  const retry = JSON.parse((await elements.save.listeners.click(), calls[1].options.body));
  assert.equal(retry.followers, 120);
  assert.equal(retry.capturedAt, firstObservedAt, 'retry deduplicates metric-history observation after an ambiguous write');

  elements.username.value = 'fixture.lead';
  elements.followers.value = '121';
  now += 60_000;
  await elements.save.listeners.click();
  assert.equal(JSON.parse(calls[2].options.body).capturedAt, '2026-12-06T10:02:00.000Z', 'changed metric input receives a fresh observation time');
});

test('manual profile fields use null for unknown values, preserve account IDs as text, and validate input', async () => {
  const { elements, calls } = createPopup();
  await elements.save.listeners.click();
  const unknown = JSON.parse(calls[0].options.body);
  for (const field of ['bio','postCount','instagramAccountId','accountType','isVerified','profileCapturedAt']) assert.equal(unknown[field], null, `${field} stays unknown when blank`);

  elements.username.value = 'fixture.lead';
  elements.bio.value = '  Public bio\nsecond line  ';
  elements['post-count'].value = '47';
  elements['instagram-account-id'].value = '17841400000000001';
  elements['account-type'].value = 'creator';
  elements['is-verified'].value = 'true';
  await elements.save.listeners.click();
  const known = JSON.parse(calls[1].options.body);
  assert.equal(known.bio, '  Public bio\nsecond line  ', 'manually copied biography text is preserved verbatim');
  assert.equal(known.postCount, 47);
  assert.equal(known.instagramAccountId, '17841400000000001', 'ID remains a string beyond exact JavaScript integer precision');
  assert.equal(known.accountType, 'creator');
  assert.equal(known.isVerified, true);
  assert.equal(new Date(known.profileCapturedAt).toISOString(), known.profileCapturedAt);

  elements.username.value = 'fixture.lead';
  elements['instagram-account-id'].value = '1784x';
  await elements.save.listeners.click();
  assert.equal(calls.length, 2, 'malformed account ID is rejected before fetch');
  assert.match(elements.status.textContent, /account ID must contain 1 to 50 digits/);
  elements['instagram-account-id'].value = '';
  elements['post-count'].value = '1000000000000000';
  await elements.save.listeners.click();
  assert.equal(calls.length, 2, 'post counts above the Sheets-safe bound are rejected');
  assert.match(elements.status.textContent, /Post count must be a whole number/);
  elements['post-count'].value = '';
  elements.bio.value = 'B'.repeat(2001);
  await elements.save.listeners.click();
  assert.equal(calls.length, 2, 'overlong biographies are rejected before fetch');
  assert.equal(elements.status.textContent, 'Biography must be 2,000 characters or fewer.');
});

test('confirmed empty bio is distinct from unknown and a conflict is rejected', async () => {
  const { elements, calls } = createPopup();
  elements['bio-empty-confirmed'].checked = true;
  await elements.save.listeners.click();
  const payload = JSON.parse(calls[0].options.body);
  assert.equal(payload.bio, '');
  assert.equal(typeof payload.profileCapturedAt, 'string');

  elements.username.value = 'fixture.lead';
  elements.bio.value = 'Some bio';
  elements['bio-empty-confirmed'].checked = true;
  await elements.save.listeners.click();
  assert.equal(calls.length, 1, 'contradictory blank-bio confirmation is rejected before fetch');
  assert.match(elements.status.textContent, /Clear the biography text/);
});

test('account type and verification choices preserve exact yes, no, and unknown meanings', async () => {
  const { elements, calls } = createPopup();
  const cases = [
    ['business', 'true', 'business', true],
    ['creator', 'false', 'creator', false],
    ['personal', '', 'personal', null],
    ['', '', null, null],
  ];
  for (const [accountTypeInput, verifiedInput, expectedType, expectedVerified] of cases) {
    elements.username.value = 'fixture.lead';
    elements['account-type'].value = accountTypeInput;
    elements['is-verified'].value = verifiedInput;
    await elements.save.listeners.click();
    const body = JSON.parse(calls.at(-1).options.body);
    assert.equal(body.accountType, expectedType);
    assert.equal(body.isVerified, expectedVerified);
  }
});

test('profile observation timestamp is stable on retry, refreshes on edit, and includes display name', async () => {
  const { elements, calls, context } = createPopup();
  let now = Date.parse('2026-12-06T10:00:00.000Z');
  context.Date = class extends Date {
    constructor(...args) { super(...(args.length ? args : [now])); }
  };
  let attempt = 0;
  context.fetch = async (endpoint, options) => {
    calls.push({ endpoint, options });
    attempt += 1;
    now += 60_000;
    return { ok: false, status: 503 };
  };
  elements.name.value = 'Manual Display Name';
  elements.bio.value = 'First bio';
  await elements.save.listeners.click();
  const first = JSON.parse(calls[0].options.body);
  await elements.save.listeners.click();
  const retry = JSON.parse(calls[1].options.body);
  assert.equal(retry.profileCapturedAt, first.profileCapturedAt, 'identical profile snapshot retries reuse observation time');
  elements.bio.value = 'Edited bio';
  await elements.save.listeners.click();
  const edited = JSON.parse(calls[2].options.body);
  assert.equal(edited.bio, 'Edited bio');
  assert.equal(edited.profileCapturedAt, '2026-12-06T10:02:00.000Z', 'edited snapshot gets a fresh ISO timestamp');
  assert.equal(first.displayName, 'Manual Display Name', 'display name is part of profile snapshot');
});
