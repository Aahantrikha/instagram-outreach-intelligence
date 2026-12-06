// n8n Code node source: accept only documented Business Discovery public metrics.
const request = $('Validate Request').first().json;
const response = $json.body ?? $json;
const unavailable = reason => ({
  json: { status: 'unavailable', reason, username: request.username, request_id: request.request_id },
});

if (response?.error) {
  const code = Number(response.error.code);
  return unavailable(Number.isSafeInteger(code) && code > 0 ? `meta_api_error_${code}` : 'meta_api_error');
}

const profile = response?.business_discovery;
if (!profile || typeof profile !== 'object' || Array.isArray(profile)) return unavailable('target_not_found_or_not_eligible');
if (typeof profile.username === 'string' && profile.username.toLowerCase() !== request.username) {
  return unavailable('returned_username_mismatch');
}
if (typeof profile.username !== 'string') return unavailable('returned_username_mismatch');

let instagramAccountId = null;
if (profile.id !== undefined && profile.id !== null) {
  if (typeof profile.id !== 'string' || !/^\d{5,30}$/.test(profile.id)) return unavailable('invalid_target_account_id');
  instagramAccountId = profile.id;
}

const validMetric = value => Number.isSafeInteger(value) && value >= 0 && value <= 999999999999999;
const followerCount = validMetric(profile.followers_count) ? profile.followers_count : null;
const postCount = validMetric(profile.media_count) ? profile.media_count : null;
const bio = typeof profile.biography === 'string' ? profile.biography : null;
// `biography` is Public; `name` is not and remains user-confirmed.
if (followerCount === null && postCount === null && instagramAccountId === null && bio === null) return unavailable('no_supported_fields_returned');

return {
  json: {
    status: 'ok',
    username: request.username,
    request_id: request.request_id,
    instagram_account_id: instagramAccountId,
    bio,
    follower_count: followerCount,
    post_count: postCount,
    observed_at: new Date().toISOString(),
  },
};
