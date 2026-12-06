// Upsert one initial draft per lead. Retries preserve review and send fields.
const lead = $('Merge Existing Lead').first().json;
const input = $('Normalize Lead').first().json;
const outreachId = `${lead.lead_id}|initial_draft`;
const found = $input.all().map(item => item.json).find(row => row.outreach_id === outreachId);
const has = key => found && Object.prototype.hasOwnProperty.call(found, key);
return [{ json: {
  outreach_id: outreachId,
  lead_id: lead.lead_id,
  username: lead.username,
  occurred_at: has('occurred_at') ? found.occurred_at : input.updated_at,
  event_type: has('event_type') && found.event_type ? found.event_type : 'draft_created',
  channel: has('channel') ? found.channel : 'instagram',
  draft_text: has('draft_text') ? found.draft_text : input.initial_draft,
  sent_text: has('sent_text') ? found.sent_text : '',
  approval_at: has('approval_at') ? found.approval_at : '',
  approval_by: has('approval_by') ? found.approval_by : '',
  outcome: has('outcome') ? found.outcome : 'draft',
  source: has('source') ? found.source : 'manual',
  notes: has('notes') ? found.notes : '',
  created_at: has('created_at') ? found.created_at : input.updated_at,
  contact_key: has('contact_key') ? found.contact_key : outreachId,
} }];
