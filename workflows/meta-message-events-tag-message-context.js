// n8n Code node source: attach the source event key before multi-row aggregation.
const event = $('Preserve Human Review Fields').item.json;
const draft = $('Build Follow-up Draft').item.json;
const lead = $('Find Lead Profile For Draft').item.json || {};
const row = $json && typeof $json === 'object' ? $json : {};
return { json: {
  context_event_id: String(event.provider_event_id || ''),
  context_event: event,
  context_draft: draft,
  context_lead: lead,
  context_row: row,
} };
