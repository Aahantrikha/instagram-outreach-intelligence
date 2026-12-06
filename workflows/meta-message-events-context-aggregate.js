// n8n Code node source: reduce rows by the explicit source-event key.
const contextField = '/*__CONTEXT_FIELD__*/';
const groups = new Map();
const items = $input.all();
for (let outputIndex = 0; outputIndex < items.length; outputIndex += 1) {
  const item = items[outputIndex] || {};
  const value = item.json || {};
  const eventId = String(value.context_event_id || '');
  if (!eventId) continue;
  if (!groups.has(eventId)) groups.set(eventId, { rows: [], representativeIndex: outputIndex, context: value });
  const group = groups.get(eventId);
  if (value.context_row && Object.keys(value.context_row).length > 0) group.rows.push(value.context_row);
}
return [...groups.entries()].map(([eventId, group]) => ({
  json: {
    context_event_id: eventId,
    context_event: group.context.context_event,
    context_draft: group.context.context_draft,
    context_lead: group.context.context_lead,
    message_history: group.context.message_history,
    prior_outreach: group.context.prior_outreach,
    draft_configuration: group.context.draft_configuration,
    [contextField]: group.rows,
  },
  pairedItem: { item: group.representativeIndex },
}));
