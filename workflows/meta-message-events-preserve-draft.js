// n8n Code node source: keep review/send edits on a retried draft.
const incoming = $('Build Follow-up Draft').item.json;
const row = $input.item?.json ?? {};
const exists = row.outreach_id === incoming.outreach_id;
const preserve = field => exists && Object.prototype.hasOwnProperty.call(row, field) ? row[field] : incoming[field];
const output = {};
for (const field of ['outreach_id', 'contact_key', 'lead_id', 'username', 'occurred_at', 'event_type', 'channel', 'draft_text', 'sent_text', 'approval_at', 'approval_by', 'outcome', 'source', 'notes', 'created_at']) {
  output[field] = preserve(field);
}
for (const key of Object.keys(output)) {
  if (typeof output[key] === 'string' && /^[\s]*[=+@-]/.test(output[key])) output[key] = "'" + output[key];
}
return { json: output };
