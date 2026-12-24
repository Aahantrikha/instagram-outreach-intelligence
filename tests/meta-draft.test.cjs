'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const vm = require('node:vm');
const { buildContextDraft, validDate } = require('../backend/meta-draft.js');

const event = {
  provider_event_id: 'current', lead_id: 'lead-1', username: 'ada', account_id: 'business-1',
  platform_user_id: 'person-1', event_at: '2026-12-15T10:00:00.000Z', received_at: '2026-12-15T10:01:00.000Z',
  intent: 'request_information', triage_schema_version: 1, suggested_follow_up_date: '2026-12-20',
  message_text: 'Never copy message contents into the draft',
};

test('context draft uses only prior messages, prior manual sends, verified profile, and approved configuration', () => {
  const result = buildContextDraft({ action_required: true, follow_up_timing_ambiguous: false }, {
    event,
    lead: { lead_id: 'lead-1', display_name: 'Ada', next_follow_up_at: '2026-12-25' },
    messageHistory: [
      { provider_event_id: 'prior', account_id: 'business-1', platform_user_id: 'person-1', direction: 'inbound', event_at: '2026-12-15T09:00:00.000Z', message_text: 'private message content' },
      { provider_event_id: 'future', account_id: 'business-1', platform_user_id: 'person-1', direction: 'inbound', event_at: '2026-12-15T11:00:00.000Z' },
      { provider_event_id: 'other', account_id: 'other-business', platform_user_id: 'person-1', direction: 'inbound', event_at: '2026-12-15T09:00:00.000Z' },
    ],
    priorOutreach: [
      { lead_id: 'lead-1', occurred_at: '2026-12-15T08:00:00.000Z', event_type: 'sent_manual', outcome: 'sent', sent_text: 'Hello', username: 'ada' },
      { lead_id: 'lead-1', occurred_at: '2026-12-15T11:00:00.000Z', event_type: 'sent_manual', outcome: 'sent', sent_text: 'Future send' },
    ],
    configuration: [
      { setting_key: 'draft_style', setting_value_non_secret: 'formal' },
      { setting_key: 'drafting_instruction', setting_value_non_secret: 'ask_one_question' },
      { setting_key: 'approved_offer_summary', setting_value_non_secret: 'Approved plan details.' },
    ],
  });
  assert.match(result.draft_text, /^Hello Ada,/);
  assert.match(result.draft_text, /continuing our conversation/);
  assert.match(result.draft_text, /Approved plan details/);
  assert.equal((result.draft_text.match(/\?/g) || []).length, 1);
  assert.doesNotMatch(result.draft_text, /private message content|Never copy message contents/);
  assert.match(result.notes, /1 prior inbound message/);
  assert.match(result.notes, /prior manual outreach/);
  assert.match(result.notes, /operator-approved offer summary/);
  assert.equal(result.source, 'triage-v1-context-v1');
});

test('context draft ignores stale/ambiguous configured dates and unsupported operator settings', () => {
  const result = buildContextDraft({ action_required: true, follow_up_timing_ambiguous: true }, {
    event: { ...event, suggested_follow_up_date: '', intent: 'follow_up_requested' },
    lead: { lead_id: 'lead-1', next_follow_up_at: '2026-12-25' },
    configuration: [
      { setting_key: 'draft_style', setting_value_non_secret: 'invented-style' },
      { setting_key: 'drafting_instruction', setting_value_non_secret: 'send_it_automatically' },
    ],
  });
  assert.match(result.draft_text, /^Hi ada,/);
  assert.match(result.draft_text, /What date would work/);
  assert.match(result.notes, /unsupported drafting instruction ignored/);
  assert.match(result.notes, /unsupported draft style ignored/);
  assert.equal(validDate('2026-02-30'), '');
});

test('context draft respects no-question instruction and safe fallback behavior', () => {
  const result = buildContextDraft({ action_required: true }, {
    event: { ...event, intent: 'interested' },
    configuration: [{ setting_key: 'drafting_instruction', setting_value_non_secret: 'no_question' }],
  });
  assert.doesNotMatch(result.draft_text, /\?/);
  assert.match(result.notes, /human review and manual sending required/i);
});

test('direct context draft matches the n8n source for event-scoped configuration and conversation context', () => {
  const draft = { action_required: true, outreach_id: 'draft-current', draft_text: 'safe fallback', follow_up_timing_ambiguous: false };
  const lead = { lead_id: 'lead-1', display_name: 'Ada', next_follow_up_at: '2026-12-25' };
  const messageHistory = [
    { provider_event_id: 'prior', account_id: 'business-1', platform_user_id: 'person-1', direction: 'inbound', event_at: '2026-12-15T09:00:00.000Z' },
  ];
  const priorOutreach = [
    { lead_id: 'lead-1', occurred_at: '2026-12-15T08:00:00.000Z', event_type: 'sent_manual', outcome: 'sent', sent_text: 'Hello', username: 'ada' },
  ];
  const configuration = [
    { setting_key: 'draft_style', setting_value_non_secret: 'formal' },
    { setting_key: 'drafting_instruction', setting_value_non_secret: 'ask_one_question' },
    { setting_key: 'approved_offer_summary', setting_value_non_secret: 'Approved plan details.' },
  ];
  const direct = buildContextDraft(draft, { event, lead, messageHistory, priorOutreach, configuration });
  const source = fs.readFileSync(path.join(__dirname, '..', 'workflows', 'meta-message-events-personalize.js'), 'utf8');
  const legacy = vm.runInNewContext(`(function(){${source}\n})()`, { $json: {
    context_draft: draft, context_event: event, context_lead: lead,
    message_history: messageHistory, prior_outreach: priorOutreach, draft_configuration: configuration,
  } }).json;
  assert.equal(direct.draft_text, legacy.draft_text);
  assert.equal(direct.notes, legacy.notes);
  assert.equal(direct.source, legacy.source);
});
