const input = $json.body ?? $json;
const username = String(input.username ?? '').trim().replace(/^@+/, '').toLowerCase();
if (!/^[a-z0-9._]{1,30}$/.test(username)) throw new Error('Invalid Instagram username');
const previousUsername = String(input.previousUsername ?? '').trim().replace(/^@+/, '').toLowerCase();
if (previousUsername && !/^[a-z0-9._]{1,30}$/.test(previousUsername)) throw new Error('Invalid previous Instagram username');
const usernameChangeConfirmed = input.usernameChangeConfirmed === true;
if (previousUsername && previousUsername === username) throw new Error('Previous username must differ from the current username');
if (previousUsername && !usernameChangeConfirmed) throw new Error('Confirm that the previous and current usernames belong to the same profile');
if (!previousUsername && usernameChangeConfirmed) throw new Error('Enter the verified previous username before confirming a username change');
const clean = (value, max) => {
  const text = String(value ?? '').trim();
  if (text.length > max) throw new Error('Field too long');
  return /^[=+@-]/.test(text) ? "'" + text : text;
};
const count = value => {
  if (value == null || value === '') return '';
  const digits = typeof value === 'string' && value.length > 0 && [...value].every(c => c >= '0' && c <= '9');
  if (typeof value !== 'number' && !digits) throw new Error('Counts must be whole numbers from 0 to 999,999,999,999,999');
  const parsed = Number(value);
  if (!Number.isSafeInteger(parsed) || parsed < 0 || parsed > 999999999999999) throw new Error('Counts must be whole numbers from 0 to 999,999,999,999,999');
  return parsed;
};
const now = new Date().toISOString();
const parseIsoTimestamp = value => {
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
  const timestamp = Date.parse(value);
  return Number.isFinite(timestamp) ? new Date(timestamp).toISOString() : null;
};
const uuid = () => 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, c => {
  const random = Math.random() * 16 | 0;
  return (c === 'x' ? random : (random & 3 | 8)).toString(16);
});
const followers = count(input.followers);
const following = count(input.following);
const posts = count(input.postCount);
const displayName = clean(input.displayName, 120);
const hasMetricInput = followers !== '' || following !== '';
const hasBioInput = input.bio !== null && input.bio !== undefined;
const bio = clean(input.bio, 2200);
const instagramAccountId = String(input.instagramAccountId ?? '').trim();
if (instagramAccountId && !/^\d{5,30}$/.test(instagramAccountId)) throw new Error('Instagram account ID must be a 5-30 digit identifier');
const accountType = String(input.accountType ?? '').trim().toLowerCase();
if (accountType && !['business', 'creator', 'personal'].includes(accountType)) throw new Error('Account type must be Business, Creator, or Personal');
const isVerified = input.isVerified == null || input.isVerified === '' ? '' : input.isVerified;
if (isVerified !== '' && typeof isVerified !== 'boolean') throw new Error('Verified status must be confirmed as yes or no');
const hasUsernameChange = Boolean(previousUsername);
const hasManualProfileData = Boolean(displayName || hasBioInput || posts !== '' || instagramAccountId || accountType || isVerified !== '' || hasUsernameChange);
let profileObservedAt = '';
let suppliedProfileCapturedAt = '';
if (input.profileCapturedAt !== undefined && input.profileCapturedAt !== null && input.profileCapturedAt !== '') {
  suppliedProfileCapturedAt = parseIsoTimestamp(input.profileCapturedAt);
  if (!suppliedProfileCapturedAt) throw new Error('profileCapturedAt must be ISO-8601 with timezone and a real calendar date');
}
if (hasManualProfileData) profileObservedAt = suppliedProfileCapturedAt || now;
let capturedAt = '';
let suppliedCapturedAt = '';
if (input.capturedAt !== undefined && input.capturedAt !== null && input.capturedAt !== '') {
  suppliedCapturedAt = parseIsoTimestamp(input.capturedAt);
  if (!suppliedCapturedAt) throw new Error('capturedAt must be ISO-8601 with timezone and a real calendar date');
}
if (hasMetricInput) capturedAt = suppliedCapturedAt || now;
// Lead Intake only accepts user-confirmed metrics. API observations use the
// separate, credentialed Business Discovery workflow.
const metricSource = hasMetricInput ? 'manual_user_verified' : 'unknown';
return {
  json: {
    username,
    previous_username: previousUsername,
    username_change_confirmed: usernameChangeConfirmed,
    username_change_at: hasUsernameChange ? profileObservedAt : '',
    profile_url: `https://www.instagram.com/${username}/`,
    display_name: displayName,
    display_name_source: displayName ? 'manual_user_verified' : 'unknown',
    display_name_observed_at: displayName ? profileObservedAt : '',
    bio,
    bio_source: hasBioInput ? 'manual_user_verified' : 'unknown',
    bio_observed_at: hasBioInput ? profileObservedAt : '',
    source: 'manual',
    notes: clean(input.notes, 2000),
    cohort: clean(input.cohort, 80),
    initial_draft: clean(input.initialDraft, 4000),
    follower_count: followers,
    follower_source: followers !== '' ? metricSource : 'unknown',
    follower_observed_at: followers !== '' ? capturedAt : '',
    following_count: following,
    following_source: following !== '' ? metricSource : 'unknown',
    following_observed_at: following !== '' ? capturedAt : '',
    post_count: posts,
    post_source: posts !== '' ? 'manual_user_verified' : 'unknown',
    post_observed_at: posts !== '' ? profileObservedAt : '',
    instagram_account_id: instagramAccountId,
    instagram_account_id_source: instagramAccountId ? 'manual_user_verified' : 'unknown',
    instagram_account_id_observed_at: instagramAccountId ? profileObservedAt : '',
    account_type: accountType,
    account_type_source: accountType ? 'manual_user_verified' : 'unknown',
    account_type_observed_at: accountType ? profileObservedAt : '',
    is_verified: isVerified,
    verified_source: isVerified !== '' ? 'manual_user_verified' : 'unknown',
    verified_observed_at: isVerified !== '' ? profileObservedAt : '',
    metrics_source: metricSource,
    metrics_observed_at: capturedAt,
    updated_at: now,
    _created_at: now,
    _new_id: uuid(),
  },
};
