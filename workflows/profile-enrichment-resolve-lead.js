// Resolve the full username read result before allowing enrichment to reach Meta.
const request = $('Validate Request').first().json;
const canonicalize = value => String(value ?? '').trim().replace(/^@/, '').toLowerCase();
const requestedUsername = canonicalize(request.username);
const matches = $input.all().map(item => item.json).filter(row =>
  row && canonicalize(row.username) === requestedUsername,
);

if (matches.length > 1) {
  return [{
    json: {
      status: 'identity_conflict',
      reason: 'multiple_leads_for_username',
      username: request.username,
      request_id: request.request_id,
      match_count: matches.length,
    },
  }];
}

if (matches.length === 0) {
  return [{ json: { status: 'not_found', username: request.username, request_id: request.request_id } }];
}

const leadId = String(matches[0].lead_id ?? '').trim();
if (!leadId) {
  return [{
    json: {
      status: 'identity_conflict',
      reason: 'lead_missing_stable_id',
      username: request.username,
      request_id: request.request_id,
      match_count: 1,
    },
  }];
}

return [{ json: { status: 'found', lead_id: matches[0].lead_id, username: request.username, request_id: request.request_id } }];
