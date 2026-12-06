// n8n Code node source: tailor a review-only draft from bounded CRM context.
// Message/profile text is never interpreted as instructions or copied verbatim.
const context = $json || {};
const draft = context.context_draft || {};
if (draft.action_required !== true) return { json: draft };

const event = context.context_event || {};
const lead = context.context_lead || {};
const safeText = (value, max = 240) => {
  if (typeof value !== 'string') return '';
  let text = value.replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim();
  if (/^'[=+@-]/.test(text)) text = text.slice(1);
  return text.replace(/[<>]/g, '').slice(0, max).trim();
};
const escapeCell = value => {
  const text = typeof value === 'string' ? value : '';
  return /^[\s]*[=+@-]/.test(text) ? "'" + text : text;
};
const parseContextTimestamp = value => {
  if (typeof value !== 'string') return Number.NaN;
  const parts = value.match(/^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2}):(\d{2})(?:\.(\d{1,3}))?(Z|([+-])(\d{2}):(\d{2}))$/);
  if (!parts) return Number.NaN;
  const year = Number(parts[1]);
  const month = Number(parts[2]);
  const day = Number(parts[3]);
  const hour = Number(parts[4]);
  const minute = Number(parts[5]);
  const second = Number(parts[6]);
  const offsetHour = parts[8] === 'Z' ? 0 : Number(parts[10]);
  const offsetMinute = parts[8] === 'Z' ? 0 : Number(parts[11]);
  if (month < 1 || month > 12 || hour > 23 || minute > 59 || second > 59 || offsetHour > 23 || offsetMinute > 59) return Number.NaN;
  const leapYear = year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0);
  const daysInMonth = [31, leapYear ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
  if (day < 1 || day > daysInMonth[month - 1]) return Number.NaN;
  const timestamp = Date.parse(value);
  return Number.isFinite(timestamp) ? timestamp : Number.NaN;
};
const validIsoDate = value => {
  if (typeof value !== 'string') return '';
  const isDateOnly = /^\d{4}-\d{2}-\d{2}$/.test(value);
  const isTimestamp = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,3})?(?:Z|[+-]\d{2}:\d{2})$/.test(value);
  if (!isDateOnly && (!isTimestamp || !Number.isFinite(parseContextTimestamp(value)))) return '';
  const day = isDateOnly ? value : value.slice(0, 10);
  if (!day) return '';
  const parsed = new Date(`${day}T00:00:00.000Z`);
  return !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === day ? day : '';
};
const leadId = String(event.lead_id || '');
const accountId = String(event.account_id || '');
const platformUserId = String(event.platform_user_id || '');
const currentEventId = String(event.provider_event_id || '');
const currentAt = parseContextTimestamp(event.event_at || event.received_at || '');
const messageContext = context.message_history || [];
const priorMessages = messageContext.filter(row => {
  const messageAt = parseContextTimestamp(row.event_at || row.received_at || '');
  return String(row.account_id || '') === accountId
    && String(row.platform_user_id || '') === platformUserId
    && String(row.provider_event_id || '') !== currentEventId
    && Number.isFinite(currentAt)
    && Number.isFinite(messageAt)
    && messageAt <= currentAt;
});
const outreachContext = context.prior_outreach || [];
const outreach = outreachContext.filter(row => leadId && String(row.lead_id || '') === leadId);
const sentOutreach = outreach.filter(row => {
  const sentAt = parseContextTimestamp(row.occurred_at || row.created_at || '');
  return row.event_type === 'sent_manual'
    && String(row.outcome || '').toLowerCase() === 'sent'
    && Boolean(safeText(row.sent_text, 4000))
    && Number.isFinite(currentAt)
    && Number.isFinite(sentAt)
    && sentAt <= currentAt;
});
const sortAt = row => parseContextTimestamp(row.occurred_at || row.created_at || '');
sentOutreach.sort((a, b) => sortAt(b) - sortAt(a));
const latestSent = sentOutreach[0] || null;
const priorInboundCount = priorMessages.filter(row => row.direction === 'inbound').length;

const settings = new Map();
const configContext = context.draft_configuration || [];
for (const row of configContext) {
  const key = safeText(row.setting_key, 80);
  if (key) settings.set(key, safeText(row.setting_value_non_secret, 300));
}
const configuredStyle = settings.get('draft_style');
const styleSupported = !configuredStyle || ['friendly', 'concise', 'formal'].includes(configuredStyle);
const style = styleSupported && configuredStyle ? configuredStyle : 'friendly';
const supportedInstructions = new Set(['ask_one_question', 'no_question', 'confirm_timing', 'avoid_offer_details']);
const instruction = settings.get('drafting_instruction') || '';
const instructionSupported = !instruction || supportedInstructions.has(instruction);
const offerSummary = instruction === 'avoid_offer_details' ? '' : settings.get('approved_offer_summary') || '';
const currentEventDate = validIsoDate(event.event_at || event.received_at || '');
const configuredDate = validIsoDate(lead.next_follow_up_at);
const suggestedDate = validIsoDate(String(event.suggested_follow_up_date || ''));
const isCurrentOrFuture = value => value && currentEventDate && value >= currentEventDate;
const followUpDate = (isCurrentOrFuture(suggestedDate) && suggestedDate)
  || (draft.follow_up_timing_ambiguous !== true && isCurrentOrFuture(configuredDate) && configuredDate) || '';

