// UTC reporting helpers. Inputs are rows from the canonical Sheets tabs.
const weekStart = iso => {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) throw new Error('Invalid timestamp');
  d.setUTCHours(0, 0, 0, 0);
  const day = (d.getUTCDay() + 6) % 7;
  d.setUTCDate(d.getUTCDate() - day);
  return d.toISOString().slice(0, 10);
};
const sameWeek = (value, start) => weekStart(value) === start;
function responseSeconds(message) {
  if (message.response_time_seconds === '' || message.response_time_seconds === null || message.response_time_seconds === undefined) return null;
  if (!['official_reply_to_mid', 'manual_user_verified'].includes(message.response_time_source) || !['official_reply_to_mid', 'manual_user_verified'].includes(message.linkage_source) || !message.original_outreach_id) return null;
  const value = Number(message.response_time_seconds);
  return Number.isFinite(value) && value >= 0 ? value : null;
}
function responseTimeMetrics(messages) {
  const byEvent = new Map();
  for (const message of messages) {
    if (!message.provider_event_id) continue;
    const seconds = responseSeconds(message);
    if (seconds === null) continue;
    const values = byEvent.get(message.provider_event_id) || [];
    values.push(seconds);
    byEvent.set(message.provider_event_id, values);
  }
  const eventAverages = [...byEvent.values()].map(values => values.reduce((sum, seconds) => sum + seconds, 0) / values.length);
  return { linked_responses: eventAverages.length,
    average_response_time_seconds: eventAverages.length ? eventAverages.reduce((sum, seconds) => sum + seconds, 0) / eventAverages.length : null };
}
function weekly(leads, outreach, messages, start) {
  const newLeads = new Set(leads.filter(x => x.lead_id && x.created_at && sameWeek(x.created_at, start)).map(x => x.lead_id)).size;
  const sent = new Set(outreach.filter(x => x.event_type === 'sent_manual' && x.occurred_at && sameWeek(x.occurred_at, start)).map(x => x.outreach_id).filter(Boolean)).size;
  const replies = new Set(messages.filter(x => x.direction === 'inbound' && x.event_at && sameWeek(x.event_at, start)).map(x => x.provider_event_id).filter(Boolean)).size;
  const weekSentIds = new Set(outreach.filter(x => x.event_type === 'sent_manual' && x.occurred_at && sameWeek(x.occurred_at, start)).map(x => x.outreach_id).filter(Boolean));
  const repliedOutreachIds = new Set(messages.filter(x => x.direction === 'inbound' && x.event_at && sameWeek(x.event_at, start) && ['official_reply_to_mid', 'manual_user_verified'].includes(x.linkage_source) && weekSentIds.has(x.original_outreach_id)).map(x => x.original_outreach_id));
  const qualified = new Set(leads.filter(x => x.lead_id && x.status === 'qualified' && x.created_at && sameWeek(x.created_at, start)).map(x => x.lead_id)).size;
  const converted = new Set(leads.filter(x => x.lead_id && x.status === 'converted' && x.created_at && sameWeek(x.created_at, start)).map(x => x.lead_id)).size;
  const drafts = outreach.filter(x => Boolean(String(x.draft_text || '').trim()) && x.created_at && sameWeek(x.created_at, start));
  const draftsCreated = new Set(drafts.map(x => x.outreach_id).filter(Boolean)).size;
  const draftsSent = new Set(drafts.filter(x => x.event_type === 'sent_manual' && String(x.sent_text || '').trim()).map(x => x.outreach_id).filter(Boolean)).size;
  const linkedResponses = responseTimeMetrics(messages.filter(x => x.direction === 'inbound' && x.event_at && sameWeek(x.event_at, start)));
  return { week_start: start, new_leads: newLeads, outreach_sent_manual: sent, inbound_replies: replies,
    qualified_leads: qualified, converted_leads: converted,
    reply_rate: sent ? repliedOutreachIds.size / sent : null, conversion_rate: qualified ? converted / qualified : null,
    drafts_created: draftsCreated, drafts_sent_from_weekly_cohort: draftsSent,
    draft_to_manual_send_rate: draftsCreated ? draftsSent / draftsCreated : null,
    ...linkedResponses };
}
function followerDistribution(leads) {
  const unique = new Map(leads.filter(x => x.lead_id).map(x => [x.lead_id, x]));
  const active = [...unique.values()].filter(x => String(x.status || '').trim() && !['archived', 'disqualified'].includes(x.status));
  const known = active.map(x => x.follower_count).filter(value => (typeof value === 'number' && Number.isSafeInteger(value) && value >= 0 && value <= 999999999999999) || (typeof value === 'string' && /^\d{1,15}$/.test(value))).map(Number);
  return {
    leads_with_follower_count: known.length,
    average_follower_count: known.length ? known.reduce((sum, value) => sum + value, 0) / known.length : null,
    follower_0_999: known.filter(value => value < 1000).length,
    follower_1000_9999: known.filter(value => value >= 1000 && value < 10000).length,
    follower_10000_99999: known.filter(value => value >= 10000 && value < 100000).length,
    follower_100000_plus: known.filter(value => value >= 100000).length,
    follower_count_unknown: active.length - known.length,
  };
}
function followUpPerformance(outreach, start) {
  const drafts = outreach.filter(x => Boolean(String(x.draft_text || '').trim()) && x.created_at && sameWeek(x.created_at, start));
  const draftIds = new Set(drafts.map(x => x.outreach_id).filter(Boolean));
  const sentIds = new Set(drafts.filter(x => x.event_type === 'sent_manual' && String(x.sent_text || '').trim()).map(x => x.outreach_id).filter(Boolean));
  const pending = new Set(outreach.filter(x => x.event_type === 'draft_created' && Boolean(String(x.draft_text || '').trim()) && !String(x.sent_text || '').trim()).map(x => x.outreach_id).filter(Boolean));
  return { drafts_created: draftIds.size, drafts_sent: sentIds.size, pending_drafts: pending.size,
    draft_to_manual_send_rate: draftIds.size ? sentIds.size / draftIds.size : null };
}
function inPeriod(value, start, end) {
  if (!value) return false;
  const date = new Date(value);
  const from = new Date(start);
  const to = new Date(end);
  if ([date, from, to].some(item => Number.isNaN(item.getTime()))) return false;
  const endIsDay = typeof end === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(end);
  if (endIsDay) to.setUTCDate(to.getUTCDate() + 1);
  return date >= from && (endIsDay ? date < to : date <= to);
}
function cohorts(leads, outreach, messages, periodStart, periodEnd) {
  const groups = new Map();
  for (const lead of leads) {
    if (!lead.lead_id) continue;
    const cohort = lead.cohort || 'unassigned';
    if (!groups.has(cohort)) groups.set(cohort, []);
    groups.get(cohort).push(lead);
  }
  return [...groups.entries()].map(([cohort, group]) => {
    const ids = new Set(group.map(x => x.lead_id).filter(Boolean));
    const contacted = new Set(outreach.filter(x => ids.has(x.lead_id) && x.event_type === 'sent_manual' && inPeriod(x.occurred_at, periodStart, periodEnd)).map(x => x.lead_id)).size;
    const periodSentIds = new Set(outreach.filter(x => ids.has(x.lead_id) && x.event_type === 'sent_manual' && inPeriod(x.occurred_at, periodStart, periodEnd)).map(x => x.outreach_id).filter(Boolean));
    const replied = new Set(messages.filter(x => ids.has(x.lead_id) && x.direction === 'inbound' && inPeriod(x.event_at, periodStart, periodEnd) && ['official_reply_to_mid', 'manual_user_verified'].includes(x.linkage_source) && periodSentIds.has(x.original_outreach_id)).map(x => x.lead_id)).size;
    const qualified = new Set(group.filter(x => x.lead_id && x.status === 'qualified').map(x => x.lead_id)).size;
    const converted = new Set(group.filter(x => x.lead_id && x.status === 'converted').map(x => x.lead_id)).size;
    const leadsAdded = new Set(group.filter(x => x.lead_id && inPeriod(x.created_at, periodStart, periodEnd)).map(x => x.lead_id)).size;
    const distribution = followerDistribution(group);
    const cohortDrafts = new Set(outreach.filter(x => ids.has(x.lead_id) && String(x.draft_text || '').trim() && inPeriod(x.created_at, periodStart, periodEnd)).map(x => x.outreach_id).filter(Boolean));
    const cohortDraftsSent = new Set(outreach.filter(x => ids.has(x.lead_id) && String(x.draft_text || '').trim() && String(x.sent_text || '').trim() && x.event_type === 'sent_manual' && inPeriod(x.created_at, periodStart, periodEnd)).map(x => x.outreach_id).filter(Boolean));
    const linkedResponses = responseTimeMetrics(messages.filter(x => ids.has(x.lead_id) && x.direction === 'inbound' && inPeriod(x.event_at, periodStart, periodEnd)));
    return { period_start: periodStart, period_end: periodEnd, cohort, leads_added: leadsAdded, contacted, replied, qualified, converted,
      reply_rate: contacted ? replied / contacted : null, conversion_rate: qualified ? converted / qualified : null,
      ...distribution, drafts_created_in_period: cohortDrafts.size, drafts_sent_from_period_cohort: cohortDraftsSent.size,
      draft_to_manual_send_rate: cohortDrafts.size ? cohortDraftsSent.size / cohortDrafts.size : null,
      ...linkedResponses };
  });
}
if (typeof module !== 'undefined') module.exports = { weekStart, weekly, responseTimeMetrics, followerDistribution, followUpPerformance, cohorts };
