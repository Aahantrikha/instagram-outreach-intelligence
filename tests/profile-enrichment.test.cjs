const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const test = require('node:test');

const root = path.join(__dirname, '..');
const workflowPath = path.join(root, 'workflows', 'profile-enrichment.json');
const workflow = JSON.parse(fs.readFileSync(workflowPath, 'utf8'));
const byName = name => workflow.nodes.find(node => node.name === name);
const run = (source, context = {}) => vm.runInNewContext(`(function(){${source}\n})()`, context);
const request = { username: 'example.creator', caller_instagram_account_id: '17841400000000000', request_id: '9a51f2bb-85d9-4d51-9841-df9e24cba2ca' };
const getNode = (name, json) => ({ first: () => ({ json }), all: () => (Array.isArray(json) ? json : [json]).map(item => ({ json: item })) });

test('workflow is inactive, authenticated, version-pinned, and connected without embedded credentials', () => {
  assert.equal(workflow.active, false);
  assert.equal(byName('Profile Enrichment Webhook').parameters.authentication, 'headerAuth');
  assert.equal(byName('Profile Enrichment Webhook').parameters.responseMode, 'responseNode');
  assert.equal(byName('Profile Enrichment Webhook').parameters.path, 'outreach/profile-enrichment');
  const api = byName('Fetch Business Discovery');
  assert.equal(api.typeVersion, 4.2);
  assert.match(api.parameters.url, /graph\.facebook\.com\/v27\.0\//);
  assert.equal(api.parameters.genericAuthType, 'httpBearerAuth');
  assert.equal(api.credentials.httpBearerAuth.name, 'Meta Facebook User Access Token');
  assert.doesNotMatch(JSON.stringify(api), /EA[A-Za-z0-9]{8,}|access_token\s*[:=]/i);
  assert.match(api.parameters.queryParameters.parameters[0].value, /username,id,biography,followers_count,media_count/);
  assert.doesNotMatch(api.parameters.queryParameters.parameters[0].value, /follows_count|\bname\b/);
  assert.deepEqual(byName('Find Existing Lead').parameters.filtersUI.values[0].lookupColumn, 'username');
  assert.equal(byName('Find Existing Lead').parameters.options.returnFirstMatch, false, 'all canonical username matches must be visible for collision checks');
  assert.deepEqual(byName('Upsert Enriched Lead').parameters.columns.matchingColumns, ['lead_id']);
  assert.ok(byName('Upsert Enriched Lead').parameters.columns.schema.find(column => column.id === 'lead_id').canBeUsedToMatch);
  assert.equal(byName('Upsert Enriched Lead').parameters.columns.schema.find(column => column.id === 'username').canBeUsedToMatch, false);
  assert.ok(byName('Upsert Enriched Lead').parameters.columns.value.instagram_account_id);
  assert.ok(byName('Upsert Enriched Lead').parameters.columns.value.post_count);
  for (const column of ['follower_source','follower_observed_at','following_source','following_observed_at','post_source','post_observed_at','bio_source','bio_observed_at','display_name_source','display_name_observed_at','instagram_account_id_source','instagram_account_id_observed_at','account_type','account_type_source','account_type_observed_at','is_verified','verified_source','verified_observed_at','follower_following_ratio','ratio_source','ratio_observed_at']) assert.ok(byName('Upsert Enriched Lead').parameters.columns.value[column], `missing ${column}`);
  assert.equal(workflow.connections['Metrics Available?'].main[1][0].node, 'Respond Success');
  assert.equal(workflow.connections['Metrics Available?'].main[0][0].node, 'Build Metric Observations');
  assert.deepEqual(byName('Upsert Metric History').parameters.columns.matchingColumns, ['metric_observation_id']);
  const leadHeaders = fs.readFileSync(path.join(root, 'docs/Leads.csv'), 'utf8').trim().split(',');
  assert.ok(leadHeaders.includes('instagram_account_id'));
  assert.ok(leadHeaders.includes('post_count'));
  for (const column of ['follower_source','follower_observed_at','following_source','following_observed_at','post_source','post_observed_at','bio_source','bio_observed_at','display_name_source','display_name_observed_at','instagram_account_id_source','instagram_account_id_observed_at','account_type','account_type_source','account_type_observed_at','is_verified','verified_source','verified_observed_at','follower_following_ratio','ratio_source','ratio_observed_at']) assert.ok(leadHeaders.includes(column));

  for (const [from, outputs] of Object.entries(workflow.connections)) {
    assert.ok(byName(from), `missing source node ${from}`);
    for (const output of outputs.main) {
      for (const link of output) assert.ok(byName(link.node), `missing target node ${link.node}`);
    }
  }
  assert.deepEqual(workflow.connections['Lead Exists?'].main[1].map(link => link.node), ['Respond Lead Not Found']);
  assert.deepEqual(workflow.connections['Find Existing Lead'].main[0].map(link => link.node), ['Resolve Existing Lead']);
  assert.deepEqual(workflow.connections['Resolve Existing Lead'].main[0].map(link => link.node), ['Lead Identity Conflict?']);
  assert.deepEqual(workflow.connections['Lead Identity Conflict?'].main[0].map(link => link.node), ['Respond Identity Conflict']);
  assert.deepEqual(workflow.connections['Lead Identity Conflict?'].main[1].map(link => link.node), ['Lead Exists?']);
  assert.deepEqual(workflow.connections['Merge Existing Lead'].main[0].map(link => link.node), ['Merged Identity Conflict?']);
  assert.deepEqual(workflow.connections['Merged Identity Conflict?'].main[0].map(link => link.node), ['Respond Identity Conflict']);
  assert.deepEqual(workflow.connections['Merged Identity Conflict?'].main[1].map(link => link.node), ['Upsert Enriched Lead']);
  assert.equal(workflow.connections['Upsert Enriched Lead'].main[0][0].node, 'Metrics Available?');
  assert.equal(byName('Respond Identity Conflict').parameters.options.responseCode, 409);
  assert.equal(byName('Resolve Existing Lead').parameters.jsCode, fs.readFileSync(path.join(root, 'workflows/profile-enrichment-resolve-lead.js'), 'utf8').trim());
  assert.equal(byName('Merge Existing Lead').parameters.jsCode, fs.readFileSync(path.join(root, 'workflows/profile-enrichment-merge.js'), 'utf8').trim());
  assert.deepEqual(workflow.connections['Supported Data Available?'].main[1].map(link => link.node), ['Respond Unavailable']);
  assert.deepEqual(workflow.connections['Supported Data Available?'].main[0].map(link => link.node), ['Merge Existing Lead']);
  assert.equal(workflow.connections['Respond Unavailable'], undefined);
});

test('request validation canonicalizes username and requires professional account ID plus retry-stable request ID', () => {
  const source = byName('Validate Request').parameters.jsCode;
  assert.equal(source, fs.readFileSync(path.join(root, 'workflows/profile-enrichment-validate.js'), 'utf8').trim());
  const normalized = run(source, { $json: { body: { ...request, username: '@Example.Creator' } } });
  assert.equal(normalized.json.username, 'example.creator');
  assert.equal(normalized.json.caller_instagram_account_id, request.caller_instagram_account_id);
  assert.equal(normalized.json.request_id, request.request_id);
  assert.throws(() => run(source, { $json: { body: { ...request, username: 'https://instagram.com/example.creator' } } }), /Invalid Instagram username/);
  assert.throws(() => run(source, { $json: { body: { ...request, caller_instagram_account_id: 'not-an-id' } } }), /professional Instagram user ID/);
  assert.throws(() => run(source, { $json: { body: { ...request, request_id: 'short' } } }), /stable 16-100 character idempotency key/);
});

test('full lead lookup fails closed on duplicate canonical usernames and missing stable IDs', () => {
  const source = byName('Resolve Existing Lead').parameters.jsCode;
  assert.equal(source, fs.readFileSync(path.join(root, 'workflows/profile-enrichment-resolve-lead.js'), 'utf8').trim());
  const resolve = rows => run(source, {
    $: name => getNode(name, request),
    $input: { all: () => rows.map(json => ({ json })) },
  })[0].json;

  const one = resolve([{ username: 'example.creator', lead_id: 'stable-lead' }]);
  assert.equal(one.status, 'found');
  assert.equal(one.lead_id, 'stable-lead');

  const duplicates = resolve([
    { username: 'example.creator', lead_id: 'stable-lead' },
    { username: '@Example.Creator', lead_id: 'other-lead' },
  ]);
  assert.equal(duplicates.status, 'identity_conflict');
  assert.equal(duplicates.reason, 'multiple_leads_for_username');
  assert.equal(duplicates.match_count, 2);
  assert.equal(duplicates.request_id, request.request_id);

  const missingId = resolve([{ username: 'example.creator', lead_id: '' }]);
  assert.equal(missingId.status, 'identity_conflict');
  assert.equal(missingId.reason, 'lead_missing_stable_id');

  const none = resolve([{ username: 'another.creator', lead_id: 'other-lead' }]);
  assert.equal(none.status, 'not_found');
});

test('normalizer accepts only returned documented metrics and safely handles unavailable targets', () => {
  const source = byName('Normalize Business Discovery').parameters.jsCode;
  assert.equal(source, fs.readFileSync(path.join(root, 'workflows/profile-enrichment-normalize.js'), 'utf8').trim());
  const success = run(source, {
    $json: { business_discovery: { username: request.username, id: '17841401441775531', biography: 'Official profile bio', followers_count: 1234, media_count: 56, follows_count: 99, name: 'Do not infer this field' } },
    $: name => getNode(name, request),
  });
  assert.equal(success.json.status, 'ok');
  assert.equal(success.json.username, request.username);
  assert.equal(success.json.instagram_account_id, '17841401441775531');
  assert.equal(success.json.bio, 'Official profile bio');
  assert.equal(success.json.follower_count, 1234);
  assert.equal(success.json.post_count, 56);
  assert.equal(success.json.request_id, request.request_id);
  assert.ok(Number.isFinite(Date.parse(success.json.observed_at)));
  assert.equal(Object.hasOwn(success.json, 'following_count'), false);
  assert.equal(Object.hasOwn(success.json, 'display_name'), false);

  const bioOnly = run(source, {
    $json: { business_discovery: { username: request.username, biography: 'Biography only' } },
    $: name => getNode(name, request),
  });
  assert.equal(bioOnly.json.status, 'ok');
  assert.equal(bioOnly.json.bio, 'Biography only');
  assert.equal(bioOnly.json.instagram_account_id, null);
  assert.equal(bioOnly.json.follower_count, null);
  assert.equal(bioOnly.json.post_count, null);

  const omittedBio = run(source, {
    $json: { business_discovery: { username: request.username, followers_count: 12 } },
    $: name => getNode(name, request),
  });
  assert.equal(omittedBio.json.bio, null);

  const missing = run(source, { $json: {}, $: name => getNode(name, request) });
  assert.deepEqual(JSON.parse(JSON.stringify(missing.json)), { status: 'unavailable', reason: 'target_not_found_or_not_eligible', username: request.username, request_id: request.request_id });
  const mismatch = run(source, { $json: { business_discovery: { username: 'different', followers_count: 20 } }, $: name => getNode(name, request) });
  assert.equal(mismatch.json.status, 'unavailable');
  assert.equal(mismatch.json.reason, 'returned_username_mismatch');
  const noId = run(source, { $json: { business_discovery: { username: request.username, followers_count: 20 } }, $: name => getNode(name, request) });
  assert.equal(noId.json.status, 'ok');
  assert.equal(noId.json.instagram_account_id, null);
  const invalidId = run(source, { $json: { business_discovery: { username: request.username, id: 17841401441775531, followers_count: 20 } }, $: name => getNode(name, request) });
  assert.equal(invalidId.json.status, 'unavailable');
  assert.equal(invalidId.json.reason, 'invalid_target_account_id');
  const APIError = run(source, { $json: { error: { code: 190, message: 'SECRET TOKEN TEXT MUST NOT BE RETURNED' } }, $: name => getNode(name, request) });
  assert.equal(APIError.json.reason, 'meta_api_error_190');
  assert.doesNotMatch(JSON.stringify(APIError.json), /SECRET TOKEN TEXT/);

  const partial = run(source, { $json: { business_discovery: { username: request.username, followers_count: 1000000000000000, media_count: 8 } }, $: name => getNode(name, request) });
  assert.equal(partial.json.status, 'ok');
  assert.equal(partial.json.follower_count, null);
  assert.equal(partial.json.post_count, 8);
  const invalidOnly = run(source, { $json: { business_discovery: { username: request.username, followers_count: 1000000000000000, media_count: 8.5 } }, $: name => getNode(name, request) });
  assert.equal(invalidOnly.json.status, 'unavailable');
  assert.equal(invalidOnly.json.reason, 'no_supported_fields_returned');
  const idOnly = run(source, { $json: { business_discovery: { username: request.username, id: '17841401441775531', follows_count: 55, name: 'not requested' } }, $: name => getNode(name, request) });
  assert.equal(idOnly.json.status, 'ok');
  assert.equal(idOnly.json.instagram_account_id, '17841401441775531');
  assert.equal(idOnly.json.follower_count, null);
  assert.equal(idOnly.json.post_count, null);
});

test('merge preserves lifecycle/manual fields, never changes following count, and records only returned values', () => {
  const source = byName('Merge Existing Lead').parameters.jsCode;
  assert.equal(source, fs.readFileSync(path.join(root, 'workflows/profile-enrichment-merge.js'), 'utf8').trim());
  const found = {
    lead_id: 'stable-lead', instagram_account_id: '17841400000000009', username: request.username, profile_url: `https://www.instagram.com/${request.username}/`,
    display_name: 'Manual name', display_name_source: 'manual_user_verified', display_name_observed_at: 'display-time', bio: 'Manual bio', bio_source: 'manual_user_verified', bio_observed_at: 'bio-time', status: 'replied', cohort: 'q4', source: 'manual', notes: 'Keep this',
    account_type: 'creator', account_type_source: 'manual_user_verified', account_type_observed_at: 'account-type-time', is_verified: false, verified_source: 'manual_user_verified', verified_observed_at: 'verified-time',
    follower_count: 20, follower_source: 'manual_user_verified', follower_observed_at: '2026-12-06T09:00:00.000Z', following_count: 30, following_source: 'manual_user_verified', following_observed_at: '2026-12-06T09:30:00.000Z', post_count: 3, post_source: 'manual_user_verified', post_observed_at: 'post-time', metrics_source: 'manual_user_verified',
    metrics_observed_at: 'old-metric-time', created_at: 'first-seen', updated_at: 'old-update', last_contacted_at: 'sent',
    last_replied_at: 'reply', next_follow_up_at: 'later',
  };
  const profile = { status: 'ok', instagram_account_id: '17841401441775531', username: request.username, request_id: request.request_id, bio: 'New official bio', follower_count: 200, post_count: 4, observed_at: '2026-12-06T10:00:00.000Z' };
  const merged = run(source, { $: name => name === 'Normalize Business Discovery' ? getNode(name, profile) : getNode(name, [found]) });
  assert.equal(merged[0].json.lead_id, 'stable-lead');
  assert.equal(merged[0].json.instagram_account_id, '17841401441775531');
  assert.equal(merged[0].json.created_at, 'first-seen');
  assert.equal(merged[0].json.status, 'replied');
  assert.equal(merged[0].json.cohort, 'q4');
  assert.equal(merged[0].json.notes, 'Keep this');
  assert.equal(merged[0].json.display_name, 'Manual name');
  assert.equal(merged[0].json.display_name_source, 'manual_user_verified');
  assert.equal(merged[0].json.display_name_observed_at, 'display-time');
  assert.equal(merged[0].json.bio, 'New official bio');
  assert.equal(merged[0].json.bio_source, 'official_api');
  assert.equal(merged[0].json.bio_observed_at, profile.observed_at);
  assert.equal(merged[0].json.following_count, 30);
  assert.equal(merged[0].json.follower_count, 200);
  assert.equal(merged[0].json.post_count, 4);
  assert.equal(merged[0].json.follower_source, 'official_api');
  assert.equal(merged[0].json.follower_observed_at, profile.observed_at);
  assert.equal(merged[0].json.following_source, 'manual_user_verified');
  assert.equal(merged[0].json.following_observed_at, '2026-12-06T09:30:00.000Z');
  assert.equal(merged[0].json.post_source, 'official_api');
  assert.equal(merged[0].json.post_observed_at, profile.observed_at);
  assert.equal(merged[0].json.instagram_account_id_source, 'official_api');
  assert.equal(merged[0].json.instagram_account_id_observed_at, profile.observed_at);
  assert.equal(merged[0].json.account_type, 'creator');
  assert.equal(merged[0].json.account_type_source, 'manual_user_verified');
  assert.equal(merged[0].json.is_verified, false);
  assert.equal(merged[0].json.verified_source, 'manual_user_verified');
  assert.ok(Math.abs(merged[0].json.follower_following_ratio - (200 / 30)) < 1e-12);
  assert.equal(merged[0].json.ratio_source, 'derived_from_latest_known_counts');
  assert.equal(merged[0].json.ratio_observed_at, profile.observed_at);

  const impossibleCalendarTime = run(source, {
    $: name => name === 'Normalize Business Discovery'
      ? getNode(name, { ...profile, observed_at: '2026-02-30T10:00:00.000Z' })
      : getNode(name, [found]),
  });
  assert.equal(impossibleCalendarTime[0].json.follower_following_ratio, '');
  assert.equal(impossibleCalendarTime[0].json.ratio_source, 'unknown');
  assert.equal(impossibleCalendarTime[0].json.ratio_observed_at, '', 'impossible calendar dates cannot become ratio observation dates');
  const leapYearTime = run(source, {
    $: name => name === 'Normalize Business Discovery'
      ? getNode(name, { ...profile, observed_at: '2024-02-29T10:00:00.000Z' })
      : getNode(name, [{ ...found, following_observed_at: '2024-02-29T09:00:00.000Z' }]),
  });
  assert.ok(Math.abs(leapYearTime[0].json.follower_following_ratio - (200 / 30)) < 1e-12);
  assert.equal(leapYearTime[0].json.ratio_observed_at, '2024-02-29T10:00:00.000Z');

  const legacyUnknownTime = run(source, {
    $: name => name === 'Normalize Business Discovery' ? getNode(name, profile)
      : getNode(name, [{ ...found, following_observed_at: '' }]),
  });
  assert.equal(legacyUnknownTime[0].json.follower_following_ratio, '');
  assert.equal(legacyUnknownTime[0].json.ratio_source, 'unknown');
  assert.equal(legacyUnknownTime[0].json.ratio_observed_at, '');
  const legacyUnknownSource = run(source, {
    $: name => name === 'Normalize Business Discovery' ? getNode(name, { ...profile, follower_count: null })
      : getNode(name, [{ ...found, follower_source: 'unknown', follower_observed_at: '2026-12-06T09:00:00.000Z' }]),
  });
  assert.equal(legacyUnknownSource[0].json.follower_count, 20);
  assert.equal(legacyUnknownSource[0].json.follower_source, 'unknown');
  assert.equal(legacyUnknownSource[0].json.follower_following_ratio, '');
  assert.equal(legacyUnknownSource[0].json.ratio_source, 'unknown');
  assert.equal(legacyUnknownSource[0].json.ratio_observed_at, '');
  assert.equal(merged[0].json.metrics_source, 'manual_user_verified');

  const omittedBio = run(source, {
    $: name => name === 'Normalize Business Discovery' ? getNode(name, { ...profile, bio: null }) : getNode(name, [found]),
  });
  assert.equal(omittedBio[0].json.bio, 'Manual bio');
  assert.equal(omittedBio[0].json.bio_source, 'manual_user_verified');
  assert.equal(omittedBio[0].json.bio_observed_at, 'bio-time');

  const emptyBio = run(source, {
    $: name => name === 'Normalize Business Discovery' ? getNode(name, { ...profile, bio: '' }) : getNode(name, [found]),
  });
  assert.equal(emptyBio[0].json.bio, '');
  assert.equal(emptyBio[0].json.bio_source, 'official_api');
  assert.equal(emptyBio[0].json.bio_observed_at, profile.observed_at);

  const formulaBio = run(source, {
    $: name => name === 'Normalize Business Discovery' ? getNode(name, { ...profile, bio: '=IMPORTXML("https://example.invalid")' }) : getNode(name, [found]),
  });
  assert.equal(formulaBio[0].json.bio, "'=IMPORTXML(\"https://example.invalid\")");
  const whitespaceFormulaBio = run(source, {
    $: name => name === 'Normalize Business Discovery' ? getNode(name, { ...profile, bio: ' \t=IMPORTXML("https://example.invalid")' }) : getNode(name, [found]),
  });
  assert.equal(whitespaceFormulaBio[0].json.bio, "' \t=IMPORTXML(\"https://example.invalid\")");

  const postOnly = run(source, {
    $: name => name === 'Normalize Business Discovery'
      ? getNode(name, { ...profile, instagram_account_id: null, bio: null, follower_count: null, post_count: 9 })
      : getNode(name, [found]),
  });
  assert.equal(postOnly[0].json.follower_count, 20);
  assert.equal(postOnly[0].json.instagram_account_id, '17841400000000009');
  assert.equal(postOnly[0].json.following_count, 30);
  assert.equal(postOnly[0].json.post_count, 9);
  assert.equal(postOnly[0].json.follower_source, 'manual_user_verified');
  assert.equal(postOnly[0].json.follower_observed_at, '2026-12-06T09:00:00.000Z');
  assert.equal(postOnly[0].json.post_source, 'official_api');
  assert.equal(postOnly[0].json.bio, 'Manual bio');
  assert.equal(postOnly[0].json.bio_source, 'manual_user_verified');
  assert.equal(postOnly[0].json.following_source, 'manual_user_verified');
  assert.ok(Math.abs(postOnly[0].json.follower_following_ratio - (20 / 30)) < 1e-12);
  const noStoredId = run(source, {
    $: name => name === 'Normalize Business Discovery'
      ? getNode(name, { ...profile, instagram_account_id: null })
      : getNode(name, [{ ...found, instagram_account_id: undefined }]),
  });
  assert.equal(noStoredId[0].json.instagram_account_id, '');
});

test('merge guard rejects duplicate current username rows before lead mutation', () => {
  const source = byName('Merge Existing Lead').parameters.jsCode;
  const profile = {
    status: 'ok', username: request.username, request_id: request.request_id,
    follower_count: 100, post_count: null, observed_at: '2026-12-06T10:00:00.000Z',
  };
  const rows = [
    { lead_id: 'stable-lead', username: request.username },
    { lead_id: 'colliding-lead', username: '@Example.Creator' },
  ];
  const result = run(source, {
    $: name => name === 'Normalize Business Discovery' ? getNode(name, profile) : getNode(name, rows),
  });
  assert.equal(result.length, 1);
  assert.equal(result[0].json.status, 'identity_conflict');
  assert.equal(result[0].json.reason, 'multiple_leads_for_username');
  assert.equal(result[0].json.match_count, 2);
  assert.equal(Object.hasOwn(result[0].json, 'lead_id'), false, 'conflict output cannot reach a valid lead upsert payload');
});

test('MetricHistory observations include the recalculated ratio and use stable request-scoped IDs', () => {
  const source = byName('Build Metric Observations').parameters.jsCode;
  assert.equal(source, fs.readFileSync(path.join(root, 'workflows/profile-enrichment-metrics.js'), 'utf8').trim());
  const lead = {
    lead_id: 'stable-lead', username: request.username, follower_following_ratio: 40,
    ratio_source: 'derived_from_latest_known_counts', ratio_observed_at: '2026-12-06T10:00:00.000Z',
  };
  const profile = { request_id: request.request_id, observed_at: '2026-12-06T10:00:00.000Z', follower_count: 1234, post_count: 56 };
  const context = { $: name => name === 'Merge Existing Lead' ? getNode(name, lead) : getNode(name, profile) };
  const first = run(source, context);
  const retry = run(source, context);
  assert.equal(first.length, 3);
  assert.deepEqual(JSON.parse(JSON.stringify(first)), JSON.parse(JSON.stringify(retry)));
  assert.deepEqual(JSON.parse(JSON.stringify(first.map(item => item.json.metric_name))), ['followers', 'posts', 'follower_following_ratio']);
  assert.equal(first[0].json.metric_observation_id, `stable-lead|followers|${request.request_id}`);
  assert.equal(first[1].json.metric_observation_id, `stable-lead|posts|${request.request_id}`);
  assert.equal(first[2].json.metric_observation_id, `stable-lead|follower_following_ratio|${request.request_id}`);
  assert.equal(first[2].json.metric_value, 40);
  assert.equal(first[2].json.source, 'derived_from_latest_known_counts');
  assert.equal(first[2].json.observed_at, '2026-12-06T10:00:00.000Z');
  assert.ok(first.slice(0, 2).every(item => item.json.source === 'official_api'));
  assert.ok(first.slice(0, 2).every(item => item.json.observed_at === profile.observed_at));
  const idOnly = { request_id: request.request_id, observed_at: '2026-12-06T10:00:00.000Z', follower_count: null, post_count: null };
  const skipped = run(source, { $: name => name === 'Merge Existing Lead' ? getNode(name, lead) : getNode(name, idOnly) });
  assert.deepEqual(JSON.parse(JSON.stringify(skipped)), [], 'an ID-only update does not append unchanged ratio history');
  const zero = { ...lead, follower_following_ratio: '', ratio_source: 'not_calculable_zero_denominator' };
  const zeroRows = run(source, { $: name => name === 'Merge Existing Lead' ? getNode(name, zero) : getNode(name, idOnly) });
  assert.deepEqual(JSON.parse(JSON.stringify(zeroRows)), []);
});