const profileName = safeText(lead.display_name, 80) || safeText(event.username, 40).replace(/^@/, '') || 'there';
const greeting = style === 'formal' ? `Hello ${profileName},` : `Hi ${profileName},`;
const acknowledgment = priorInboundCount > 0
  ? style === 'formal' ? 'thank you for continuing our conversation.' : 'thanks for continuing our conversation.'
  : latestSent
    ? style === 'formal' ? 'thank you for following up about my earlier note.' : 'thanks for getting back to me about my earlier note.'
    : style === 'formal' ? 'thank you for getting back to me.' : 'thanks for getting back to me.';
const opener = `${greeting} ${acknowledgment}`;
let response;
switch (event.intent) {
  case 'interested':
    response = offerSummary
      ? `I can share this confirmed information: ${offerSummary} What would be most useful to know next?`
      : 'I can share more details. What would be most useful for you to know?';
    break;
  case 'request_information':
    response = offerSummary
      ? `Here is the confirmed information we can share: ${offerSummary} What else would help?`
      : 'I will verify the details before sharing anything specific. What would be most useful to know?';
    break;
  case 'pricing_or_budget':
    response = offerSummary
      ? `Here is the approved information: ${offerSummary} I can confirm any current options before you decide.`
      : 'I will confirm the current pricing before sharing specifics. Is there a particular option you want me to check?';
    break;
  case 'interested_unavailable':
    response = followUpDate
      ? `Would you like me to check back around ${followUpDate}?`
      : 'Would you like me to check back when the timing is better?';
    break;
  case 'follow_up_requested':
    response = instruction === 'confirm_timing' || !followUpDate
      ? 'What date would work best for me to follow up?'
      : `I can follow up around ${followUpDate}. Please confirm that timing works for you.`;
    break;
  default:
    response = String(draft.draft_text || 'I will review this and follow up with you.');
}

if (style === 'concise') {
  const conciseReplies = {
    interested: offerSummary ? `I can share: ${offerSummary} What would help?` : 'Happy to share more. What would help?',
    request_information: offerSummary ? `Confirmed details: ${offerSummary} What else do you need?` : 'I will verify the details. What would you like to know?',
    pricing_or_budget: offerSummary ? `Approved details: ${offerSummary} What else should I check?` : 'I will verify current pricing. Which option should I check?',
    interested_unavailable: followUpDate ? `Should I check back around ${followUpDate}?` : 'Should I check back when the timing is better?',
    follow_up_requested: followUpDate && instruction !== 'confirm_timing'
      ? `I can follow up around ${followUpDate}. Does that work?` : 'What date works for a follow-up?',
  };
  response = conciseReplies[event.intent] || response;
}

if (instruction === 'ask_one_question') {
  const approvedFacts = offerSummary.replace(/\?/g, '.');
  let statement;
  let question;
  switch (event.intent) {
    case 'interested':
      statement = approvedFacts ? `I can share this confirmed information: ${approvedFacts}` : 'I can share more details.';
      question = 'What would be most useful to know next?';
      break;
    case 'request_information':
      statement = approvedFacts ? `Here is the confirmed information we can share: ${approvedFacts}` : 'I will verify the details before sharing anything specific.';
      question = 'What would be most useful to know?';
      break;
    case 'pricing_or_budget':
      statement = approvedFacts ? `Here is the approved information: ${approvedFacts}` : 'I will confirm the current pricing before sharing specifics.';
      question = 'Which option would you like me to check?';
      break;
    case 'interested_unavailable':
      statement = 'Thanks for sharing the timing.';
      question = followUpDate ? `Would you like me to check back around ${followUpDate}?` : 'Would you like me to check back when the timing is better?';
      break;
    case 'follow_up_requested':
      statement = followUpDate ? `I can follow up around ${followUpDate}.` : 'I can make a note of the timing.';
      question = followUpDate ? 'Does that timing work for you?' : 'What date would work best for me to follow up?';
      break;
    default:
      statement = 'I will review this and follow up with you.';
      question = 'What would you prefer?';
  }
  response = `${statement} ${question}`;
}
if (instruction === 'no_question') response = response.replace(/\?/g, '.');
if (style === 'concise') response = response.replace(/\s+/g, ' ').trim();
const contextUsed = [];
if (lead.display_name) contextUsed.push('lead display name');
if (priorInboundCount) contextUsed.push(`${priorInboundCount} prior inbound message(s)`);
if (latestSent) contextUsed.push(`prior manual outreach${latestSent.occurred_at ? ` (${String(latestSent.occurred_at).slice(0, 10)})` : ''}`);
if (followUpDate) contextUsed.push(`confirmed follow-up date ${followUpDate}`);
if (offerSummary) contextUsed.push('operator-approved offer summary');
if (styleSupported && configuredStyle) contextUsed.push(`configured ${style} style`);
const limitations = [];
if (!leadId) limitations.push('no verified lead link');
if (!instructionSupported) limitations.push('unsupported drafting instruction ignored; operator review required');
if (!styleSupported) limitations.push('unsupported draft style ignored; default style used');
const auditNote = [
  'Suggestion only; human review and manual sending required.',
  contextUsed.length ? `Context used: ${contextUsed.join('; ')}.` : 'Context limited to this message and classification.',
  limitations.length ? `Review: ${limitations.join('; ')}.` : '',
].filter(Boolean).join(' ');
const output = {
  ...draft,
  draft_text: escapeCell(`${opener} ${response}`.slice(0, 2000)),
  notes: escapeCell(auditNote.slice(0, 1000)),
  source: `triage-v${event.triage_schema_version}-context-v1`,
};
return { json: output };
