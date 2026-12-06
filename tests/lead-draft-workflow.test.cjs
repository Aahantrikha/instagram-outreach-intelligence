const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const test = require('node:test');

const root = path.join(__dirname, '..');
const workflow = JSON.parse(fs.readFileSync(path.join(root, 'workflows/lead-intake.json'), 'utf8'));
const node = name => workflow.nodes.find(item => item.name === name);
const run = (source, context = {}) => vm.runInNewContext(`(function(){${source}\n})()`, context);
const getNode = (json) => ({ first: () => ({ json }), all: () => (Array.isArray(json) ? json : [json]).map(item => ({ json: item })) });

test('lead intake draft graph stays inactive, credential-free, and reaches one response for all draft/metric combinations', () => {
  assert.equal(workflow.active, false);
  assert.equal(node('Lead Intake Webhook').parameters.responseMode, 'responseNode');
  assert.equal(node('Initial Draft Present?').type, 'n8n-nodes-base.if');
  assert.equal(node('Find Existing Initial Draft').parameters.operation, 'read');
  assert.deepEqual(node('Upsert Initial Draft').parameters.columns.matchingColumns, ['outreach_id']);
  assert.equal(node('Upsert Initial Draft').parameters.sheetName.value, 'OutreachHistory');
  assert.equal(workflow.connections['Initial Draft Present?'].main[0][0].node, 'Find Existing Initial Draft');
  assert.equal(workflow.connections['Initial Draft Present?'].main[1][0].node, 'Build Metric Observations');
  assert.equal(workflow.connections['Upsert Initial Draft'].main[0][0].node, 'Build Metric Observations');
  assert.doesNotMatch(JSON.stringify(workflow.nodes), /sendMessage|sendText|instagram.*messages/i);
  for (const [hasDraft, hasMetrics] of [[false,false],[false,true],[true,false],[true,true]]) {
    const visit = (current, visited = []) => {
      visited.push(current);
      if (current === 'Respond Success') return visited;
      const outputs = workflow.connections[current]?.main || [];
      if (current === 'Initial Draft Present?') return visit(outputs[hasDraft ? 0 : 1][0].node, visited);
      if (current === 'Any Metrics?') return visit(outputs[hasMetrics ? 1 : 0][0].node, visited);
      if (current === 'Identity Conflict?') return visit(outputs[1][0].node, visited);
      if (current === 'Username Changed?') return visit(outputs[1][0].node, visited);
      if (!outputs[0]?.length) throw new Error(`No response path after ${current}`);
      return visit(outputs[0][0].node, visited);
    };
    const pathNodes = visit('Lead Intake Webhook');
    assert.equal(pathNodes.filter(name => name === 'Respond Success').length, 1);
    assert.equal(pathNodes.includes('Upsert Initial Draft'), hasDraft);
    assert.equal(pathNodes.includes('Upsert Metric History'), hasMetrics);
  }
  const conflictPath = ['Identity Conflict?', workflow.connections['Identity Conflict?'].main[0][0].node];
  assert.equal(conflictPath[1], 'Respond Identity Conflict');
  assert.equal(workflow.connections['Identity Conflict?'].main[1][0].node, 'Username Changed?');
  assert.equal(workflow.connections['Username Changed?'].main[0][0].node, 'Build Username Change Record');
  assert.equal(workflow.connections['Username Changed?'].main[1][0].node, 'Upsert Lead');
  assert.equal(workflow.connections['Upsert Username History'].main[0][0].node, 'Restore Lead After Username History');
  assert.equal(workflow.connections['Restore Lead After Username History'].main[0][0].node, 'Upsert Lead');
  assert.equal(workflow.connections['Upsert Lead'].main[0][0].node, 'Initial Draft Present?');
  assert.equal(node('Respond Identity Conflict').parameters.options.responseCode, 409);
  assert.deepEqual(node('Upsert Lead').parameters.columns.matchingColumns, ['lead_id']);
  assert.equal(node('Find Existing Lead').parameters.filtersUI.values[0].lookupColumn, 'username');
  assert.match(node('Find Existing Lead').parameters.filtersUI.values[0].lookupValue, /previous_username \|\|/);
  assert.equal(node('Find Existing Lead').parameters.options.returnFirstMatch, false);
  assert.equal(node('Find Current Username Collision').parameters.options.returnFirstMatch, false);
  assert.equal(node('Find Existing Username Change').parameters.filtersUI.combineFilters, 'AND');
  assert.deepEqual(node('Find Existing Username Change').parameters.filtersUI.values.map(filter => filter.lookupColumn), ['previous_username', 'current_username']);
  assert.equal(node('Find Existing Username Change').parameters.options.returnFirstMatch, false);
  assert.equal(node('Upsert Username History').parameters.sheetName.value, 'UsernameHistory');
  assert.deepEqual(node('Upsert Username History').parameters.columns.matchingColumns, ['username_change_id']);
});

