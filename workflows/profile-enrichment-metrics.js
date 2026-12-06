// n8n Code node source: expand the supported observations for idempotent upsert.
const lead = $('Merge Existing Lead').first().json;
const profile = $('Normalize Business Discovery').first().json;
const rows = [];
for (const [metric_name, metric_value] of [['followers', profile.follower_count], ['posts', profile.post_count]]) {
  if (metric_value === null) continue;
  rows.push({
    metric_observation_id: `${lead.lead_id}|${metric_name}|${profile.request_id}`,
    lead_id: lead.lead_id,
    username: lead.username,
    observed_at: profile.observed_at,
    metric_name,
    metric_value,
    source: 'official_api',
    source_reference: `business_discovery:${lead.username}`,
    verified_by: '',
    created_at: profile.observed_at,
  });
}
if (profile.follower_count !== null
  && lead.follower_following_ratio !== '' && lead.follower_following_ratio != null
  && lead.ratio_observed_at && lead.ratio_source === 'derived_from_latest_known_counts') {
  rows.push({
    metric_observation_id: `${lead.lead_id}|follower_following_ratio|${profile.request_id}`,
    lead_id: lead.lead_id,
    username: lead.username,
    observed_at: lead.ratio_observed_at,
    metric_name: 'follower_following_ratio',
    metric_value: lead.follower_following_ratio,
    source: lead.ratio_source,
    source_reference: `derived_from:${lead.lead_id}`,
    verified_by: '',
    created_at: profile.observed_at,
  });
}
return rows.map(json => ({ json }));
