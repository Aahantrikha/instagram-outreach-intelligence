// n8n Code node source: preserve the existing lead and lifecycle fields.
const profile = $('Normalize Business Discovery').first().json;
const canonicalize = value => String(value ?? '').trim().replace(/^@/, '').toLowerCase();
const matchingRows = $('Find Existing Lead').all().map(item => item.json).filter(row =>
  row && canonicalize(row.username) === canonicalize(profile.username),
);
if (matchingRows.length > 1) return [{ json: {
  status: 'identity_conflict',
  reason: 'multiple_leads_for_username',
  username: profile.username,
  request_id: profile.request_id,
  match_count: matchingRows.length,
} }];
const found = matchingRows[0] ?? {};
if (!found.lead_id) return [{ json: {
  status: matchingRows.length ? 'identity_conflict' : 'lead_not_found',
  reason: matchingRows.length ? 'lead_missing_stable_id' : undefined,
  username: profile.username,
  request_id: profile.request_id,
} }];

const hasBiography = typeof profile.bio === 'string';
const biography = hasBiography && /^[\s]*[=+@-]/.test(profile.bio) ? "'" + profile.bio : profile.bio;
const hasFollowerCount = profile.follower_count !== null;
const finalFollowerCount = hasFollowerCount ? profile.follower_count : (found.follower_count ?? '');
const finalFollowerSource = hasFollowerCount ? 'official_api' : (found.follower_source || 'unknown');
const finalFollowerObservedAt = hasFollowerCount ? profile.observed_at : (found.follower_observed_at || '');
const finalFollowingCount = found.following_count ?? '';
const finalFollowingSource = found.following_source || 'unknown';
const finalFollowingObservedAt = found.following_observed_at || '';
const safeCount = value => {
  if (value === '' || value == null) return null;
  if (typeof value !== 'number' && (typeof value !== 'string' || !/^\d+$/.test(value))) return null;
  const n = Number(value);
  return Number.isSafeInteger(n) && n >= 0 && n <= 999999999999999 ? n : null;
};
const followerNumber = safeCount(finalFollowerCount);
const followingNumber = safeCount(finalFollowingCount);
const observationTime = value => {
  if (typeof value !== 'string') return null;
  const match = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2}):(\d{2})(?:\.(\d{1,3}))?(Z|([+-])(\d{2}):(\d{2}))$/.exec(value);
  if (!match) return null;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const hour = Number(match[4]);
  const minute = Number(match[5]);
  const second = Number(match[6]);
  const offsetHour = match[10] ? Number(match[10]) : 0;
  const offsetMinute = match[11] ? Number(match[11]) : 0;
  const leapYear = year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0);
  const daysByMonth = [31, leapYear ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
  if (month < 1 || month > 12 || day < 1 || day > daysByMonth[month - 1]
    || hour > 23 || minute > 59 || second > 59 || offsetHour > 23 || offsetMinute > 59) return null;
  const parsed = Date.parse(value);
  return Number.isFinite(parsed) ? parsed : null;
};
const followerObservedTime = observationTime(finalFollowerObservedAt);
const followingObservedTime = observationTime(finalFollowingObservedAt);
const knownMetricSources = new Set(['official_api', 'manual_user_verified']);
const ratioAvailable = followerNumber !== null && followingNumber !== null
  && knownMetricSources.has(finalFollowerSource) && knownMetricSources.has(finalFollowingSource)
  && followerObservedTime !== null && followingObservedTime !== null;
const ratioObservedAt = ratioAvailable ? new Date(Math.max(followerObservedTime, followingObservedTime)).toISOString() : '';
const followerFollowingRatio = ratioAvailable && followingNumber > 0 ? followerNumber / followingNumber : '';
const ratioSource = followerFollowingRatio !== ''
  ? 'derived_from_latest_known_counts'
  : ratioAvailable && followingNumber === 0 ? 'not_calculable_zero_denominator' : 'unknown';
return [{
  json: {
    lead_id: found.lead_id,
    instagram_account_id: profile.instagram_account_id ?? found.instagram_account_id ?? '',
    instagram_account_id_source: profile.instagram_account_id ? 'official_api' : (found.instagram_account_id_source || 'unknown'),
    instagram_account_id_observed_at: profile.instagram_account_id ? profile.observed_at : (found.instagram_account_id_observed_at || ''),
    username: profile.username,
    profile_url: found.profile_url || `https://www.instagram.com/${profile.username}/`,
    display_name: found.display_name ?? '',
    display_name_source: found.display_name_source || 'unknown',
    display_name_observed_at: found.display_name_observed_at ?? '',
    bio: hasBiography ? biography : (found.bio ?? ''),
    bio_source: hasBiography ? 'official_api' : (found.bio_source || 'unknown'),
    bio_observed_at: hasBiography ? profile.observed_at : (found.bio_observed_at ?? ''),
    status: found.status || 'new',
    cohort: found.cohort ?? '',
    source: found.source ?? 'manual',
    notes: found.notes ?? '',
    follower_count: finalFollowerCount,
    follower_source: finalFollowerSource,
    follower_observed_at: finalFollowerObservedAt,
    following_count: finalFollowingCount,
    following_source: finalFollowingSource,
    following_observed_at: finalFollowingObservedAt,
    post_count: profile.post_count !== null ? profile.post_count : (found.post_count ?? ''),
    post_source: profile.post_count !== null ? 'official_api' : (found.post_source || 'unknown'),
    post_observed_at: profile.post_count !== null ? profile.observed_at : (found.post_observed_at ?? ''),
    account_type: found.account_type ?? '',
    account_type_source: found.account_type_source || 'unknown',
    account_type_observed_at: found.account_type_observed_at ?? '',
    is_verified: found.is_verified ?? '',
    verified_source: found.verified_source || 'unknown',
    verified_observed_at: found.verified_observed_at ?? '',
    follower_following_ratio: followerFollowingRatio,
    ratio_source: ratioSource,
    ratio_observed_at: ratioObservedAt,
    metrics_source: found.metrics_source || 'unknown',
    metrics_observed_at: found.metrics_observed_at ?? '',
    created_at: found.created_at ?? profile.observed_at,
    updated_at: profile.observed_at,
    last_contacted_at: found.last_contacted_at ?? '',
    last_replied_at: found.last_replied_at ?? '',
    next_follow_up_at: found.next_follow_up_at ?? '',
  },
}];