test('lead normalizer trims and formula-escapes cohort and initial draft with bounded lengths', () => {
  const source = node('Normalize Lead').parameters.jsCode;
  assert.equal(source.replace(/\r\n/g, '\n').trimEnd(), fs.readFileSync(path.join(root, 'workflows/lead-intake.js'), 'utf8').replace(/\r\n/g, '\n').trimEnd());
  const result = run(source, { $json: { body: { username: 'fixture.lead', cohort: '  =Q4 cohort  ', initialDraft: '  =HYPERLINK("bad")  ' } } });
  assert.equal(result.json.cohort, "'=Q4 cohort");
  assert.equal(result.json.initial_draft, "'=HYPERLINK(\"bad\")");
  assert.equal(run(source, { $json: { body: { username: 'fixture.lead' } } }).json.initial_draft, '');
  const rename = run(source, { $json: { body: { username: 'new.handle', previousUsername: ' @Old.Handle ', usernameChangeConfirmed: true, profileCapturedAt: '2026-12-07T10:00:00.000Z' } } });
  assert.equal(rename.json.previous_username, 'old.handle');
  assert.equal(rename.json.username_change_confirmed, true);
  assert.equal(rename.json.username_change_at, '2026-12-07T10:00:00.000Z');
  assert.throws(() => run(source, { $json: { body: { username: 'new.handle', previousUsername: 'old.handle' } } }), /Confirm that the previous/);
  assert.throws(() => run(source, { $json: { body: { username: 'same.handle', previousUsername: 'same.handle', usernameChangeConfirmed: true } } }), /must differ/);
  assert.throws(() => run(source, { $json: { body: { username: 'fixture.lead', cohort: 'x'.repeat(81) } } }), /Field too long/);
  assert.throws(() => run(source, { $json: { body: { username: 'fixture.lead', initialDraft: 'x'.repeat(4001) } } }), /Field too long/);
});

test('lead merge persists a supplied cohort and preserves it when later payload is blank', () => {
  const source = node('Merge Existing Lead').parameters.jsCode;
  const incoming = { username: 'fixture.lead', cohort: 'Q4', _new_id: 'lead-1', _created_at: 'created', updated_at: 'updated', follower_count: '', following_count: '' };
  const lookup = (incomingValue, existingRows = [], currentRows = [], historyRows = []) => run(source, {
    $: name => getNode(name === 'Normalize Lead' ? incomingValue
      : name === 'Find Existing Lead' ? existingRows
        : name === 'Find Current Username Collision' ? currentRows
          : name === 'Find Existing Username Change' ? historyRows : []),
  })[0].json;
  const first = lookup(incoming);
  assert.equal(first.cohort, 'Q4');
  const retry = lookup({ ...incoming, cohort: '' }, [first], [first]);
  assert.equal(retry.cohort, 'Q4');
  assert.equal(retry.lead_id, first.lead_id);
});

