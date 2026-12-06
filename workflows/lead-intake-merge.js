const incoming = $('Normalize Lead').first().json;
const findRows = name => $(name).all().map(item => item.json).filter(row => row && row.lead_id);
const foundRows = findRows('Find Existing Lead');
const collisionRows = findRows('Find Current Username Collision');
const usernameHistoryRows = findRows('Find Existing Username Change');
const identityConflict = message => [{ json: {
  identity_conflict: true,
  record_action: 'identity_conflict',
  username: incoming.username,
  conflict_message: message,
} }];
if (foundRows.length > 1) return identityConflict('The selected lead identity matched multiple rows. Review Leads and UsernameHistory before retrying.');
if (collisionRows.length > 1) return identityConflict('The current username matches multiple leads. Review Leads before retrying.');
const historyLeadIds = [...new Set(usernameHistoryRows.map(row => String(row.lead_id)))];
if (historyLeadIds.length > 1) return identityConflict('The username history maps this change to multiple leads. Review UsernameHistory before retrying.');
const collision = collisionRows[0] ?? {};
const requestedRename = Boolean(incoming.previous_username && incoming.previous_username !== incoming.username);
let found = foundRows[0] ?? (!requestedRename ? collision : {});
let renameAlreadyApplied = false;
if (incoming.previous_username && !incoming.username_change_confirmed) return identityConflict('Confirm the previous and current usernames belong to the same profile.');
if (requestedRename && found.lead_id && historyLeadIds.length && historyLeadIds[0] !== String(found.lead_id)) {
  return identityConflict('The username history maps this handle change to another lead. Review Leads and UsernameHistory before retrying.');
}
if (requestedRename && !found.lead_id) {
  const historyLeadId = historyLeadIds[0] ?? '';
  if (collision.lead_id && historyLeadId && historyLeadId === String(collision.lead_id)) {
    found = collision;
    renameAlreadyApplied = true;
  } else {
    return identityConflict('The verified previous username was not found. The rename may already be saved; review Leads and UsernameHistory before retrying.');
  }
}
if (requestedRename && found.lead_id && !renameAlreadyApplied && String(found.username ?? '').toLowerCase() !== incoming.previous_username) {
  return identityConflict('The verified previous username did not resolve to the selected lead. Review Leads before retrying.');
}
if (!requestedRename && found.lead_id && String(found.username ?? '').toLowerCase() !== incoming.username) {
  return identityConflict('The selected username did not resolve to the expected lead. Review Leads before retrying.');
}
if (collision.lead_id && found.lead_id && collision.lead_id !== found.lead_id) {
  return identityConflict('The current username already belongs to another lead. Review Leads before retrying.');
}
if (requestedRename && collision.lead_id && collision.lead_id !== found.lead_id) {
  return identityConflict('The current username already belongs to another lead. Review Leads before retrying.');
}
if (found.lead_id && incoming.instagram_account_id && found.instagram_account_id
  && String(incoming.instagram_account_id) !== String(found.instagram_account_id)) {
  return identityConflict('The confirmed Instagram account ID differs from the saved lead. Review the identity before retrying.');
}
const hasFollower = incoming.follower_count !== '' && incoming.follower_count != null;
const hasFollowing = incoming.following_count !== '' && incoming.following_count != null;
const hasMetric = hasFollower || hasFollowing;
const hasPostCount = incoming.post_count !== '' && incoming.post_count != null;
const hasIncomingBio = incoming.bio_source === 'manual_user_verified' && Boolean(incoming.bio_observed_at);
const finalFollowerCount = hasFollower ? incoming.follower_count : (found.follower_count ?? '');
const finalFollowerSource = hasFollower ? incoming.follower_source : (found.follower_source || 'unknown');
const finalFollowerObservedAt = hasFollower ? incoming.follower_observed_at : (found.follower_observed_at || '');
const finalFollowingCount = hasFollowing ? incoming.following_count : (found.following_count ?? '');
const finalFollowingSource = hasFollowing ? incoming.following_source : (found.following_source || 'unknown');
const finalFollowingObservedAt = hasFollowing ? incoming.following_observed_at : (found.following_observed_at || '');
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
    identity_conflict: false,
    record_action: found.lead_id ? 'updated' : 'created',
    lead_id: found.lead_id || incoming._new_id,
    username: incoming.username,
    profile_url: incoming.profile_url,
    username_changed: requestedRename && found.lead_id && !renameAlreadyApplied && String(found.username ?? '').toLowerCase() !== incoming.username,
    previous_username: requestedRename ? incoming.previous_username : '',
    username_change_at: requestedRename ? incoming.username_change_at : '',
    display_name: incoming.display_name || found.display_name || '',
    display_name_source: incoming.display_name ? incoming.display_name_source : (found.display_name_source || 'unknown'),
    display_name_observed_at: incoming.display_name ? incoming.display_name_observed_at : (found.display_name_observed_at || ''),
    bio: hasIncomingBio ? incoming.bio : (found.bio ?? ''),
    bio_source: hasIncomingBio ? incoming.bio_source : (found.bio_source || 'unknown'),
    bio_observed_at: hasIncomingBio ? incoming.bio_observed_at : (found.bio_observed_at || ''),
    status: found.status || 'new',
    cohort: incoming.cohort || found.cohort || '',
    source: found.source || incoming.source,
    notes: incoming.notes || found.notes || '',
    follower_count: finalFollowerCount,
    follower_source: finalFollowerSource,
    follower_observed_at: finalFollowerObservedAt,
    following_count: finalFollowingCount,
    following_source: finalFollowingSource,
    following_observed_at: finalFollowingObservedAt,
    post_count: hasPostCount ? incoming.post_count : (found.post_count ?? ''),
    post_source: hasPostCount ? incoming.post_source : (found.post_source || 'unknown'),
    post_observed_at: hasPostCount ? incoming.post_observed_at : (found.post_observed_at || ''),
    instagram_account_id: incoming.instagram_account_id || found.instagram_account_id || '',
    instagram_account_id_source: incoming.instagram_account_id ? incoming.instagram_account_id_source : (found.instagram_account_id_source || 'unknown'),
    instagram_account_id_observed_at: incoming.instagram_account_id ? incoming.instagram_account_id_observed_at : (found.instagram_account_id_observed_at || ''),
    account_type: incoming.account_type || found.account_type || '',
    account_type_source: incoming.account_type ? incoming.account_type_source : (found.account_type_source || 'unknown'),
    account_type_observed_at: incoming.account_type ? incoming.account_type_observed_at : (found.account_type_observed_at || ''),
    is_verified: incoming.is_verified !== '' && incoming.is_verified != null ? incoming.is_verified : (found.is_verified ?? ''),
    verified_source: incoming.is_verified !== '' && incoming.is_verified != null ? incoming.verified_source : (found.verified_source || 'unknown'),
    verified_observed_at: incoming.is_verified !== '' && incoming.is_verified != null ? incoming.verified_observed_at : (found.verified_observed_at || ''),
    follower_following_ratio: followerFollowingRatio,
    ratio_source: ratioSource,
    ratio_observed_at: ratioObservedAt,
    metrics_source: hasMetric ? incoming.metrics_source : (found.metrics_source || 'unknown'),
    metrics_observed_at: hasMetric ? incoming.metrics_observed_at : (found.metrics_observed_at || ''),
    created_at: found.created_at || incoming._created_at,
    updated_at: incoming.updated_at,
    last_contacted_at: found.last_contacted_at || '',
    last_replied_at: found.last_replied_at || '',
    next_follow_up_at: found.next_follow_up_at || '',
  },
}];
