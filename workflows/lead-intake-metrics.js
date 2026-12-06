// n8n Code node source: add idempotent latest profile observations to MetricHistory.
const input = $('Normalize Lead').first().json;
const lead = $('Merge Existing Lead').first().json;
const rows = [];
const add = (metric_name, metric_value, observed_at, source) => {
  if (metric_value === '' || metric_value == null || !observed_at || !source || source === 'unknown') return;
  rows.push({
    metric_observation_id: `${lead.lead_id}|${metric_name}|${observed_at}|${source}`,
    lead_id: lead.lead_id,
    username: lead.username,
    observed_at,
    metric_name,
    metric_value,
    source,
    source_reference: '',
    verified_by: '',
    created_at: input.updated_at,
  });
};

add('followers', input.follower_count, input.follower_observed_at, input.follower_source);
add('following', input.following_count, input.following_observed_at, input.following_source);
add('posts', input.post_count, input.post_observed_at, input.post_source);
if (lead.follower_following_ratio !== '' && lead.follower_following_ratio != null
  && lead.ratio_observed_at && lead.ratio_source === 'derived_from_latest_known_counts') {
  add('follower_following_ratio', lead.follower_following_ratio, lead.ratio_observed_at, lead.ratio_source);
}
return [{ json: { skipMetricHistory: rows.length === 0, observations: rows } }];
