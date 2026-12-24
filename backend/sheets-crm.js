'use strict';

// Single-user Sheets CRM writes. The caller serializes saveLead operations;
// every mutation is committed in one Sheets values:batchUpdate request.
const fs = require('node:fs');
const path = require('node:path');
const { randomUUID, createHash } = require('node:crypto');
const { escapeCell } = require('../extension/crm-store.js');

const SCHEMAS = Object.freeze({
  Leads: readHeaders('Leads.csv'),
  MetricHistory: readHeaders('MetricHistory.csv'),
  EnrichmentHistory: readHeaders('EnrichmentHistory.csv'),
  UsernameHistory: readHeaders('UsernameHistory.csv'),
  OutreachHistory: readHeaders('OutreachHistory.csv'),
  MessageEvents: readHeaders('MessageEvents.csv'),
  MessageReceipts: readHeaders('MessageReceipts.csv'),
  IdentityMap: readHeaders('IdentityMap.csv'),
  Configuration: readHeaders('Configuration.csv'),
});

function readHeaders(file) {
  return fs.readFileSync(path.join(__dirname, '..', 'docs', file), 'utf8').trim().split(/\r?\n/, 1)[0].split(',');
}
function columnName(number) {
  let result = '';
  for (let n = number; n > 0; n = Math.floor((n - 1) / 26)) result = String.fromCharCode(65 + ((n - 1) % 26)) + result;
  return result;
}
function rowToObject(headers, values = []) {
  return Object.fromEntries(headers.map((header, index) => [header, values[index] ?? '']));
}
function objectToRow(headers, record) {
  return headers.map(header => {
    const value = record[header] ?? '';
    return typeof value === 'string' ? escapeCell(value) : value;
  });
}
function cleanText(value, limit, field) {
  if (value == null) return '';
  if (typeof value !== 'string' && typeof value !== 'number' && typeof value !== 'boolean') throw new Error(`${field} must be text`);
  const result = String(value).trim();
  if (result.length > limit) throw new Error(`${field} is too long`);
  return result;
}
function countValue(value, field) {
  if (value == null || value === '') return '';
  if (!(typeof value === 'number' || (typeof value === 'string' && /^\d{1,15}$/.test(value)))) throw new Error(`${field} must be a whole number from 0 to 999,999,999,999,999`);
  const count = Number(value);
  if (!Number.isSafeInteger(count) || count < 0 || count > 999999999999999) throw new Error(`${field} must be a whole number from 0 to 999,999,999,999,999`);
  return count;
}
function validTimestamp(value, field, fallback) {
  if (value == null || value === '') return fallback;
  const match = typeof value === 'string' && /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2}):(\d{2})(?:\.(\d{1,3}))?(Z|([+-])(\d{2}):(\d{2}))$/.exec(value);
  if (!match) throw new Error(`${field} must be an ISO-8601 timestamp with timezone`);
  const [year, month, day, hour, minute, second] = match.slice(1, 7).map(Number);
  const isLeapYear = year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0);
  const daysInMonth = [31, isLeapYear ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
  const offsetHour = match[10] ? Number(match[10]) : 0;
  const offsetMinute = match[11] ? Number(match[11]) : 0;
  if (month < 1 || month > 12 || day < 1 || day > daysInMonth[month - 1] || hour > 23 || minute > 59 || second > 59
    || offsetHour > 23 || offsetMinute > 59 || !Number.isFinite(Date.parse(value))) {
    throw new Error(`${field} must be an ISO-8601 timestamp with timezone`);
  }
  return new Date(value).toISOString();
}
function createSheetsCRM(sheets, { now = () => new Date().toISOString(), id = randomUUID, fetchImpl = globalThis.fetch, metaAccessToken = '', graphVersion = 'v27.0' } = {}) {
  if (!sheets || typeof sheets.batchGetValues !== 'function' || typeof sheets.batchWriteValues !== 'function') throw new Error('Google Sheets client is required');

  async function readTabs() {
    // Read full lead rows for preservation, but only opaque keys/identity data
    // from event-history tabs. Do not pull message or sent-text fields into RAM.
    const ranges = [
      `'Leads'!A1:${columnName(SCHEMAS.Leads.length)}`,
      "'MetricHistory'!A:A",
      "'UsernameHistory'!A:H",
      "'OutreachHistory'!A:A",
      "'EnrichmentHistory'!A:H",
    ];
    const values = await sheets.batchGetValues(ranges);
    const rows = (index, schema) => (values[index] || []).slice(1).map((row, position) => ({ ...rowToObject(schema, row), _sheetRow: position + 2 }))
      .filter(row => Object.entries(row).some(([key, value]) => key !== '_sheetRow' && value !== ''));
    const keyRows = index => (values[index] || []).slice(1).map((row, position) => ({ [index === 1 ? 'metric_observation_id' : 'outreach_id']: row[0] ?? '', _sheetRow: position + 2 }))
      .filter(row => Object.values(row)[0] !== '');
    return {
      Leads: rows(0, SCHEMAS.Leads),
      MetricHistory: keyRows(1),
      UsernameHistory: rows(2, SCHEMAS.UsernameHistory),
      OutreachHistory: keyRows(3),
      EnrichmentHistory: rows(4, SCHEMAS.EnrichmentHistory),
    };
  }

  async function readMutationIndex() {
    // Keep fresh reads for every write, but scan only the fields needed to
    // identify rows. Fetch full profile fields only for the one matched lead.
    const values = await sheets.batchGetValues([
      "'Leads'!A:B",
      "'MetricHistory'!A:A",
      "'UsernameHistory'!A:D",
      "'OutreachHistory'!A:A",
      "'EnrichmentHistory'!A:F",
    ]);
    const leadRows = (values[0] || []).slice(1).map((row, position) => ({
      lead_id: row[0] ?? '', username: row[1] ?? '', _sheetRow: position + 2,
    })).filter(row => row.lead_id !== '' || row.username !== '');
    const keyRows = (index, key) => (values[index] || []).slice(1).map((row, position) => ({
      [key]: row[0] ?? '', _sheetRow: position + 2,
    })).filter(row => row[key] !== '');
    const partialRows = (index, schema) => (values[index] || []).slice(1).map((row, position) => ({
      ...rowToObject(schema, row), _sheetRow: position + 2,
    })).filter(row => Object.entries(row).some(([key, value]) => key !== '_sheetRow' && value !== ''));
    return {
      Leads: leadRows,
      MetricHistory: keyRows(1, 'metric_observation_id'),
      UsernameHistory: partialRows(2, SCHEMAS.UsernameHistory),
      OutreachHistory: keyRows(3, 'outreach_id'),
      EnrichmentHistory: partialRows(4, SCHEMAS.EnrichmentHistory),
    };
  }

  async function readLeadRow(rowNumber) {
    const values = await sheets.batchGetValues([`'Leads'!A${rowNumber}:${columnName(SCHEMAS.Leads.length)}${rowNumber}`]);
    const row = values[0]?.[0];
    if (!row || row.length === 0) throw new Error('Identity conflict: the selected lead row is empty; refresh the Sheet and retry');
    return { ...rowToObject(SCHEMAS.Leads, row), _sheetRow: rowNumber };
  }

  async function checkConnection() {
    const range = `'Leads'!A1:${columnName(SCHEMAS.Leads.length)}1`;
    const values = await sheets.batchGetValues([range]);
    const headers = values[0]?.[0] || [];
    if (SCHEMAS.Leads.some((header, index) => headers[index] !== header)) {
      throw new Error('The configured Google Sheet does not have the expected Leads header');
    }
    return { ok: true, tab: 'Leads', headersVerified: SCHEMAS.Leads.length };
  }

  async function saveLead(input) {
    if (!input || typeof input !== 'object' || Array.isArray(input)) throw new Error('Lead details are required');
    const timestamp = now();
    const username = cleanText(input.username, 30, 'Username').replace(/^@+/, '').toLowerCase();
    if (!/^[a-z0-9._]{1,30}$/.test(username)) throw new Error('Invalid Instagram username');
    const previous = cleanText(input.previousUsername, 30, 'Previous username').replace(/^@+/, '').toLowerCase();
    const confirmed = input.usernameChangeConfirmed === true;
    if (previous && !/^[a-z0-9._]{1,30}$/.test(previous)) throw new Error('Invalid previous Instagram username');
    if (previous === username && previous) throw new Error('Previous username must differ from the current username');
    if (previous && !confirmed) throw new Error('Confirm that the previous and current usernames belong to the same profile');
    if (!previous && confirmed) throw new Error('Enter the previous username before confirming a username change');

    const followers = countValue(input.followers, 'Follower count');
    const following = countValue(input.following, 'Following count');
    const posts = countValue(input.postCount, 'Post count');
    const displayName = cleanText(input.displayName, 120, 'Display name');
    const notes = cleanText(input.notes, 2000, 'Notes');
    const cohort = cleanText(input.cohort, 80, 'Cohort');
    const draft = cleanText(input.initialDraft, 4000, 'Initial draft');
    const bio = input.bio == null ? null : cleanText(input.bio, 2200, 'Biography');
    const accountId = cleanText(input.instagramAccountId, 50, 'Instagram account ID');
    if (accountId && !/^\d{1,50}$/.test(accountId)) throw new Error('Instagram account ID must contain only digits');
    const accountType = cleanText(input.accountType, 20, 'Account type').toLowerCase();
    if (accountType && !['business', 'creator', 'personal'].includes(accountType)) throw new Error('Invalid account type');
    let isVerified = input.isVerified == null || input.isVerified === '' ? '' : input.isVerified;
    if (isVerified !== '' && typeof isVerified !== 'boolean') throw new Error('Verified status must be true, false, or unknown');
    const capturedAt = validTimestamp(input.capturedAt, 'capturedAt', timestamp);
    const profileAt = validTimestamp(input.profileCapturedAt, 'profileCapturedAt', timestamp);
    const tables = await readMutationIndex();
    const leads = tables.Leads;
    const histories = tables.UsernameHistory;
    const currentMatches = leads.filter(row => String(row.username).toLowerCase() === username);
    const oldMatches = previous ? leads.filter(row => String(row.username).toLowerCase() === previous) : [];
    const historyMatches = previous ? histories.filter(row => String(row.previous_username).toLowerCase() === previous && String(row.current_username).toLowerCase() === username) : [];
    if (currentMatches.length > 1 || oldMatches.length > 1) throw new Error('Identity conflict: multiple lead rows match; review the Leads tab before retrying');
    let existing = currentMatches[0] || oldMatches[0] || null;
    if (previous && !existing) {
      const historyLeadIds = [...new Set(historyMatches.map(row => String(row.lead_id)))];
      if (currentMatches[0] && historyLeadIds.length === 1 && historyLeadIds[0] === String(currentMatches[0].lead_id)) existing = currentMatches[0];
      else throw new Error('Identity conflict: the verified previous username was not found; review Leads and UsernameHistory');
    }
    if (previous && existing && String(existing.username).toLowerCase() !== previous && String(existing.username).toLowerCase() !== username) throw new Error('Identity conflict: previous username does not match the selected lead');
    if (previous && existing && String(existing.username).toLowerCase() === username
      && String(existing.username).toLowerCase() !== previous
      && !historyMatches.some(row => String(row.lead_id) === String(existing.lead_id))) {
      throw new Error('Identity conflict: current username is already assigned without matching verified history');
    }
    if (previous && historyMatches.some(row => String(row.lead_id) !== String(existing?.lead_id))) throw new Error('Identity conflict: username history points to another lead');
    const old = existing ? await readLeadRow(existing._sheetRow) : {};
    if (existing && String(old.lead_id) !== String(existing.lead_id)) throw new Error('Identity conflict: the selected lead changed while saving; refresh and retry');
    if (existing && accountId && old.instagram_account_id && String(accountId) !== String(old.instagram_account_id)) {
      throw new Error('Identity conflict: confirmed Instagram account ID differs from the saved lead');
    }
    const leadId = old.lead_id || id();
    const lead = {
      ...old,
      lead_id: leadId,
      username,
      profile_url: `https://www.instagram.com/${username}/`,
      display_name: displayName || old.display_name || '',
      display_name_source: displayName ? 'manual_user_verified' : old.display_name_source || 'unknown',
      display_name_observed_at: displayName ? profileAt : old.display_name_observed_at || '',
      bio: bio === null ? old.bio || '' : bio,
      bio_source: bio === null ? old.bio_source || 'unknown' : 'manual_user_verified',
      bio_observed_at: bio === null ? old.bio_observed_at || '' : profileAt,
      status: old.status || 'new', cohort: cohort || old.cohort || '', source: old.source || 'manual', notes: notes || old.notes || '',
      follower_count: followers === '' ? old.follower_count || '' : followers,
      follower_source: followers === '' ? old.follower_source || 'unknown' : 'manual_user_verified',
      follower_observed_at: followers === '' ? old.follower_observed_at || '' : capturedAt,
      following_count: following === '' ? old.following_count || '' : following,
      following_source: following === '' ? old.following_source || 'unknown' : 'manual_user_verified',
      following_observed_at: following === '' ? old.following_observed_at || '' : capturedAt,
      metrics_source: followers === '' && following === '' ? old.metrics_source || 'unknown' : 'manual_user_verified',
      metrics_observed_at: followers === '' && following === '' ? old.metrics_observed_at || '' : capturedAt,
      post_count: posts === '' ? old.post_count || '' : posts,
      post_source: posts === '' ? old.post_source || 'unknown' : 'manual_user_verified',
      post_observed_at: posts === '' ? old.post_observed_at || '' : profileAt,
      instagram_account_id: accountId || old.instagram_account_id || '',
      instagram_account_id_source: accountId ? 'manual_user_verified' : old.instagram_account_id_source || 'unknown',
      instagram_account_id_observed_at: accountId ? profileAt : old.instagram_account_id_observed_at || '',
      account_type: accountType || old.account_type || '',
      account_type_source: accountType ? 'manual_user_verified' : old.account_type_source || 'unknown',
      account_type_observed_at: accountType ? profileAt : old.account_type_observed_at || '',
      is_verified: isVerified === '' ? old.is_verified ?? '' : isVerified,
      verified_source: isVerified === '' ? old.verified_source || 'unknown' : 'manual_user_verified',
      verified_observed_at: isVerified === '' ? old.verified_observed_at || '' : profileAt,
      created_at: old.created_at || timestamp,
      updated_at: timestamp,
    };
    const fc = Number(lead.follower_count), fg = Number(lead.following_count);
    const allowedMetricSources = new Set(['official_api', 'manual_user_verified']);
    const hasRatio = lead.follower_count !== '' && lead.following_count !== '' && Number.isSafeInteger(fc) && Number.isSafeInteger(fg)
      && allowedMetricSources.has(lead.follower_source) && allowedMetricSources.has(lead.following_source);
    lead.follower_following_ratio = hasRatio && fg > 0 ? fc / fg : '';
    lead.ratio_source = hasRatio ? (fg === 0 ? 'not_calculable_zero_denominator' : 'derived_from_latest_known_counts') : 'unknown';
    lead.ratio_observed_at = hasRatio ? [lead.follower_observed_at, lead.following_observed_at].sort().at(-1) : '';
    const writes = [];
    const nextRow = (table, list) => Math.max(1, ...list.map(row => row._sheetRow || 1)) + 1;
    const leadIndex = old.lead_id ? leads.findIndex(row => row.lead_id === old.lead_id) : -1;
    const leadRowNumber = leadIndex >= 0 ? leads[leadIndex]._sheetRow : nextRow('Leads', leads);

    const addMetric = (metricName, value, observedAt, source) => {
      if (value === '' || !observedAt || source === 'unknown') return;
      const key = `${leadId}|${metricName}|${observedAt}|${source}`;
      if (tables.MetricHistory.some(row => row.metric_observation_id === key)) return;
      const metric = { metric_observation_id: key, lead_id: leadId, username, observed_at: observedAt, metric_name: metricName, metric_value: value, source, source_reference: '', verified_by: '', created_at: timestamp };
      const rowNumber = nextRow('MetricHistory', tables.MetricHistory) + writes.filter(write => write.range.startsWith("'MetricHistory'")).length;
      writes.push({ range: `'MetricHistory'!A${rowNumber}:${columnName(SCHEMAS.MetricHistory.length)}${rowNumber}`, values: [objectToRow(SCHEMAS.MetricHistory, metric)] });
    };
    addMetric('followers', followers, followers === '' ? '' : capturedAt, 'manual_user_verified');
    addMetric('following', following, following === '' ? '' : capturedAt, 'manual_user_verified');
    addMetric('posts', posts, posts === '' ? '' : profileAt, 'manual_user_verified');
    if (lead.follower_following_ratio !== '') addMetric('follower_following_ratio', lead.follower_following_ratio, lead.ratio_observed_at, lead.ratio_source);

    if (previous && String(old.username).toLowerCase() !== username) {
      const changeId = `${leadId}|${previous}|${username}|${profileAt}`;
      if (!histories.some(row => row.username_change_id === changeId)) {
        const history = { username_change_id: changeId, lead_id: leadId, previous_username: previous, current_username: username, changed_at: profileAt, source: 'manual_user_verified', confirmed_by: '', created_at: timestamp };
        const rowNumber = nextRow('UsernameHistory', histories);
        writes.push({ range: `'UsernameHistory'!A${rowNumber}:H${rowNumber}`, values: [objectToRow(SCHEMAS.UsernameHistory, history)] });
      }
    }
    if (draft) {
      const draftId = `${leadId}|initial_draft`;
      const outreach = tables.OutreachHistory.find(row => row.outreach_id === draftId);
      if (!outreach) {
        const row = { outreach_id: draftId, lead_id: leadId, username, occurred_at: timestamp, event_type: 'draft_created', channel: 'instagram', draft_text: draft, sent_text: '', approval_at: '', approval_by: '', outcome: 'draft', source: 'manual', notes: '', created_at: timestamp, contact_key: draftId };
        const rowNumber = nextRow('OutreachHistory', tables.OutreachHistory);
        writes.push({ range: `'OutreachHistory'!A${rowNumber}:${columnName(SCHEMAS.OutreachHistory.length)}${rowNumber}`, values: [objectToRow(SCHEMAS.OutreachHistory, row)] });
      }
    }
    const leadHeaders = SCHEMAS.Leads;
    writes.push({ range: `'Leads'!A${leadRowNumber}:${columnName(leadHeaders.length)}${leadRowNumber}`, values: [objectToRow(leadHeaders, lead)] });
    await sheets.batchWriteValues(writes);
    return { ok: true, action: existing ? 'updated' : 'created', leadId };
  }

  async function recordOutreach(input) {
    if (!input || typeof input !== 'object' || Array.isArray(input)) throw new Error('Outreach details are required');
    const username = cleanText(input.username, 30, 'Username').replace(/^@+/, '').toLowerCase();
    if (!/^[a-z0-9._]{1,30}$/.test(username)) throw new Error('Invalid Instagram username');
    const eventType = cleanText(input.eventType, 20, 'Event type');
    if (!['sent_manual', 'call_note', 'other'].includes(eventType)) throw new Error('Invalid outreach event type');
    const channel = cleanText(input.channel, 30, 'Channel').toLowerCase();
    if (!['instagram', 'email', 'phone', 'other'].includes(channel)) throw new Error('Invalid outreach channel');
    const sentText = cleanText(input.sentText, 4000, 'Sent text');
    const notes = cleanText(input.notes, 2000, 'Outreach notes');
    if (eventType === 'sent_manual' && !sentText) throw new Error('Sent text is required when recording a manual send');
    if (eventType !== 'sent_manual' && !notes) throw new Error('Outreach notes are required for call notes and other events');
    const useInitialDraft = input.useInitialDraft === true;
    if (useInitialDraft && eventType !== 'sent_manual') throw new Error('Only a manual send can be linked to the saved initial draft');
    const outcome = cleanText(input.outcome, 120, 'Outcome');
    if (input.occurredAt == null || input.occurredAt === '') throw new Error('Outreach timestamp is required for retry-safe logging');
    const occurredAt = validTimestamp(input.occurredAt, 'occurredAt', '');
    const tables = await readMutationIndex();
    const matches = tables.Leads.filter(row => String(row.username || '').replace(/^@+/, '').toLowerCase() === username);
    if (matches.length > 1) throw new Error('Identity conflict: multiple lead rows match; review the Leads tab before retrying');
    if (!matches.length || !matches[0].lead_id) throw new Error('Lead not found; save the lead before recording outreach');
    const existingLead = await readLeadRow(matches[0]._sheetRow);
    if (String(existingLead.lead_id) !== String(matches[0].lead_id)) throw new Error('Identity conflict: the selected lead changed while logging outreach; refresh and retry');
    const leadId = String(existingLead.lead_id);
    const normalized = { leadId, username, eventType, channel, sentText, notes, outcome, occurredAt };
    let outreachId = `manual-${createHash('sha256').update(JSON.stringify(normalized)).digest('hex').slice(0, 32)}`;
    let outreachRow = 0;
    let existingDraft = null;
    if (useInitialDraft) {
      outreachId = `${leadId}|initial_draft`;
      const draftPointer = tables.OutreachHistory.find(row => row.outreach_id === outreachId);
      if (!draftPointer) throw new Error('No saved initial draft exists for this lead');
      outreachRow = draftPointer._sheetRow;
      const values = await sheets.batchGetValues([`'OutreachHistory'!A${outreachRow}:${columnName(SCHEMAS.OutreachHistory.length)}${outreachRow}`]);
      existingDraft = rowToObject(SCHEMAS.OutreachHistory, values[0]?.[0] || []);
      if (String(existingDraft.lead_id) !== leadId) throw new Error('Identity conflict: saved draft belongs to another lead');
      if (existingDraft.event_type === 'sent_manual') return { ok: true, action: 'duplicate', leadId, outreachId };
      if (existingDraft.event_type !== 'draft_created') throw new Error('Saved initial draft is no longer available to mark as sent');
    } else if (tables.OutreachHistory.some(row => row.outreach_id === outreachId)) {
      return { ok: true, action: 'duplicate', leadId, outreachId };
    }

    const timestamp = now();
    const record = existingDraft ? {
      ...existingDraft, occurred_at: occurredAt, event_type: eventType, channel,
      sent_text: sentText, outcome: outcome || 'sent', source: 'manual', notes,
    } : {
      outreach_id: outreachId, lead_id: leadId, username, occurred_at: occurredAt,
      event_type: eventType, channel, draft_text: '', sent_text: eventType === 'sent_manual' ? sentText : '',
      approval_at: '', approval_by: '', outcome: outcome || (eventType === 'sent_manual' ? 'sent' : eventType),
      source: 'manual', notes, created_at: timestamp, contact_key: '', provider_message_id: '', account_id: '', platform_user_id: '',
    };
    if (!useInitialDraft) outreachRow = Math.max(1, ...tables.OutreachHistory.map(row => row._sheetRow || 1)) + 1;
    const writes = [{ range: `'OutreachHistory'!A${outreachRow}:${columnName(SCHEMAS.OutreachHistory.length)}${outreachRow}`, values: [objectToRow(SCHEMAS.OutreachHistory, record)] }];
    if (eventType === 'sent_manual') {
      const leadHeaders = SCHEMAS.Leads;
      const previousContactAt = Date.parse(String(existingLead.last_contacted_at || ''));
      const occurredAtMs = Date.parse(occurredAt);
      const mostRecentContactAt = Number.isFinite(previousContactAt) && previousContactAt > occurredAtMs
        ? existingLead.last_contacted_at : occurredAt;
      const lead = { ...existingLead, last_contacted_at: mostRecentContactAt, updated_at: timestamp };
      if (!lead.status || lead.status === 'new') lead.status = 'contacted';
      const leadRow = existingLead._sheetRow;
      writes.push({ range: `'Leads'!A${leadRow}:${columnName(leadHeaders.length)}${leadRow}`, values: [objectToRow(leadHeaders, lead)] });
    }
    await sheets.batchWriteValues(writes);
    return { ok: true, action: 'created', leadId, outreachId };
  }

  async function enrichProfile(input) {
    const username = cleanText(input?.username, 30, 'Username').replace(/^@+/, '').toLowerCase();
    if (!/^[a-z0-9._]{1,30}$/.test(username)) throw new Error('Invalid Instagram username');
    const accountId = cleanText(input?.callerInstagramAccountId, 30, 'Caller Instagram account ID');
    if (!/^\d{5,30}$/.test(accountId)) throw new Error('Caller Instagram account ID must be 5 to 30 digits');
    const requestId = cleanText(input?.requestId, 100, 'Request ID');
    if (!/^[A-Za-z0-9_-]{16,100}$/.test(requestId)) throw new Error('Request ID must be a stable 16 to 100 character idempotency key');
    if (!metaAccessToken || typeof fetchImpl !== 'function') throw new Error('Meta Business Discovery is not configured');
    if (!/^v\d+\.0$/.test(graphVersion)) throw new Error('Invalid Meta Graph API version');
    const tables = await readMutationIndex();
    const matches = tables.Leads.filter(row => String(row.username || '').replace(/^@+/, '').toLowerCase() === username);
    if (matches.length > 1) return { status: 'identity_conflict', reason: 'multiple_leads_for_username', username, requestId, matchCount: matches.length };
    if (!matches.length) return { status: 'lead_not_found', username, requestId };
    if (!matches[0].lead_id) return { status: 'identity_conflict', reason: 'lead_missing_stable_id', username, requestId };
    const selectedLead = await readLeadRow(matches[0]._sheetRow);
    if (String(selectedLead.lead_id) !== String(matches[0].lead_id)) return { status: 'identity_conflict', reason: 'lead_changed_during_lookup', username, requestId };
    const enrichmentKey = `${selectedLead.lead_id}|${requestId}`;
    const previousEnrichment = tables.EnrichmentHistory.find(row => row.enrichment_request_id === enrichmentKey);
    if (previousEnrichment) {
      return { status: previousEnrichment.status || 'updated', username, requestId, leadId: selectedLead.lead_id, observedAt: previousEnrichment.completed_at || '' };
    }
    const url = new URL(`https://graph.facebook.com/${graphVersion}/${encodeURIComponent(accountId)}`);
    url.searchParams.set('fields', `business_discovery.username(${username}){id,username,biography,followers_count,media_count}`);
    const response = await fetchImpl(url, { headers: { Authorization: `Bearer ${metaAccessToken}`, Accept: 'application/json' }, signal: AbortSignal.timeout(15000) });
    let body;
    try { body = await response.json(); } catch { throw new Error('Meta Business Discovery returned invalid JSON'); }
    if (!response.ok || body?.error) {
      const code = Number(body?.error?.code);
      return { status: 'unavailable', reason: Number.isSafeInteger(code) && code > 0 ? `meta_api_error_${code}` : 'meta_api_error', username, requestId };
    }
    const profile = body?.business_discovery;
    if (!profile || typeof profile !== 'object' || Array.isArray(profile)) return { status: 'unavailable', reason: 'target_not_found_or_not_eligible', username, requestId };
    if (typeof profile.username !== 'string' || profile.username.toLowerCase() !== username) return { status: 'unavailable', reason: 'returned_username_mismatch', username, requestId };
    if (profile.id != null && (typeof profile.id !== 'string' || !/^\d{5,30}$/.test(profile.id))) return { status: 'unavailable', reason: 'invalid_target_account_id', username, requestId };
    const validMetric = value => Number.isSafeInteger(value) && value >= 0 && value <= 999999999999999;
    const followerCount = validMetric(profile.followers_count) ? profile.followers_count : null;
    const postCount = validMetric(profile.media_count) ? profile.media_count : null;
    const bio = typeof profile.biography === 'string' ? profile.biography.slice(0, 2200) : null;
    if (followerCount === null && postCount === null && profile.id == null && bio === null) return { status: 'unavailable', reason: 'no_supported_fields_returned', username, requestId };
    const observedAt = now();
    const lead = { ...selectedLead, updated_at: observedAt };
    const apply = (value, name, sourceField, timeField) => {
      if (value === null) return;
      lead[name] = value;
      lead[sourceField] = 'official_api';
      lead[timeField] = observedAt;
    };
    if (profile.id != null) apply(profile.id, 'instagram_account_id', 'instagram_account_id_source', 'instagram_account_id_observed_at');
    if (bio !== null) apply(bio, 'bio', 'bio_source', 'bio_observed_at');
    apply(followerCount, 'follower_count', 'follower_source', 'follower_observed_at');
    apply(postCount, 'post_count', 'post_source', 'post_observed_at');
    const followers = Number(lead.follower_count), following = Number(lead.following_count);
    const known = new Set(['official_api', 'manual_user_verified']);
    const ratioAvailable = lead.follower_count !== '' && lead.following_count !== '' && Number.isSafeInteger(followers) && Number.isSafeInteger(following)
      && known.has(lead.follower_source) && known.has(lead.following_source)
      && validTimestamp(lead.follower_observed_at, 'follower timestamp', '') && validTimestamp(lead.following_observed_at, 'following timestamp', '');
    lead.follower_following_ratio = ratioAvailable && following > 0 ? followers / following : '';
    lead.ratio_source = ratioAvailable ? (following === 0 ? 'not_calculable_zero_denominator' : 'derived_from_latest_known_counts') : 'unknown';
    lead.ratio_observed_at = ratioAvailable ? [lead.follower_observed_at, lead.following_observed_at].sort().at(-1) : '';
    const writes = [];
    const leadRow = selectedLead._sheetRow;
    for (const [metric, value] of [['followers', followerCount], ['posts', postCount]]) {
      if (value === null) continue;
      const key = `${lead.lead_id}|${metric}|${requestId}`;
      if (tables.MetricHistory.some(row => row.metric_observation_id === key)) continue;
      const record = { metric_observation_id: key, lead_id: lead.lead_id, username, observed_at: observedAt, metric_name: metric === 'posts' ? 'posts' : metric, metric_value: value, source: 'official_api', source_reference: `business_discovery_request:${requestId}`, verified_by: '', created_at: observedAt };
      const rowNumber = Math.max(1, ...tables.MetricHistory.map(row => row._sheetRow || 1)) + 1 + writes.filter(write => write.range.startsWith("'MetricHistory'")).length;
      writes.push({ range: `'MetricHistory'!A${rowNumber}:${columnName(SCHEMAS.MetricHistory.length)}${rowNumber}`, values: [objectToRow(SCHEMAS.MetricHistory, record)] });
    }
    const enrichmentRow = Math.max(1, ...tables.EnrichmentHistory.map(row => row._sheetRow || 1)) + 1;
    const enrichment = {
      enrichment_request_id: enrichmentKey, lead_id: lead.lead_id, username,
      caller_instagram_account_id: accountId, completed_at: observedAt, status: 'updated',
      returned_fields_json: JSON.stringify(['username', ...[
        ['id', profile.id != null], ['biography', bio !== null], ['followers_count', followerCount !== null], ['media_count', postCount !== null],
      ].filter(([, returned]) => returned).map(([field]) => field)]), source: 'official_api',
    };
    writes.push({ range: `'EnrichmentHistory'!A${enrichmentRow}:H${enrichmentRow}`, values: [objectToRow(SCHEMAS.EnrichmentHistory, enrichment)] });
    writes.push({ range: `'Leads'!A${leadRow}:${columnName(SCHEMAS.Leads.length)}${leadRow}`, values: [objectToRow(SCHEMAS.Leads, lead)] });
    await sheets.batchWriteValues(writes);
    return { status: 'updated', username, requestId, leadId: lead.lead_id, observedAt };
  }

  return { saveLead, recordOutreach, enrichProfile, readTabs, checkConnection };
}

module.exports = { SCHEMAS, columnName, rowToObject, objectToRow, createSheetsCRM, validTimestamp };
