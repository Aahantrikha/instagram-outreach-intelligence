// Pure data-layer helpers shared by local tests and future n8n Code nodes.
// Callers supply persisted rows; this module performs no I/O and no sends.
const crypto = require('node:crypto');
const key = value => String(value ?? '').trim().replace(/^@+/, '').toLowerCase();
const MAX_METRIC_COUNT = 999999999999999;
const metricCount = value => {
  if (value == null || value === '') return '';
  const digits = typeof value === 'string' && value.length > 0 && [...value].every(character => character >= '0' && character <= '9');
  if (typeof value !== 'number' && !digits) {
    throw new Error('Metric must be a whole number from 0 to 999,999,999,999,999');
  }
  const count = Number(value);
  if (!Number.isSafeInteger(count) || count < 0 || count > MAX_METRIC_COUNT) {
    throw new Error('Metric must be a whole number from 0 to 999,999,999,999,999');
  }
  return count;
};
const escapeCell = value => {
  if (typeof value !== 'string') return value;
  const trimmed = value.trimStart();
  return /^[=+@-]/.test(trimmed) ? "'" + value : value;
};
function upsertLead(existing, input, now = new Date().toISOString()) {
  const username = key(input.username);
  if (!/^[a-z0-9._]{1,30}$/.test(username)) throw new Error('Invalid Instagram username');
  const base = existing || { lead_id: crypto.randomUUID(), created_at: now, status: 'new', cohort: '' };
  const displayName = String(input.displayName ?? '').trim();
  const notes = String(input.notes ?? '').trim();
  const hasMetricInput = (input.followers != null && input.followers !== '') || (input.following != null && input.following !== '');
  return {
    ...base,
    username,
    profile_url: `https://www.instagram.com/${username}/`,
    display_name: displayName ? escapeCell(displayName) : (base.display_name ?? ''),
    notes: notes ? escapeCell(notes) : (base.notes ?? ''),
    follower_count: input.followers == null || input.followers === '' ? (base.follower_count ?? '') : metricCount(input.followers),
    follower_source: input.followers == null || input.followers === '' ? (base.follower_source || 'unknown') : 'manual_user_verified',
    follower_observed_at: input.followers == null || input.followers === '' ? (base.follower_observed_at || '') : (input.capturedAt || now),
    following_count: input.following == null || input.following === '' ? (base.following_count ?? '') : metricCount(input.following),
    following_source: input.following == null || input.following === '' ? (base.following_source || 'unknown') : 'manual_user_verified',
    following_observed_at: input.following == null || input.following === '' ? (base.following_observed_at || '') : (input.capturedAt || now),
    post_count: base.post_count ?? '',
    post_source: base.post_source || 'unknown',
    post_observed_at: base.post_observed_at || '',
    metrics_source: hasMetricInput ? 'manual_user_verified' : (base.metrics_source || 'unknown'),
    updated_at: now
  };
}
function appendUnique(rows, item, idField) {
  if (!item || !item[idField]) throw new Error(`${idField} required`);
  if (rows.some(row => row[idField] === item[idField])) return { rows, inserted: false };
  return { rows: [...rows, item], inserted: true };
}
function metricObservations(lead, input, now = new Date().toISOString()) {
  const hasMetricInput = (input.followers != null && input.followers !== '') || (input.following != null && input.following !== '');
  const source = hasMetricInput ? 'manual_user_verified' : 'unknown';
  const observedAt = input.capturedAt || now;
  const observations = [];
  for (const [metric_name, value] of [['followers', input.followers], ['following', input.following]]) {
    if (value == null || value === '') continue;
    const metric_value = metricCount(value);
    const keyMaterial = `${lead.lead_id}|${metric_name}|${observedAt}|${source}`;
    const metric_observation_id = crypto.createHash('sha256').update(keyMaterial).digest('hex');
    observations.push({metric_observation_id,lead_id:lead.lead_id,username:lead.username,observed_at:observedAt,metric_name,metric_value,source,source_reference:'',verified_by:'',created_at:now});
  }
  return observations;
}
module.exports = { key, escapeCell, upsertLead, appendUnique, metricObservations };

