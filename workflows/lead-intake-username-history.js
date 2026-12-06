// n8n Code node source: append an idempotent human-confirmed username change event.
const lead = $('Merge Existing Lead').first().json;
if (lead.identity_conflict || !lead.username_changed) return [];
const changedAt = lead.username_change_at || lead.updated_at;
return [{
  json: {
    username_change_id: `${lead.lead_id}|${lead.previous_username}|${lead.username}|${changedAt}`,
    lead_id: lead.lead_id,
    previous_username: lead.previous_username,
    current_username: lead.username,
    changed_at: changedAt,
    source: 'manual_user_verified',
    confirmed_by: '',
    created_at: changedAt,
  },
}];
