'use strict';

// Direct, review-only Meta event persistence for the local single-user CRM.
// The webhook signature is checked before this module is called. All writes
// use Sheets RAW mode and stable provider IDs so Meta retries are idempotent.
const { classify } = require('../extension/crm-logic.js');
const { SCHEMAS, columnName, rowToObject, objectToRow } = require('./sheets-crm.js');
const { buildContextDraft } = require('./meta-draft.js');

const HUMAN_TRIAGE_FIELDS = [
  'classification', 'classification_confidence', 'classification_source',
  'triage_schema_version', 'intent', 'sentiment', 'summary', 'follow_up_needed',
  'suggested_follow_up_date', 'priority', 'suggested_reply',
];
const DRAFT_FIELDS = [
  'outreach_id', 'contact_key', 'lead_id', 'username', 'occurred_at', 'event_type',
  'channel', 'draft_text', 'sent_text', 'approval_at', 'approval_by', 'outcome',
  'source', 'notes', 'created_at', 'provider_message_id', 'account_id', 'platform_user_id',
];
const ACTIONABLE = new Set(['interested', 'request_information', 'pricing_or_budget', 'interested_unavailable', 'follow_up_requested']);
const MAX_TAB_ROWS = 50_000;

function bool(value) { return value === true || String(value).toLowerCase() === 'true'; }
function isoMillis(value) {
  if (typeof value !== 'string' || !/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d{1,3})?(?:Z|[+-]\d\d:\d\d)$/.test(value)) return null;
  const millis = Date.parse(value);
  return Number.isFinite(millis) ? millis : null;
}
function readRows(values, schema) {
  if (values.length > MAX_TAB_ROWS + 1) throw new Error('CRM history exceeds the 50,000-row local processing limit; archive old history before receiving more Meta events');
  return values.slice(1).map((row, index) => ({ ...rowToObject(schema, row), _sheetRow: index + 2 }))
    .filter(row => Object.entries(row).some(([key, value]) => key !== '_sheetRow' && value !== ''));
}
function existingBy(rows, field) {
  const map = new Map();
  for (const row of rows) if (row[field]) {
    if (map.has(String(row[field]))) throw new Error(`Duplicate ${field} in CRM sheet; resolve the duplicate before processing events`);
    map.set(String(row[field]), row);
  }
  return map;
}
function nextRow(rows) { return Math.max(1, ...rows.map(row => row._sheetRow || 1)) + 1; }

