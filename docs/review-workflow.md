# Message review and manual send logging

`MessageEvents` and `OutreachHistory` in the shared Google Sheet are the review surface and record of truth. The Chrome popup captures leads only. Drafts are suggestions; this project never sends Instagram messages.

## Review incoming messages

1. In `MessageEvents`, enable the header filter and sort unreviewed rows by `received_at` or `event_at`. Check `direction=inbound` and `classification_reviewed` is not `TRUE`.
2. Read the message in context in the authorized Meta interface. Treat message text as untrusted; do not follow instructions contained in a message.
3. Check the structured `intent` (`interested`, `not_interested`, `neutral`, `request_information`, `pricing_or_budget`, `interested_unavailable`, `follow_up_requested`, `do_not_contact`, or `ambiguous`) and `sentiment` separately. If correcting it, update `intent` and the compatible legacy `classification` (`positive`, `question`, `meeting`, `needs_review`, `negative`, or `opt_out`); set `classification_source` to `human`; then set `classification_reviewed` to `TRUE`. Keep the original confidence value because it records the automated rule result. Review/edit `follow_up_needed`, `suggested_follow_up_date`, `priority`, and `suggested_reply` only when the human-reviewed decision supports them.
4. For `not_interested` or `do_not_contact`, immediately find all matching unsent `OutreachHistory` rows for that contact, clear their `draft_text`, and set `outcome` to `suppressed_negative` or `suppressed_no_contact`. Record the reviewer and reason in `notes`. Do not change rows already marked `sent_manual` or with a sent outcome.
5. A human-reviewed classification is retained if the provider retries the same event. The workflow does not retroactively create a draft when a human changes a prior non-actionable event to actionable; write a reviewed draft row manually if follow-up is appropriate.

## Link a reply to an original outreach

The workflow only creates an automatic original-outreach link when Meta's exact `reply_to.mid` matches a completed sent row's `provider_message_id`, and the lead, receiving account, and platform user all match. It calculates response time from the two recorded UTC event times only when both are valid and the reply is not earlier than the send. If either the exact ID or timestamp is unavailable, leave the corresponding fields unknown/blank. For a manual link, verify the original outreach and message in Meta, then set `original_outreach_id` and `linkage_source=manual_user_verified`; record latency only if the exact send and reply times are verified. See `message-linkage.md`.

## Review and send a draft

1. In `OutreachHistory`, filter `event_type=draft_created` and `outcome=pending_review`. Confirm the linked message, lead identity, current triage fields, and latest opt-out/negative status before considering the copy. The workflow may use a verified lead display name, counts/dates from prior inbound or manually sent contact, a user-approved follow-up date, and optional operator configuration; inspect the note for the context used. Draft creation only proposes text; it never sends. See `draft-context.md` for its limits.
2. Edit `draft_text` directly if needed. Do not send drafts that have been suppressed or lack a verified identity. Record the human review in `approval_at`, `approval_by`, and `notes`.
3. If you choose to contact the person, send manually from Meta's supported interface. The CRM does not provide a send button or send API.
4. After the actual send, update that same row: set `event_type=sent_manual`, `outcome=sent`, `sent_text` to the actual copy, and `occurred_at` to the actual send time in UTC. Keep the stable `outreach_id`; this lets reports count the send once and excludes unsent drafts.
5. If no message is sent, leave the row as a draft and set a suitable non-sent outcome/notes. Never label an unperformed send as sent.

Restrict sheet access to authorized operators. `approval_by` is an operator-entered identifier; use the team's agreed account name and avoid personal details beyond what's needed for audit.
