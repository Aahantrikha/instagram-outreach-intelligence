const crypto = require('node:crypto');
const { classify } = require('../extension/crm-logic.js');
const { escapeCell } = require('../extension/crm-store.js');

function verifySignature(rawBody, signatureHeader, appSecret) {
  if (!Buffer.isBuffer(rawBody) || !appSecret || typeof signatureHeader !== 'string') return false;
  const match = /^sha256=([a-f0-9]{64})$/i.exec(signatureHeader.trim());
  if (!match) return false;
  const expected = crypto.createHmac('sha256', appSecret).update(rawBody).digest();
  const supplied = Buffer.from(match[1], 'hex');
  return supplied.length === expected.length && crypto.timingSafeEqual(supplied, expected);
}

function stableJson(value) {
  if (Array.isArray(value)) return `[${value.map(stableJson).join(',')}]`;
  if (value && typeof value === 'object') {
    return `{${Object.keys(value).sort().map(key => `${JSON.stringify(key)}:${stableJson(value[key])}`).join(',')}}`;
  }
  return JSON.stringify(value);
}

function normalizeReadReceipt(accountId, event, receivedAt) {
  if (!accountId || !event || typeof event !== 'object' || !event.read || typeof event.read !== 'object' || Array.isArray(event.read)) return null;
  const senderId=event.sender?.id, recipientId=event.recipient?.id, timestamp=Number(event.timestamp);
  if (senderId == null || String(senderId).trim()==='' || recipientId == null || String(recipientId).trim()==='' || !Number.isSafeInteger(timestamp) || timestamp<=0) return null;
  const date=new Date(timestamp);
  if (Number.isNaN(date.getTime())) return null;
  const key=stableJson({account_id:String(accountId),sender_id:String(senderId),recipient_id:String(recipientId),timestamp,read:event.read});
  const readPayload=stableJson(event.read);
  if (readPayload.length>10000) return null;
  return {
    event_kind:'read_receipt',
    receipt_event_id:`seen-${crypto.createHash('sha256').update(key).digest('hex')}`,
    account_id:escapeCell(String(accountId)), sender_id:escapeCell(String(senderId)), recipient_id:escapeCell(String(recipientId)),
    event_at:date.toISOString(), received_at:receivedAt,
    read_payload_json:escapeCell(readPayload)
  };
}

// Normalizes official Instagram messages and read receipts. A read watermark
// stays opaque; it is never joined to a guessed provider message ID.
function extractMetaEvents(payload, receivedAt = new Date().toISOString()) {
  if (!payload || payload.object !== 'instagram' || !Array.isArray(payload.entry)) return [];
  const out = new Map();
  for (const entry of payload.entry) {
    if (!entry || typeof entry !== 'object' || !entry.id) continue;
    const candidates=(Array.isArray(entry.messaging)?entry.messaging:[]).filter(x=>x&&typeof x==='object');
    for (const change of (Array.isArray(entry.changes)?entry.changes:[])) {
      if (!change || typeof change!=='object' || !change.value || typeof change.value!=='object') continue;
      if (change.field==='messages') candidates.push(change.value);
      if (change.field==='messaging_seen') {
        const receipt=normalizeReadReceipt(entry.id,change.value,receivedAt);
        if (receipt) out.set(receipt.receipt_event_id,receipt);
      }
    }
    for (const event of candidates) {
      if (event.read && typeof event.read==='object') {
        const receipt=normalizeReadReceipt(entry.id,event,receivedAt);
        if (receipt) out.set(receipt.receipt_event_id,receipt);
        continue;
      }
      const msg=event.message&&typeof event.message==='object'?event.message:{};
      const mid=msg.mid||event.mid;
      if (!mid || !event.sender?.id || !event.recipient?.id) continue;
      const timestamp=Number(event.timestamp), parsed=Number.isFinite(timestamp)?new Date(timestamp):null;
      const eventAt=parsed&&!Number.isNaN(parsed.getTime())?parsed.toISOString():'';
      const direction=typeof msg.is_self==='boolean'?(msg.is_self?'outbound':'inbound'):(String(event.sender.id)===String(entry.id)?'outbound':'inbound');
      const text=typeof msg.text==='string'?msg.text.slice(0,10000):'';
      const replyToMid=typeof msg.reply_to?.mid==='string'&&msg.reply_to.mid.length<=250?msg.reply_to.mid:'';
      const triage=classify(text,{eventAt});
      // Keep the source text raw through classification. The Sheets writer or
      // n8n validator formula-escapes values only after deriving triage.
      const row={event_kind:'message',provider_event_id:String(mid),provider_message_id:String(mid),reply_to_message_id:replyToMid,original_outreach_id:'',linkage_source:'unknown',response_time_seconds:'',response_time_source:'unknown',lead_id:'',username:'',account_id:String(entry.id),platform_user_id:direction==='inbound'?String(event.sender.id):String(event.recipient.id),conversation_id:'',direction,event_at:eventAt,received_at:receivedAt,message_text:text,message_type:text?'text':'non_text',classification:triage.label,classification_confidence:triage.confidence,classification_source:triage.method,classification_reviewed:false,triage_schema_version:1,intent:triage.intent,sentiment:triage.sentiment,summary:triage.summary||'Classification incomplete; review manually.',follow_up_needed:triage.followUpRequired===true,suggested_follow_up_date:triage.suggestedFollowUpDate||'',follow_up_timing_ambiguous:triage.followUpTimingAmbiguous===true,priority:triage.leadPriority,suggested_reply:triage.suggestedResponse||'',processing_status:'received',error_code:''};
      out.set(`message:${entry.id}:${mid}`,row);
    }
  }
  return [...out.values()];
}

function extractMessageEvents(payload, receivedAt = new Date().toISOString()) {
  return extractMetaEvents(payload,receivedAt).filter(event=>event.event_kind==='message');
}

module.exports={verifySignature,extractMessageEvents,extractMetaEvents};