test('verified username rename preserves lead identity, rejects collisions, and is retry-idempotent', () => {
  const mergeSource = node('Merge Existing Lead').parameters.jsCode;
  const historySource = node('Build Username Change Record').parameters.jsCode;
  assert.equal(historySource.replace(/\r\n/g, '\n').trimEnd(), fs.readFileSync(path.join(root, 'workflows/lead-intake-username-history.js'), 'utf8').replace(/\r\n/g, '\n').trimEnd());
  const oldLead = { lead_id: 'stable-lead', username: 'old.handle', profile_url: 'https://www.instagram.com/old.handle/', instagram_account_id: '123456789', created_at: 'first-seen', status: 'contacted', cohort: 'winter', notes: 'preserve', follower_count: 20, follower_source: 'manual_user_verified', follower_observed_at: '2026-12-06T09:00:00.000Z', following_count: 10, following_source: 'manual_user_verified', following_observed_at: '2026-12-06T09:00:00.000Z' };
  const incoming = { username: 'new.handle', profile_url: 'https://www.instagram.com/new.handle/', previous_username: 'old.handle', username_change_confirmed: true, username_change_at: '2026-12-07T10:00:00.000Z', instagram_account_id: '123456789', instagram_account_id_source: 'manual_user_verified', updated_at: '2026-12-07T10:00:00.000Z', _created_at: 'later', _new_id: 'must-not-use', follower_count: '', following_count: '' };
  const lookup = (payload, oldRows = [], currentRows = [], historyRows = []) => run(mergeSource, {
    $: name => getNode(name === 'Normalize Lead' ? payload
      : name === 'Find Existing Lead' ? oldRows
        : name === 'Find Current Username Collision' ? currentRows
          : name === 'Find Existing Username Change' ? historyRows : []),
  })[0].json;
  const renamed = lookup(incoming, [oldLead]);
  assert.equal(renamed.identity_conflict, false);
  assert.equal(renamed.record_action, 'updated');
  assert.equal(renamed.lead_id, oldLead.lead_id);
  assert.equal(renamed.created_at, oldLead.created_at);
  assert.equal(renamed.status, oldLead.status);
  assert.equal(renamed.cohort, oldLead.cohort);
  assert.equal(renamed.notes, oldLead.notes);
  assert.equal(renamed.username, 'new.handle');
  assert.equal(renamed.profile_url, 'https://www.instagram.com/new.handle/');
  assert.equal(renamed.username_changed, true);

  const history = run(historySource, { $: () => getNode(renamed) })[0].json;
  assert.equal(history.lead_id, oldLead.lead_id);
  assert.equal(history.previous_username, 'old.handle');
  assert.equal(history.current_username, 'new.handle');
  assert.equal(history.source, 'manual_user_verified');
  assert.equal(history.username_change_id, `stable-lead|old.handle|new.handle|${incoming.username_change_at}`);
  const retried = lookup(incoming, [], [renamed], [history]);
  assert.equal(retried.identity_conflict, false);
  assert.equal(retried.lead_id, oldLead.lead_id);
  assert.equal(retried.username_changed, false);

  const collision = lookup(incoming, [oldLead], [{ ...oldLead, lead_id: 'other-lead', username: 'new.handle' }]);
  assert.equal(collision.identity_conflict, true);
  assert.match(collision.conflict_message, /already belongs to another lead/);
  const wrongId = lookup({ ...incoming, instagram_account_id: '999999999' }, [oldLead]);
  assert.equal(wrongId.identity_conflict, true);
  assert.match(wrongId.conflict_message, /account ID differs/);
  const noIdRename = lookup({ ...incoming, instagram_account_id: '' }, [oldLead]);
  assert.equal(noIdRename.identity_conflict, false, 'a verified previous username is sufficient when no account ID is available');
  const ambiguousIdRetry = lookup(incoming, [], [{ ...oldLead, username: 'new.handle' }]);
  assert.equal(ambiguousIdRetry.identity_conflict, true, 'matching IDs alone do not prove a retry after the previous handle disappears');
  const historyPointsElsewhere = lookup(incoming, [oldLead], [], [{ lead_id: 'other-lead', previous_username: 'old.handle', current_username: 'new.handle' }]);
  assert.equal(historyPointsElsewhere.identity_conflict, true);
  const missingPrevious = lookup(incoming);
  assert.equal(missingPrevious.identity_conflict, true);
});

