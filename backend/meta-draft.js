'use strict';

// Context-aware deterministic draft composition. Message/profile contents are
// treated as data; only allowlisted operator configuration changes behavior.
function safeText(value, max = 240) {
  if (typeof value !== 'string') return '';
  let text = value.replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim();
  if (/^'[=+@-]/.test(text)) text = text.slice(1);
  return text.replace(/[<>]/g, '').slice(0, max).trim();
}
function strictTimestamp(value) {
  if (typeof value !== 'string' || !/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d{1,3})?(?:Z|[+-]\d\d:\d\d)$/.test(value)) return null;
  const time = Date.parse(value);
  if (!Number.isFinite(time)) return null;
  const match = /^(\d{4})-(\d\d)-(\d\d)T(\d\d):(\d\d):(\d\d)/.exec(value);
  const [, year, month, day, hour, minute, second] = match.map(Number);
  const leap = year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0);
  const days = [31, leap ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
  if (month < 1 || month > 12 || day < 1 || day > days[month - 1] || hour > 23 || minute > 59 || second > 59) return null;
  return time;
}
function validDate(value) {
  if (typeof value !== 'string') return '';
  const dateOnly = /^\d{4}-\d\d-\d\d$/.test(value);
  if (!dateOnly && strictTimestamp(value) === null) return '';
  const day = dateOnly ? value : value.slice(0, 10);
  const date = new Date(`${day}T00:00:00.000Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === day ? day : '';
}

function buildContextDraft(draft, { event, lead = {}, messageHistory = [], priorOutreach = [], configuration = [] } = {}) {
  if (!draft || draft.action_required !== true) return draft || {};
  event = event || {};
  const leadId = String(event.lead_id || '');
  const accountId = String(event.account_id || '');
  const userId = String(event.platform_user_id || '');
  const currentId = String(event.provider_event_id || '');
  const currentAt = strictTimestamp(event.event_at || event.received_at || '');
  const priorMessages = messageHistory.filter(row => {
    const at = strictTimestamp(row.event_at || row.received_at || '');
    return String(row.account_id || '') === accountId && String(row.platform_user_id || '') === userId
      && String(row.provider_event_id || '') !== currentId && currentAt !== null && at !== null && at <= currentAt;
  });
  const sentOutreach = priorOutreach.filter(row => {
    const at = strictTimestamp(row.occurred_at || row.created_at || '');
    return leadId && String(row.lead_id || '') === leadId && row.event_type === 'sent_manual'
      && String(row.outcome || '').toLowerCase() === 'sent' && Boolean(safeText(row.sent_text, 4000))
      && currentAt !== null && at !== null && at <= currentAt;
  }).sort((a, b) => (strictTimestamp(b.occurred_at || b.created_at || '') || 0) - (strictTimestamp(a.occurred_at || a.created_at || '') || 0));
  const latestSent = sentOutreach[0] || null;
  const priorInboundCount = priorMessages.filter(row => row.direction === 'inbound').length;
  const settings = new Map();
  for (const row of configuration) {
    const key = safeText(row.setting_key, 80);
    if (key) settings.set(key, safeText(row.setting_value_non_secret, 300));
  }
  const configuredStyle = settings.get('draft_style') || '';
  const styleSupported = !configuredStyle || ['friendly', 'concise', 'formal'].includes(configuredStyle);
  const style = styleSupported && configuredStyle ? configuredStyle : 'friendly';
  const instruction = settings.get('drafting_instruction') || '';
  const instructionSupported = !instruction || ['ask_one_question', 'no_question', 'confirm_timing', 'avoid_offer_details'].includes(instruction);
  const offer = instruction === 'avoid_offer_details' ? '' : settings.get('approved_offer_summary') || '';
  const currentDate = validDate(event.event_at || event.received_at || '');
  const suggestedDate = validDate(String(event.suggested_follow_up_date || ''));
  const configuredDate = validDate(lead.next_follow_up_at || '');
  const future = date => date && currentDate && date >= currentDate;
  const followUpDate = (future(suggestedDate) && suggestedDate)
    || (draft.follow_up_timing_ambiguous !== true && future(configuredDate) && configuredDate) || '';
  const name = safeText(lead.display_name, 80) || safeText(event.username, 40).replace(/^@/, '') || 'there';
  const greeting = style === 'formal' ? `Hello ${name},` : `Hi ${name},`;
  const thanks = priorInboundCount > 0
    ? (style === 'formal' ? 'thank you for continuing our conversation.' : 'thanks for continuing our conversation.')
    : latestSent
      ? (style === 'formal' ? 'thank you for following up about my earlier note.' : 'thanks for getting back to me about my earlier note.')
      : (style === 'formal' ? 'thank you for getting back to me.' : 'thanks for getting back to me.');
  const intent = String(event.intent || '');
  let response;
  switch (intent) {
    case 'interested': response = offer ? `I can share this confirmed information: ${offer} What would be most useful to know next?` : 'I can share more details. What would be most useful for you to know?'; break;
    case 'request_information': response = offer ? `Here is the confirmed information we can share: ${offer} What else would help?` : 'I will verify the details before sharing anything specific. What would be most useful to know?'; break;
    case 'pricing_or_budget': response = offer ? `Here is the approved information: ${offer} I can confirm any current options before you decide.` : 'I will confirm the current pricing before sharing specifics. Is there a particular option you want me to check?'; break;
    case 'interested_unavailable': response = followUpDate ? `Would you like me to check back around ${followUpDate}?` : 'Would you like me to check back when the timing is better?'; break;
    case 'follow_up_requested': response = instruction === 'confirm_timing' || !followUpDate ? 'What date would work best for me to follow up?' : `I can follow up around ${followUpDate}. Please confirm that timing works for you.`; break;
    default: response = String(draft.draft_text || 'I will review this and follow up with you.');
  }
  if (style === 'concise') {
    const replies = {
      interested: offer ? `I can share: ${offer} What would help?` : 'Happy to share more. What would help?',
      request_information: offer ? `Confirmed details: ${offer} What else do you need?` : 'I will verify the details. What would you like to know?',
      pricing_or_budget: offer ? `Approved details: ${offer} What else should I check?` : 'I will verify current pricing. Which option should I check?',
      interested_unavailable: followUpDate ? `Should I check back around ${followUpDate}?` : 'Should I check back when the timing is better?',
      follow_up_requested: followUpDate && instruction !== 'confirm_timing' ? `I can follow up around ${followUpDate}. Does that work?` : 'What date works for a follow-up?',
    };
    response = replies[intent] || response;
  }
  if (instruction === 'ask_one_question') {
    const facts = offer.replace(/\?/g, '.');
    const oneQuestion = {
      interested: [facts ? `I can share this confirmed information: ${facts}` : 'I can share more details.', 'What would be most useful to know next?'],
      request_information: [facts ? `Here is the confirmed information we can share: ${facts}` : 'I will verify the details before sharing anything specific.', 'What would be most useful to know?'],
      pricing_or_budget: [facts ? `Here is the approved information: ${facts}` : 'I will confirm the current pricing before sharing specifics.', 'Which option would you like me to check?'],
      interested_unavailable: ['Thanks for sharing the timing.', followUpDate ? `Would you like me to check back around ${followUpDate}?` : 'Would you like me to check back when the timing is better?'],
      follow_up_requested: [followUpDate ? `I can follow up around ${followUpDate}.` : 'I can make a note of the timing.', followUpDate ? 'Does that timing work for you?' : 'What date would work best for me to follow up?'],
    }[intent] || ['I will review this and follow up with you.', 'What would you prefer?'];
    response = oneQuestion.join(' ');
  }
  if (instruction === 'no_question') response = response.replace(/\?/g, '.');
  if (style === 'concise') response = response.replace(/\s+/g, ' ').trim();
  const used = [];
  if (lead.display_name) used.push('lead display name');
  if (priorInboundCount) used.push(`${priorInboundCount} prior inbound message(s)`);
  if (latestSent) used.push(`prior manual outreach${latestSent.occurred_at ? ` (${String(latestSent.occurred_at).slice(0, 10)})` : ''}`);
  if (followUpDate) used.push(`confirmed follow-up date ${followUpDate}`);
  if (offer) used.push('operator-approved offer summary');
  if (styleSupported && configuredStyle) used.push(`configured ${style} style`);
  const limits = [];
  if (!leadId) limits.push('no verified lead link');
  if (!instructionSupported) limits.push('unsupported drafting instruction ignored; operator review required');
  if (!styleSupported) limits.push('unsupported draft style ignored; default style used');
  const note = [
    'Suggestion only; human review and manual sending required.',
    used.length ? `Context used: ${used.join('; ')}.` : 'Context limited to this message and classification.',
    limits.length ? `Review: ${limits.join('; ')}.` : '',
  ].filter(Boolean).join(' ');
  return { ...draft, draft_text: `${greeting} ${thanks} ${response}`.slice(0, 2000), notes: note.slice(0, 1000), source: `triage-v${event.triage_schema_version}-context-v1` };
}

module.exports = { buildContextDraft, safeText, strictTimestamp, validDate };
