// n8n Code node source: validate the signed relay's message event envelope.
const body = $json.body ?? $json;
if (!Array.isArray(body.events) || body.events.length === 0) throw new Error('non-empty events array required');
if (body.events.length > 1000) throw new Error('too many events');

const allowedDirections = new Set(['inbound', 'outbound']);
const escapeCell = value => {
  const text = typeof value === 'string' ? value : '';
  return /^[\s]*[=+@-]/.test(text) ? "'" + text : text;
};
const boundedText = (value, max) => typeof value === 'string' ? escapeCell(value.slice(0, max)) : '';

return body.events.map(event => {
  if (!event || typeof event.provider_event_id !== 'string' || !event.provider_event_id || event.provider_event_id.length > 250) throw new Error('invalid provider_event_id');
  if (!allowedDirections.has(event.direction)) throw new Error('invalid message direction');
  if (typeof event.account_id !== 'string' || !event.account_id.trim() || typeof event.platform_user_id !== 'string' || !event.platform_user_id.trim()) throw new Error('account_id and platform_user_id required');

  return { json: {
    provider_event_id: escapeCell(event.provider_event_id),
    lead_id: boundedText(event.lead_id, 250),
    username: boundedText(event.username, 30),
    conversation_id: boundedText(event.conversation_id, 250),
    provider_message_id: boundedText(event.provider_message_id || event.provider_event_id, 250),
    // This exact ID comes from the signed relay's normalized Meta reply_to.mid.
    // Never accept a caller-supplied CRM outreach link or calculated latency.
    reply_to_message_id: boundedText(event.reply_to_message_id, 250),
    original_outreach_id: '',
    linkage_source: 'unknown',
    response_time_seconds: '',
    response_time_source: 'unknown',
    direction: event.direction,
    event_at: boundedText(event.event_at, 40),
    received_at: boundedText(event.received_at || new Date().toISOString(), 40),
    // Keep message text unescaped only in the in-memory path to the following
    // classifier. That node classifies the original text, then escapes it
    // before any Google Sheets node receives it.
    message_text: typeof event.message_text === 'string' ? event.message_text.slice(0, 10000) : '',
    message_type: boundedText(event.message_type || 'non_text', 40),
    classification: 'needs_review',
    classification_confidence: 0,
    classification_source: 'unknown',
    classification_reviewed: false,
    follow_up_draft_id: '',
    processing_status: 'received',
    error_code: '',
    platform_user_id: escapeCell(event.platform_user_id),
    account_id: escapeCell(event.account_id),
    triage_schema_version: 1,
    intent: 'ambiguous',
    sentiment: 'unknown',
    summary: 'Classification incomplete; review manually.',
    follow_up_needed: false,
    suggested_follow_up_date: '',
    priority: 'low',
    suggested_reply: '',
  } };
});
