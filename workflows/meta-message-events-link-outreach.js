// n8n Code node source: link an inbound reply only to an exact verified sent MID.
const event = $('Attach Lead Identity').item.json;
const candidate = $input.item?.json ?? {};
const replyId = String(event.reply_to_message_id || '');
const exact = event.direction === 'inbound'
  && replyId !== ''
  && String(candidate.provider_message_id || '') === replyId
  && String(candidate.outreach_id || '') !== ''
  && String(candidate.lead_id || '') === String(event.lead_id || '')
  && String(candidate.account_id || '') === String(event.account_id || '')
  && String(candidate.platform_user_id || '') === String(event.platform_user_id || '')
  && String(candidate.event_type || '') === 'sent_manual'
  && String(candidate.outcome || '') === 'sent'
  && String(candidate.sent_text || '') !== '';

const parseTime = value => {
  if (typeof value !== 'string') return null;
  const parts = value.match(/^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2}):(\d{2})(?:\.(\d{1,3}))?(Z|([+-])(\d{2}):(\d{2}))$/);
  if (!parts) return null;
  const year = Number(parts[1]);
  const month = Number(parts[2]);
  const day = Number(parts[3]);
  const hour = Number(parts[4]);
  const minute = Number(parts[5]);
  const second = Number(parts[6]);
  const offsetHour = parts[8] === 'Z' ? 0 : Number(parts[10]);
  const offsetMinute = parts[8] === 'Z' ? 0 : Number(parts[11]);
  if (month < 1 || month > 12 || hour > 23 || minute > 59 || second > 59 || offsetHour > 23 || offsetMinute > 59) return null;
  const leapYear = year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0);
  const daysInMonth = [31, leapYear ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
  if (day < 1 || day > daysInMonth[month - 1]) return null;
  const time = Date.parse(value);
  return Number.isFinite(time) ? time : null;
};
let responseTimeSeconds = '';
if (exact) {
  const sentAt = parseTime(String(candidate.occurred_at || ''));
  const repliedAt = parseTime(String(event.event_at || ''));
  if (sentAt !== null && repliedAt !== null && repliedAt >= sentAt) {
    responseTimeSeconds = Math.floor((repliedAt - sentAt) / 1000);
  }
}
return { json: {
  ...event,
  original_outreach_id: exact ? String(candidate.outreach_id) : '',
  linkage_source: exact ? 'official_reply_to_mid' : 'unknown',
  response_time_seconds: responseTimeSeconds,
  response_time_source: responseTimeSeconds !== '' ? 'official_reply_to_mid' : 'unknown',
} };
