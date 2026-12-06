// n8n Code node source: store no-draft decisions while preserving actual sends.
const incoming = $('Build Follow-up Draft').item.json;
const row = $input.item?.json ?? {};
const exists = row.outreach_id === incoming.outreach_id;
const sent = exists && (String(row.event_type) === 'sent_manual' || String(row.outcome) === 'sent' || Boolean(row.sent_text));
const noContact = incoming.processing_status === 'no_contact'
  || incoming.intent === 'do_not_contact'
  || incoming.classification === 'opt_out';
const negative = incoming.intent === 'not_interested' || incoming.classification === 'negative';
const reason = noContact ? 'suppressed_no_contact' : negative ? 'suppressed_negative' : 'no_followup_required';
const record = {
  outreach_id: incoming.outreach_id,
  contact_key: incoming.contact_key,
  lead_id: incoming.lead_id || '',
  username: incoming.username || '',
  occurred_at: incoming.occurred_at,
  event_type: sent ? (row.event_type || 'sent_manual') : (exists ? (row.event_type || 'draft_created') : 'other'),
  channel: 'instagram',
  draft_text: sent ? (row.draft_text || '') : '',
  sent_text: row.sent_text || '',
  approval_at: row.approval_at || '',
  approval_by: row.approval_by || '',
  outcome: sent ? (row.outcome || 'sent') : reason,
  source: row.source || 'rules',
  notes: sent ? (row.notes || '') : 'No follow-up draft generated; message policy/status recorded.',
  created_at: row.created_at || incoming.created_at,
};
for (const key of Object.keys(record)) {
  if (typeof record[key] === 'string' && /^[\s]*[=+@-]/.test(record[key])) record[key] = "'" + record[key];
}
return { json: record };
