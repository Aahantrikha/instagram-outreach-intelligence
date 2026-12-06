// n8n Code node source: cancel pending drafts when a contact replies negatively or opts out.
const events = $('Build Follow-up Draft').all().map(item => item.json).filter(event =>
  event.direction === 'inbound' && ['negative', 'opt_out'].includes(event.classification),
);
const contactDecision = new Map();
for (const event of events) {
  const key = String(event.contact_key || '');
  if (!key) continue;
  const previous = contactDecision.get(key);
  // An opt-out is the strongest contact-level decision and cannot be downgraded
  // by a negative event later in the same batch.
  if (event.classification === 'opt_out' || !previous) contactDecision.set(key, event.classification);
}

const changes = new Map();
for (const item of $input.all()) {
  const row = item.json || {};
  const category = contactDecision.get(String(row.contact_key || ''));
  if (!category || !row.outreach_id || String(row.outcome) !== 'pending_review'
    || String(row.event_type) !== 'draft_created' || row.sent_text) continue;
  const updated = {
    ...row,
    draft_text: '',
    outcome: category === 'opt_out' ? 'suppressed_no_contact' : 'suppressed_negative',
    notes: 'Pending draft suppressed after a later negative or opt-out message; do not send.',
  };
  const escapeCell = value => typeof value === 'string' && /^[\s]*[=+@-]/.test(value) ? `'${value}` : value;
  for (const key of Object.keys(updated)) updated[key] = escapeCell(updated[key]);
  changes.set(updated.outreach_id, updated);
}
return [{ json: { cancellations: [...changes.values()] } }];