test('username history is written before lead mutation and recovers an injected lead-write failure without duplication', () => {
  const mergeSource = node('Merge Existing Lead').parameters.jsCode;
  const historySource = node('Build Username Change Record').parameters.jsCode;
  const restoreSource = node('Restore Lead After Username History').parameters.jsCode;
  assert.equal(restoreSource.replace(/\r\n/g, '\n').trimEnd(), fs.readFileSync(path.join(root, 'workflows/lead-intake-restore-after-history.js'), 'utf8').replace(/\r\n/g, '\n').trimEnd());
  assert.equal(workflow.connections['Upsert Username History'].main[0][0].node, 'Restore Lead After Username History');
  assert.equal(workflow.connections['Restore Lead After Username History'].main[0][0].node, 'Upsert Lead');
  const leadStore = new Map([['stable-lead', {
    lead_id: 'stable-lead', username: 'old.handle', profile_url: 'https://www.instagram.com/old.handle/',
    instagram_account_id: '123456789', created_at: 'first-seen', status: 'contacted', cohort: 'winter', notes: 'keep',
    follower_count: 20, follower_source: 'manual_user_verified', follower_observed_at: '2026-12-06T09:00:00.000Z',
    following_count: 10, following_source: 'manual_user_verified', following_observed_at: '2026-12-06T09:00:00.000Z',
  }]]);
  const historyStore = new Map();
  const payload = {
    username: 'new.handle', profile_url: 'https://www.instagram.com/new.handle/', previous_username: 'old.handle',
    username_change_confirmed: true, username_change_at: '2026-12-07T10:00:00.000Z',
    instagram_account_id: '123456789', updated_at: '2026-12-07T10:00:00.000Z', _created_at: 'later', _new_id: 'unused',
  };
  let injectLeadFailure = true;
  let historyUpsertCount = 0;
  const attempt = () => {
    const leads = [...leadStore.values()];
    const previousRows = leads.filter(row => row.username === payload.previous_username);
    const currentRows = leads.filter(row => row.username === payload.username);
    const matchingHistory = [...historyStore.values()].filter(row => row.previous_username === payload.previous_username && row.current_username === payload.username);
    const merged = run(mergeSource, { $: name => getNode(name === 'Normalize Lead' ? payload
      : name === 'Find Existing Lead' ? previousRows
        : name === 'Find Current Username Collision' ? currentRows
          : name === 'Find Existing Username Change' ? matchingHistory : []) })[0].json;
    assert.equal(merged.identity_conflict, false);
    const record = run(historySource, { $: () => getNode(merged) })[0].json;
    // This is the workflow's required order: the stable-key history write completes first.
    historyStore.set(record.username_change_id, record);
    historyUpsertCount++;
    const restored = run(restoreSource, { $: () => getNode(merged) })[0].json;
    if (injectLeadFailure) {
      injectLeadFailure = false;
      throw new Error('injected lead write failure');
    }
    leadStore.set(restored.lead_id, restored);
    return restored;
  };

  assert.throws(() => attempt(), /injected lead write failure/);
  assert.equal(leadStore.get('stable-lead').username, 'old.handle', 'the failed lead mutation leaves the prior handle available for retry');
  assert.equal(historyStore.size, 1, 'the confirmed transition is durably recorded before the lead mutation');
  const stableHistoryId = [...historyStore.keys()][0];
  const recovered = attempt();
  assert.equal(recovered.lead_id, 'stable-lead');
  assert.equal(recovered.username, 'new.handle');
  assert.equal(recovered.created_at, 'first-seen');
  assert.equal(leadStore.size, 1);
  assert.equal(historyUpsertCount, 2, 'retry performs an idempotent upsert under the same key');
  assert.equal(historyStore.size, 1, 'retry creates no duplicate history row');
  assert.equal([...historyStore.keys()][0], stableHistoryId);
  assert.equal(historyStore.get(stableHistoryId).lead_id, 'stable-lead');
});

