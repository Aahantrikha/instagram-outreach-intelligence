// n8n Code node source, generated with the shared deterministic classifier.
const classify = (() => {
  const module = { exports: {} };
  const globalThis = {};
  /*__SHARED_CLASSIFIER_SOURCE__*/
  return module.exports.classify;
})();

const events = $input.all().map(item => item.json);
const allowedClassifications = new Set(['positive', 'question', 'meeting', 'needs_review', 'negative', 'opt_out']);
const allowedIntents = new Set(['interested', 'not_interested', 'neutral', 'request_information', 'pricing_or_budget', 'interested_unavailable', 'follow_up_requested', 'do_not_contact', 'ambiguous']);
const allowedSentiments = new Set(['positive', 'negative', 'neutral', 'mixed', 'unknown']);
const allowedSources = new Set(['rules', 'ollama']);
const allowedPriorities = new Set(['high', 'medium', 'low']);
const actionableIntents = new Set(['interested', 'request_information', 'pricing_or_budget', 'interested_unavailable', 'follow_up_requested']);
const escapeCell = value => {
  const text = typeof value === 'string' ? value : '';
  return /^[\s]*[=+@-]/.test(text) ? "'" + text : text;
};
const validDate = value => {
  if (value == null || value === '') return true;
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(`${value}T00:00:00.000Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value;
};
const fallback = {
  label: 'needs_review', intent: 'ambiguous', sentiment: 'unknown',
  summary: 'Classification incomplete; review manually.', confidence: 0,
  method: 'unknown', followUpRequired: false, suggestedFollowUpDate: null,
  followUpTimingAmbiguous: false,
  leadPriority: 'low', suggestedResponse: '',
};

return events.map(event => {
  // Ignore all classification fields from the webhook. Recompute solely from
  // the authenticated relay's message text using the shared local rule module.
  let triage;
  try { triage = classify(event.message_text, { eventAt: event.event_at }); } catch { triage = null; }
  const complete = triage
    && allowedClassifications.has(triage.label)
    && allowedIntents.has(triage.intent)
    && allowedSentiments.has(triage.sentiment)
    && typeof triage.summary === 'string' && triage.summary.trim().length > 0
    && typeof triage.confidence === 'number' && Number.isFinite(triage.confidence) && triage.confidence >= 0 && triage.confidence <= 1
    && allowedSources.has(triage.method)
    && typeof triage.followUpRequired === 'boolean'
    && typeof triage.followUpTimingAmbiguous === 'boolean'
    && validDate(triage.suggestedFollowUpDate)
    && allowedPriorities.has(triage.leadPriority)
    && typeof triage.suggestedResponse === 'string';
  const explicitOptOut = triage?.intent === 'do_not_contact';
  const result = explicitOptOut ? { ...fallback, ...triage, label: 'opt_out', intent: 'do_not_contact', followUpRequired: false, suggestedFollowUpDate: null, followUpTimingAmbiguous: false }
    : complete ? triage : fallback;
  const followUpNeeded = result.followUpRequired === true
    && actionableIntents.has(result.intent)
    && !['do_not_contact', 'not_interested', 'neutral', 'ambiguous'].includes(result.intent);

  const output = {
    ...event,
    message_text: escapeCell(event.message_text),
    classification: result.label,
    classification_confidence: result.confidence,
    classification_source: result.method,
    classification_reviewed: false,
    triage_schema_version: 1,
    intent: result.intent,
    sentiment: result.sentiment,
    summary: result.summary.slice(0, 500),
    follow_up_needed: followUpNeeded,
    suggested_follow_up_date: followUpNeeded && typeof result.suggestedFollowUpDate === 'string' ? result.suggestedFollowUpDate : '',
    follow_up_timing_ambiguous: result.followUpTimingAmbiguous === true,
    priority: result.leadPriority,
    suggested_reply: result.suggestedResponse.slice(0, 2000),
    follow_up_draft_id: '',
    processing_status: 'received',
    error_code: '',
  };
  for (const key of Object.keys(output)) {
    if (typeof output[key] === 'string') output[key] = escapeCell(output[key]);
  }
  return { json: output };
});