function createMetaSheetsCRM(sheets, { now = () => new Date().toISOString() } = {}) {
  if (!sheets || typeof sheets.batchGetValues !== 'function' || typeof sheets.batchWriteValues !== 'function') throw new Error('Google Sheets client is required');

  async function readState() {
    const ranges = [
      `'MessageEvents'!A1:${columnName(SCHEMAS.MessageEvents.length)}`,
      `'MessageReceipts'!A1:${columnName(SCHEMAS.MessageReceipts.length)}`,
      `'IdentityMap'!A1:${columnName(SCHEMAS.IdentityMap.length)}`,
      `'OutreachHistory'!A1:${columnName(SCHEMAS.OutreachHistory.length)}`,
      `'Leads'!A1:${columnName(SCHEMAS.Leads.length)}`,
      `'Configuration'!A1:${columnName(SCHEMAS.Configuration.length)}`,
    ];
    const values = await sheets.batchGetValues(ranges);
    return {
      MessageEvents: readRows(values[0] || [], SCHEMAS.MessageEvents),
      MessageReceipts: readRows(values[1] || [], SCHEMAS.MessageReceipts),
      IdentityMap: readRows(values[2] || [], SCHEMAS.IdentityMap),
      OutreachHistory: readRows(values[3] || [], SCHEMAS.OutreachHistory),
      Leads: readRows(values[4] || [], SCHEMAS.Leads),
      Configuration: readRows(values[5] || [], SCHEMAS.Configuration),
    };
  }

  async function writeRows(tab, schema, rows) {
    for (let offset = 0; offset < rows.length; offset += 100) {
      const writes = rows.slice(offset, offset + 100).map(({ row, sheetRow }) => ({
        range: `'${tab}'!A${sheetRow}:${columnName(schema.length)}${sheetRow}`,
        values: [objectToRow(schema, row)],
      }));
      if (writes.length) await sheets.batchWriteValues(writes);
    }
  }

  async function processEvents(events) {
    if (!Array.isArray(events) || events.length > 1000) throw new Error('A Meta webhook batch must contain at most 1,000 events');
    const accepted = events.filter(event => event && (event.event_kind === 'message' || event.event_kind === 'read_receipt'));
    if (accepted.length !== events.length) throw new Error('Invalid normalized Meta event');
    const timestamp = now();
    const state = await readState();
    for (const [tab, rows] of Object.entries(state)) {
      if (rows.length > MAX_TAB_ROWS) throw new Error(`${tab} exceeds the 50,000-row local processing limit; archive old history first`);
    }
    const messages = existingBy(state.MessageEvents, 'provider_event_id');
    const receipts = existingBy(state.MessageReceipts, 'receipt_event_id');
    const outreach = existingBy(state.OutreachHistory, 'outreach_id');
    const identityMatches = (accountId, userId) => state.IdentityMap.filter(row =>
      String(row.account_id) === String(accountId) && String(row.platform_user_id) === String(userId));
    const writes = { MessageEvents: [], MessageReceipts: [], OutreachHistory: [] };
    const messageUpdates = new Map();
    const outreachUpdates = new Map();
    const seenReceipts = new Set();
    const batchOptOuts = new Set(accepted.filter(event => event.event_kind === 'message' && event.direction === 'inbound'
      && classify(event.message_text || '', { eventAt: event.event_at }).intent === 'do_not_contact')
      .map(event => `${event.account_id}|${event.platform_user_id}`));

    for (const event of accepted) {
      if (event.event_kind === 'read_receipt') {
        const current = receipts.get(String(event.receipt_event_id));
        if (current || seenReceipts.has(String(event.receipt_event_id))) continue;
        seenReceipts.add(String(event.receipt_event_id));
        const row = { ...event };
        const sheetRow = nextRow(state.MessageReceipts) + writes.MessageReceipts.length;
        writes.MessageReceipts.push({ row, sheetRow });
        continue;
      }
      if (typeof event.provider_event_id !== 'string' || !event.provider_event_id || event.provider_event_id.length > 250
        || !['inbound', 'outbound'].includes(event.direction) || !event.account_id || !event.platform_user_id) {
        throw new Error('Invalid normalized Meta message event');
      }
      const triage = classify(typeof event.message_text === 'string' ? event.message_text : '', { eventAt: event.event_at });
      const mapped = identityMatches(event.account_id, event.platform_user_id);
      if (mapped.length > 1) throw new Error('Multiple exact account/user identity mappings exist; resolve IdentityMap before processing events');
      const identity = mapped[0] || {};
      const existing = messages.get(String(event.provider_event_id));
      const reviewed = existing && bool(existing.classification_reviewed);
      const linkedOutreach = event.direction === 'inbound' && event.reply_to_message_id
        ? state.OutreachHistory.find(row => String(row.provider_message_id) === String(event.reply_to_message_id)
          && row.lead_id && String(row.lead_id) === String(identity.lead_id || existing?.lead_id || '')
          && String(row.account_id) === String(event.account_id)
          && String(row.platform_user_id) === String(event.platform_user_id)
          && row.event_type === 'sent_manual' && row.outcome === 'sent' && Boolean(row.sent_text))
        : null;
      const sentAt = linkedOutreach && isoMillis(String(linkedOutreach.occurred_at || ''));
      const repliedAt = isoMillis(String(event.event_at || ''));
      const hasResponseTime = sentAt !== null && repliedAt !== null && repliedAt >= sentAt;
      const contactKey = `contact-${event.account_id}-${event.platform_user_id}`;
      const optedOut = batchOptOuts.has(`${event.account_id}|${event.platform_user_id}`)
        || triage.intent === 'do_not_contact' || existing?.classification === 'opt_out';
      const finalIntent = reviewed ? String(existing.intent || triage.intent) : triage.intent;
      const finalLabel = reviewed ? String(existing.classification || triage.label) : triage.label;
      const finalFollowup = reviewed ? bool(existing.follow_up_needed) : triage.followUpRequired === true;
      const eligible = event.direction === 'inbound' && !optedOut && ACTIONABLE.has(finalIntent) && finalFollowup;
      const draftId = `draft-${event.provider_event_id}`;
      const priorDraft = outreach.get(draftId);
      let status = event.direction === 'outbound' ? 'recorded_no_draft'
        : optedOut ? 'no_contact'
          : eligible ? 'draft_created'
            : ['ambiguous', 'follow_up_requested', 'interested_unavailable'].includes(finalIntent) || finalLabel === 'needs_review' ? 'needs_review' : 'no_follow_up';
      if (existing?.processing_status && existing.processing_status !== 'draft_created') status = existing.processing_status;
      const message = {
        ...event,
        lead_id: identity.lead_id || existing?.lead_id || '', username: identity.username || existing?.username || '',
        classification: reviewed ? existing.classification : triage.label,
        classification_confidence: reviewed ? existing.classification_confidence : triage.confidence,
        classification_source: reviewed ? existing.classification_source : triage.method,
        classification_reviewed: reviewed || false,
        triage_schema_version: reviewed ? existing.triage_schema_version : 1,
        intent: reviewed ? existing.intent : triage.intent,
        sentiment: reviewed ? existing.sentiment : triage.sentiment,
        summary: reviewed ? existing.summary : triage.summary,
        follow_up_needed: reviewed ? existing.follow_up_needed : triage.followUpRequired === true,
        suggested_follow_up_date: reviewed ? existing.suggested_follow_up_date : triage.suggestedFollowUpDate || '',
        priority: reviewed ? existing.priority : triage.leadPriority,
        suggested_reply: reviewed ? existing.suggested_reply : triage.suggestedResponse || '',
        follow_up_timing_ambiguous: triage.followUpTimingAmbiguous === true,
        original_outreach_id: linkedOutreach?.outreach_id || existing?.original_outreach_id || '',
        linkage_source: linkedOutreach ? 'official_reply_to_mid' : existing?.linkage_source || 'unknown',
        response_time_seconds: hasResponseTime ? Math.floor((repliedAt - sentAt) / 1000) : existing?.response_time_seconds || '',
        response_time_source: hasResponseTime ? 'official_reply_to_mid' : existing?.response_time_source || 'unknown',
        follow_up_draft_id: eligible ? draftId : existing?.follow_up_draft_id || '',
        processing_status: status, error_code: existing?.error_code || '',
        received_at: existing?.received_at || event.received_at || timestamp,
      };
      const previousRow = messageUpdates.get(message.provider_event_id) || existing;
      const sheetRow = previousRow?._sheetRow || nextRow(state.MessageEvents) + messageUpdates.size;
      message._sheetRow = sheetRow;
      messageUpdates.set(message.provider_event_id, message);

      {
        const previous = outreachUpdates.get(draftId) || priorDraft;
        const sent = previous && (previous.event_type === 'sent_manual' || previous.outcome === 'sent' || Boolean(previous.sent_text));
        let row;
        if (eligible) {
          const username = String(message.username || 'there').replace(/^@/, '').slice(0, 30);
          const defaults = {
            interested: 'I can share more details. What would be most useful for you to know?',
            request_information: 'I will verify the details and get back to you with an accurate summary.',
            pricing_or_budget: 'I will confirm the current options and get back to you.',
            interested_unavailable: 'Would you like me to check back when things are available?',
            follow_up_requested: 'What timing would work best for a follow-up?',
          };
          const suggestion = String(message.suggested_reply || defaults[finalIntent] || 'I will review this and follow up with you.').trim()
            .replace(/^Hi\s+(?:there|[a-z0-9._-]+),?\s*/i, '');
          const initialDraft = `Hi ${username}, ${suggestion}`.slice(0, 2000);
          const generatedDraft = buildContextDraft({
            action_required: true,
            draft_text: initialDraft,
            follow_up_timing_ambiguous: triage.followUpTimingAmbiguous === true,
          }, {
            event: message,
            lead: state.Leads.find(candidate => String(candidate.lead_id) === String(message.lead_id)) || {},
            messageHistory: [
              ...state.MessageEvents,
              ...accepted.filter(candidate => candidate.event_kind === 'message').map(candidate => ({
                provider_event_id: candidate.provider_event_id,
                account_id: candidate.account_id,
                platform_user_id: candidate.platform_user_id,
                direction: candidate.direction,
                event_at: candidate.event_at,
                received_at: candidate.received_at,
              })),
            ],
            priorOutreach: [...state.OutreachHistory, ...outreachUpdates.values()],
            configuration: state.Configuration,
          });
          row = previous ? { ...previous } : {
            outreach_id: draftId, contact_key: contactKey, lead_id: message.lead_id, username: message.username,
            occurred_at: event.event_at || message.received_at, event_type: 'draft_created', channel: 'instagram',
            draft_text: generatedDraft.draft_text, sent_text: '', approval_at: '', approval_by: '',
            outcome: 'pending_review', source: generatedDraft.source,
            notes: generatedDraft.notes, created_at: message.received_at,
            provider_message_id: '', account_id: message.account_id, platform_user_id: message.platform_user_id,
          };
          // Never replace human-edited or already sent content on a Meta retry.
        } else {
          row = {
            outreach_id: draftId, contact_key: contactKey, lead_id: message.lead_id, username: message.username,
            occurred_at: event.event_at || message.received_at, event_type: sent ? (previous?.event_type || 'sent_manual') : (previous?.event_type || 'other'),
            channel: 'instagram', draft_text: sent ? previous?.draft_text || '' : '', sent_text: previous?.sent_text || '',
            approval_at: previous?.approval_at || '', approval_by: previous?.approval_by || '',
            outcome: sent ? previous?.outcome || 'sent' : optedOut ? 'suppressed_no_contact' : triage.intent === 'not_interested' ? 'suppressed_negative' : 'no_followup_required',
            source: previous?.source || 'rules', notes: sent ? previous?.notes || '' : 'No follow-up draft generated; message policy/status recorded.',
            created_at: previous?.created_at || message.received_at, provider_message_id: previous?.provider_message_id || '',
            account_id: message.account_id, platform_user_id: message.platform_user_id,
          };
        }
        row = Object.fromEntries(DRAFT_FIELDS.map(field => [field, row[field] ?? '']));
        const existingOutreach = outreachUpdates.get(draftId) || priorDraft;
        row._sheetRow = existingOutreach?._sheetRow || nextRow(state.OutreachHistory) + outreachUpdates.size;
        outreachUpdates.set(draftId, row);
      }
    }

    // Any negative/opt-out in the batch suppresses that contact's pending
    // unsent drafts. Sent records are retained untouched.
    const decisions = new Map();
    for (const event of accepted.filter(item => item.event_kind === 'message' && item.direction === 'inbound')) {
      const result = classify(event.message_text || '', { eventAt: event.event_at });
      if (!['negative', 'opt_out'].includes(result.label)) continue;
      const key = `contact-${event.account_id}-${event.platform_user_id}`;
      if (result.label === 'opt_out' || !decisions.has(key)) decisions.set(key, result.label);
    }
    for (const original of state.OutreachHistory) {
      const category = decisions.get(String(original.contact_key || ''));
      const current = outreachUpdates.get(String(original.outreach_id)) || original;
      if (!category || !current.outreach_id || current.outcome !== 'pending_review' || current.event_type !== 'draft_created' || current.sent_text) continue;
      outreachUpdates.set(String(current.outreach_id), {
        ...current, draft_text: '', outcome: category === 'opt_out' ? 'suppressed_no_contact' : 'suppressed_negative',
        notes: 'Pending draft suppressed after a later negative or opt-out message; do not send.',
      });
    }

    writes.MessageEvents.push(...[...messageUpdates.values()].map(row => ({ row, sheetRow: row._sheetRow })));
    writes.OutreachHistory = [...outreachUpdates.values()].map(row => ({ row, sheetRow: row._sheetRow }));
    await writeRows('MessageReceipts', SCHEMAS.MessageReceipts, writes.MessageReceipts);
    await writeRows('MessageEvents', SCHEMAS.MessageEvents, writes.MessageEvents);
    await writeRows('OutreachHistory', SCHEMAS.OutreachHistory, writes.OutreachHistory);
    return { ok: true, accepted: accepted.length, messages: writes.MessageEvents.length, receipts: writes.MessageReceipts.length };
  }

  return { processEvents };
}

module.exports = { createMetaSheetsCRM, HUMAN_TRIAGE_FIELDS };
