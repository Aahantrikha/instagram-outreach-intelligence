// n8n Code node source: preserve reviewed classifications and first receipt data.
const incoming = $('Attach Original Outreach Link').item.json;
const row = $input.item?.json ?? {};
const found = row.provider_event_id === incoming.provider_event_id ? row : {};
const reviewed = String(found.classification_reviewed).toLowerCase() === 'true';
const preservedLinkage = found.reply_to_message_id === incoming.reply_to_message_id
  && ['official_reply_to_mid', 'manual_user_verified'].includes(String(found.linkage_source || ''))
  && String(found.original_outreach_id || '') !== '';
const humanFields = [
  'classification', 'classification_confidence', 'classification_source',
  'triage_schema_version', 'intent', 'sentiment', 'summary', 'follow_up_needed',
  'suggested_follow_up_date', 'priority', 'suggested_reply',
];
const preserveHumanField = key => reviewed && Object.prototype.hasOwnProperty.call(found, key) ? found[key] : incoming[key];
const output = {
  ...incoming,
  lead_id: found.lead_id || incoming.lead_id,
  username: found.username || incoming.username,
  follow_up_draft_id: found.follow_up_draft_id || incoming.follow_up_draft_id,
  processing_status: found.processing_status === 'draft_created' ? incoming.processing_status : (found.processing_status || incoming.processing_status),
  error_code: found.error_code || incoming.error_code,
  received_at: found.received_at || incoming.received_at,
  classification_reviewed: reviewed,
  original_outreach_id: preservedLinkage ? found.original_outreach_id : incoming.original_outreach_id,
  linkage_source: preservedLinkage ? found.linkage_source : incoming.linkage_source,
  response_time_seconds: preservedLinkage ? found.response_time_seconds : incoming.response_time_seconds,
  response_time_source: preservedLinkage ? found.response_time_source : incoming.response_time_source,
};
for (const field of humanFields) output[field] = preserveHumanField(field);
for (const key of Object.keys(output)) {
  if (typeof output[key] === 'string' && /^[\s]*[=+@-]/.test(output[key])) output[key] = "'" + output[key];
}
return { json: output };
