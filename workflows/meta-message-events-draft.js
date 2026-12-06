// n8n Code node source: create a review-only draft from validated triage.
const event = $('Preserve Human Review Fields').item.json;
const classifierEvent = $('Classify Message Events').all().map(item => item.json)
  .find(item => String(item.provider_event_id || '') === String(event.provider_event_id || '')) || {};
const contactKey = `contact-${String(event.account_id || '')}-${String(event.platform_user_id || '')}`;
const batch = $('Preserve Human Review Fields').all().map(item => item.json);
const batchOptOut = batch.some(item => item.direction === 'inbound' && item.intent === 'do_not_contact'
  && String(item.account_id || '') === String(event.account_id || '')
  && String(item.platform_user_id || '') === String(event.platform_user_id || ''));
const allowedIntents = new Set(['interested', 'request_information', 'pricing_or_budget', 'interested_unavailable', 'follow_up_requested']);
const eligible = event.direction === 'inbound'
  && !batchOptOut
  && event.intent !== 'do_not_contact'
  && event.intent !== 'not_interested'
  && event.follow_up_needed === true
  && allowedIntents.has(event.intent);
const base = {
  ...event,
  // This flag stays in the in-memory draft path; it is not a MessageEvents column.
  follow_up_timing_ambiguous: classifierEvent.follow_up_timing_ambiguous === true,
  contact_key: contactKey,
  action_required: eligible,
  outreach_id: `draft-${event.provider_event_id}`,
  occurred_at: event.event_at || event.received_at,
  created_at: event.received_at,
};

if (!eligible) {
  const noContact = batchOptOut || event.intent === 'do_not_contact' || event.classification === 'opt_out';
  base.processing_status = noContact ? 'no_contact'
    : event.direction === 'outbound' ? 'recorded_no_draft'
      : event.intent === 'ambiguous' || event.intent === 'follow_up_requested' || event.intent === 'interested_unavailable' || event.classification === 'needs_review'
        ? 'needs_review' : 'no_follow_up';
  return { json: base };
}

const safeName = String(event.username || 'there').replace(/^@/, '').slice(0, 30);
const defaultReplies = {
  interested: 'I can share more details. What would be most useful for you to know?',
  request_information: 'Thanks for asking. I will verify the details and get back to you with an accurate summary.',
  pricing_or_budget: 'Thanks for asking about pricing. I will confirm the current options and get back to you.',
  interested_unavailable: 'Thanks for sharing the timing. Would you like me to check back when things are available?',
  follow_up_requested: 'Thanks. I will note your requested timing and follow up after you confirm it works.',
};
const suggested = String(event.suggested_reply || defaultReplies[event.intent] || '').trim();
const draftText = suggested.replace(/^Hi there[, ]*/i, `Hi ${safeName}, `) || defaultReplies[event.intent];
return { json: {
  ...base,
  event_type: 'draft_created',
  channel: 'instagram',
  draft_text: draftText,
  sent_text: '',
  approval_at: '',
  approval_by: '',
  outcome: 'pending_review',
  source: `triage-v${event.triage_schema_version}`,
  notes: 'Suggestion only; human review and manual sending required.',
} };