test('failed UsernameHistory upsert leaves Leads untouched and retry persists one stable event', () => {
  const mergeSource = node('Merge Existing Lead').parameters.jsCode;
  const historySource = node('Build Username Change Record').parameters.jsCode;
  const restoreSource = node('Restore Lead After Username History').parameters.jsCode;
  const leadStore = new Map([['stable-lead', {
    lead_id: 'stable-lead', username: 'old.handle', profile_url: 'https://www.instagram.com/old.handle/',
    created_at: 'first-seen', status: 'contacted', cohort: 'winter', notes: 'keep',
  }]]);
  const historyStore = new Map();
  const payload = {
    username: 'new.handle', profile_url: 'https://www.instagram.com/new.handle/', previous_username: 'old.handle',
    username_change_confirmed: true, username_change_at: '2026-12-07T10:00:00.000Z',
    updated_at: '2026-12-07T10:00:00.000Z', _created_at: 'later', _new_id: 'unused',
  };
  let failHistoryOnce = true;
  let leadUpsertCount = 0;
  const attempt = () => {
    const leads = [...leadStore.values()];
    const previousRows = leads.filter(row => row.username === payload.previous_username);
    const currentRows = leads.filter(row => row.username === payload.username);
    const matchingHistory = [...historyStore.values()].filter(row => row.previous_username === payload.previous_username && row.current_username === payload.username);
    const merged = run(mergeSource, { $: name => getNode(name === 'Normalize Lead' ? payload
      : name === 'Find Existing Lead' ? previousRows
        : name === 'Find Current Username Collision' ? currentRows
          : name === 'Find Existing Username Change' ? matchingHistory : []) })[0].json;
    assert.equal(merged.identity_conflict, false);
    const record = run(historySource, { $: () => getNode(merged) })[0].json;
    if (failHistoryOnce) {
      failHistoryOnce = false;
      throw new Error('injected UsernameHistory upsert failure');
    }
    historyStore.set(record.username_change_id, record);
    const restored = run(restoreSource, { $: () => getNode(merged) })[0].json;
    leadUpsertCount++;
    leadStore.set(restored.lead_id, restored);
    return restored;
  };

  assert.throws(() => attempt(), /injected UsernameHistory upsert failure/);
  assert.equal(leadUpsertCount, 0, 'the Leads mutation is downstream of a successful history write');
  assert.equal(leadStore.get('stable-lead').username, 'old.handle');
  assert.equal(historyStore.size, 0);
  const recovered = attempt();
  assert.equal(recovered.lead_id, 'stable-lead');
  assert.equal(recovered.username, 'new.handle');
  assert.equal(leadUpsertCount, 1);
  assert.equal(historyStore.size, 1, 'retry writes exactly one history event');
  assert.equal([...historyStore.values()][0].username_change_id, 'stable-lead|old.handle|new.handle|2026-12-07T10:00:00.000Z');
});

test('initial draft upsert uses one stable event ID, formula-escapes text, and preserves edited or sent fields on retry', () => {
  const source = node('Merge Existing Initial Draft').parameters.jsCode;
  assert.equal(source.replace(/\r\n/g, '\n').trimEnd(), fs.readFileSync(path.join(root, 'workflows/lead-intake-draft-merge.js'), 'utf8').replace(/\r\n/g, '\n').trimEnd());
  const lead = { lead_id: 'lead-1', username: 'fixture.lead' };
  const input = { initial_draft: "'=Safe draft", updated_at: '2026-12-06T10:00:00.000Z' };
  const created = run(source, { $: name => getNode(name === 'Merge Existing Lead' ? lead : input), $input: { all: () => [] } })[0].json;
  assert.equal(created.outreach_id, 'lead-1|initial_draft');
  assert.equal(created.event_type, 'draft_created');
  assert.equal(created.draft_text, "'=Safe draft");
  assert.equal(created.sent_text, '');
  assert.equal(created.outcome, 'draft');
  const reviewed = { ...created, draft_text: 'Human edited draft', sent_text: 'Human sent text', approval_at: 'approved-at', approval_by: 'operator', outcome: 'sent_manual', notes: 'review note' };
  const retry = run(source, { $: name => getNode(name === 'Merge Existing Lead' ? lead : input), $input: { all: () => [{ json: reviewed }] } })[0].json;
  for (const field of ['outreach_id','event_type','draft_text','sent_text','approval_at','approval_by','outcome','notes','created_at','occurred_at']) assert.equal(retry[field], reviewed[field]);
  assert.equal(retry.event_type, 'draft_created');
  const sent = { ...reviewed, event_type: 'sent_manual' };
  const sentRetry = run(source, { $: name => getNode(name === 'Merge Existing Lead' ? lead : input), $input: { all: () => [{ json: sent }] } })[0].json;
  assert.equal(sentRetry.event_type, 'sent_manual');
  assert.equal(sentRetry.outcome, 'sent_manual');
  assert.equal(sentRetry.sent_text, 'Human sent text');
});
