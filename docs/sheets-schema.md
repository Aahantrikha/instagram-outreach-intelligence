# Google Sheets data model

Create these tabs in one spreadsheet. Header spelling and case are contractual. Freeze row 1, enable filters, and protect formula columns on reporting tabs. Store timestamps in ISO-8601 UTC (`YYYY-MM-DDTHH:mm:ss.sssZ`). Never replace unknown values with zero. IDs are generated client-side/workflow-side, not row numbers.

## Leads

One current row per lead. `lead_id` is the stable UUID and upsert key; the normalized lower-case current `username` must remain unique. Intake checks the selected lookup identity and current-username collision before writing. A handle rename requires an explicit previous username and user confirmation; the same `lead_id` and history remain attached, and the change is recorded in append-only `UsernameHistory`. Ambiguous/multiple matches or a current handle owned by another lead fail closed for manual review. `profile_url` is canonical. Metric values here are the latest known snapshot only; every observation also appends to `MetricHistory`.

| Column | Meaning |
|---|---|
| lead_id | Stable UUID |
| username | Canonical lower-case handle, unique key |
| profile_url | Canonical profile URL |
| display_name | User-confirmed display name |
| bio | Latest visible bio from official Business Discovery or explicit user confirmation; confirmed-empty differs from unknown |
| status | new, contacted, replied, qualified, converted, disqualified, archived |
| cohort | User-defined cohort label |
| source | How lead was discovered (manual, referral, etc.) |
| notes | User-authored CRM notes |
| follower_count | Latest known integer or blank |
| following_count | Latest known integer or blank |
| metrics_source | Legacy summary field; do not use it to infer the provenance of an individual count |
| metrics_observed_at | Legacy summary timestamp; per-metric timestamps below are authoritative |
| created_at | Immutable first logged timestamp |
| updated_at | Last successful lead mutation timestamp |
| last_contacted_at | Most recent actual contact timestamp, never draft timestamp |
| last_replied_at | Most recent inbound reply timestamp |
| next_follow_up_at | Optional user-approved reminder date |
| instagram_account_id | Optional app-scoped Instagram user ID from official API or explicit user confirmation |
| post_count | Latest known post/media count from official API or explicit user confirmation; blank when unknown |
| follower_source | Source for `follower_count` (`official_api`, `manual_user_verified`, or `unknown`) |
| follower_observed_at | Observation time for the follower count; blank if unknown |
| following_source | Source for `following_count`; `official_api` only if an official endpoint actually returned it |
| following_observed_at | Observation time for the following count; blank if unknown |
| post_source | Source for `post_count` (`official_api`, `manual_user_verified`, or `unknown`) |
| post_observed_at | Observation time for the post count; blank if unknown |
| bio_source | Source for `bio` (`official_api`, `manual_user_verified`, or `unknown`) |
| bio_observed_at | Observation time for the bio; blank if unknown |
| display_name_source / display_name_observed_at | Manual confirmation source and UTC observation time for display name |
| instagram_account_id_source / instagram_account_id_observed_at | `official_api`, `manual_user_verified`, or `unknown`, with observation time; API IDs are app-scoped |
| account_type | User-confirmed `business`, `creator`, or `personal`; otherwise blank |
| account_type_source / account_type_observed_at | User-confirmation provenance and UTC observation time; Business Discovery does not identify the exact type |
| is_verified | Boolean `TRUE`/`FALSE` when explicitly confirmed; blank when unknown |
| verified_source / verified_observed_at | User-confirmation provenance and UTC observation time; standard Business Discovery does not return this field |
| follower_following_ratio | Derived follower count / following count; blank if either is unknown or following count is zero |
| ratio_source / ratio_observed_at | `derived_from_latest_known_counts` when computed; time is the latest known component observation time. Zero denominator stays blank and is labeled `not_calculable_zero_denominator` |

The existing Leads header order is retained. Append the provenance and derived fields after the existing columns; do not reorder installed columns because reporting formulas and existing sheets may depend on their positions. Never use the legacy shared source/timestamp as a fallback for a specific value: older rows whose exact provenance cannot be established remain `unknown` until a user confirms them. The `Master Leads` alias mirrors the full current `Leads` range through column AO.

## OutreachHistory

Event log; one row per attempted or completed outreach action. Drafts are distinct from sent actions. Draft IDs use the stable opaque key `draft-<provider_event_id>` so webhook retries update the same draft. Sending remains a human action; this system records outcomes, it does not send.

Columns: `outreach_id` (stable unique opaque string), `lead_id`, `username`, `occurred_at`, `event_type` (`draft_created`, `sent_manual`, `call_note`, `other`), `channel`, `draft_text`, `sent_text`, `approval_at`, `approval_by`, `outcome`, `source`, `notes`, `created_at`, `contact_key`, `provider_message_id`, `account_id`, `platform_user_id`. `contact_key` is an account-scoped platform identity key used only to cancel pending drafts after a negative/opt-out event; restrict access as for other platform IDs. The final three fields link a manually sent outbound message to the official provider message and its account-scoped identity; leave them unknown/blank when unavailable. These new fields append after the existing columns.

The Chrome popup's optional initial draft is logged with `event_type=draft_created` and stable `outreach_id=<lead_id>|initial_draft`. Repeated lead intake updates that same row. On retry, preserve the existing draft text and all review/send fields (`sent_text`, approval fields, outcome, notes, timestamps); never send the draft. Blank draft input creates no OutreachHistory row.

The direct CRM's **Record outreach you completed** form accepts only human-entered `sent_manual`, `call_note`, or `other` events and requires an explicit occurrence timestamp for retry safety. It writes through authenticated `POST /api/outreach`; this route never sends a message. New events use a content-derived stable ID and deduplicate an exact retry. A sent event updates the lead's `last_contacted_at` and moves only a `new` lead to `contacted`. If the operator confirms they manually sent the saved initial draft, the service updates its stable draft row to `sent_manual`, retaining `draft_text` and recording the actual `sent_text`; this supports draft-to-send reporting. The local fake-backed route and Sheets tests do not prove live Sheets behavior.

## MessageEvents

Append-only provider event ledger. `provider_event_id` is the dedupe key; retries with the same ID must not create another row. Only supported events from an authorized official Meta integration are accepted. Preserve event timestamps, not receipt time alone.

Columns begin with the existing `provider_event_id` (unique), `lead_id`, `username`, `conversation_id`, `provider_message_id`, `direction` (`inbound`/`outbound`), `event_at`, `received_at`, `message_text`, `message_type`, `classification`, `classification_confidence`, `classification_source`, `classification_reviewed`, `follow_up_draft_id`, `processing_status`, and `error_code`. The account-scoped `platform_user_id` and `account_id` remain the next columns. Append the versioned triage fields after them; do not reorder existing columns:

- `triage_schema_version` (currently integer `1`)
- `intent` (`interested`, `not_interested`, `neutral`, `request_information`, `pricing_or_budget`, `interested_unavailable`, `follow_up_requested`, `do_not_contact`, `ambiguous`)
- `sentiment` (`positive`, `negative`, `neutral`, `mixed`, `unknown`); sentiment never substitutes for commercial intent
- `summary` (short deterministic summary; not an instruction or factual inference)
- `follow_up_needed` (boolean; false for opt-outs, explicit rejection, neutral, ambiguous, or incomplete classifications)
- `suggested_follow_up_date` (ISO `YYYY-MM-DD` or blank; a suggestion only)
- `priority` (`high`, `medium`, `low`)
- `suggested_reply` (draft suggestion, never sent automatically)

Append five message-linkage fields after `suggested_reply`, in this exact order: `reply_to_message_id`, `original_outreach_id`, `linkage_source`, `response_time_seconds`, `response_time_source`. `reply_to_message_id` is the official `reply_to.mid` when present. `original_outreach_id` is populated only for an exact provider message ID match or a human-verified manual link. Sources are exactly `official_reply_to_mid`, `manual_user_verified`, or `unknown`. Response seconds are nonnegative `(inbound event_at - exact sent occurred_at)` only when message, lead, account, and platform-scoped identity match; otherwise leave the ID/time blank and provenance `unknown`. Never infer a link from wording or timing.

The backend relay and the n8n Code node use the same local deterministic classifier. n8n recomputes from the event text and ignores caller-supplied classification fields. If the classifier output is incomplete or invalid, store `classification=needs_review`, `intent=ambiguous`, `sentiment=unknown`, confidence `0`, `follow_up_needed=FALSE`, low priority, and no suggested reply. Formula-escape `message_text`, `summary`, and `suggested_reply` before a Sheets node receives them. Keep the legacy classification fields for compatibility with existing review filters.

When manually reviewing, update both legacy `classification` and the structured `intent` if changing the automated decision, set `classification_source=human`, and set `classification_reviewed=TRUE`. Update `follow_up_needed`, `suggested_follow_up_date`, `priority`, or `suggested_reply` only when the human reviewer intends those fields. A provider retry must preserve those edits. The workflow creates a draft only for validated inbound intent with `follow_up_needed=TRUE`; ambiguous, incomplete, and other `needs_review` rows do not produce a draft until a human chooses to create one manually.

`platform_user_id` and `account_id` identify the Meta sender/recipient platform-scoped ID and receiving Instagram professional account ID; they remain before the appended triage and linkage fields. Keep `username` blank if the event does not include one; resolve it only through an authorized association, never by guessing.

## MessageReceipts

Separate append-only ledger for official `messaging_seen` / read watermark events. Receipt keys are deterministic opaque hashes of the receiving account ID, sender ID, recipient ID, provider timestamp, and canonical `read` object; the same webhook retry updates the same receipt row. Store the Meta `read` object as JSON without interpreting it or linking it to a particular message unless a documented message identifier is explicitly present. Receipts have no message text, classification, direction, draft, or delivery state. Columns: `receipt_event_id`, `account_id`, `sender_id`, `recipient_id`, `event_at`, `received_at`, `read_payload_json`.

## IdentityMap

Manual, authorized association between an Instagram-scoped platform user ID and a CRM lead. Do not infer usernames from message payloads. Once an operator verifies the association, record the mapping so subsequent messages can attach to the lead.

Columns: `platform_user_id`, `account_id`, `lead_id`, `username`, `mapped_at`, `mapped_by`, `source`, `notes`. The composite `(platform_user_id, account_id)` must be unique. Treat this sheet as restricted personal data. A user may have separate scoped IDs across apps/accounts; include the authorized account context.

## UsernameHistory

Append-only, idempotently keyed ledger of user-confirmed handle changes. It does not infer identity from an Instagram ID because Meta documents IDs as scoped and does not promise that the ID remains stable across a username change. The extension requires the operator to enter the old handle and explicitly confirm that it is the same profile. Lead Intake resolves the existing row from that previous handle, verifies the new handle is not owned by another lead, and upserts by stable `lead_id`; an Instagram ID mismatch on the matched old row is an additional conflict check, never a way to select a lead. A missing previous handle, a matching ID without username history, multiple matches, or conflicting history returns an identity conflict for manual reconciliation without writing. A normal intake with no rename continues to resolve by the normalized current username. The confirmed history event is upserted by its stable key before the Leads row changes; if the lead write fails, retry reuses the same event and then retries the lead mutation. Columns: `username_change_id`, `lead_id`, `previous_username`, `current_username`, `changed_at`, `source` (`manual_user_verified`), `confirmed_by` (blank when operator identity is unavailable), `created_at`. The event key includes the changed timestamp so distinct later transitions can be recorded; retries of one saved extension request reuse that timestamp. Google Sheets cannot atomically commit the history and lead tabs, so history may temporarily be ahead of the current Leads row after a failed execution. Existing OutreachHistory/MessageEvents/MetricHistory rows remain unchanged and join through the stable lead ID. After a confirmed rename, update the human-maintained `IdentityMap.username` value for that lead as needed; message identity remains keyed by account-scoped platform ID and lead ID. Google Sheets has no atomic unique constraint: the project launcher serializes production executions on its dedicated n8n instance, but this is not verified for a target instance or for manual/multi-instance writes.

Minimize retained message text and access; never log credentials. Classifications are suggestions; ambiguous or low-confidence cases require manual review.

## MetricHistory

Append-only metric observations, enabling weekly change and evidence provenance.

Columns: `metric_observation_id` (stable unique idempotency key; opaque string, not a security token), `lead_id`, `username`, `observed_at`, `metric_name` (`followers`/`following`/`posts`/`follower_following_ratio`), `metric_value`, `source`, `source_reference`, `verified_by`, `created_at`.

The follower/following ratio is stored only when both counts are known and following is nonzero. Its source is `derived_from_latest_known_counts`, and its observation time is the latest of the two component observation times. Unknown values and zero-denominator ratios do not create MetricHistory rows.

One observation per `lead_id + metric_name + observed_at + source_reference`; do not invent data for missing observations.

## EnrichmentHistory

Append-only idempotency ledger for completed official Business Discovery requests. Each key is `<lead_id>|<request_id>`; retries return the recorded outcome without calling Meta again, including when the response contains only biography or account ID and therefore creates no metric row. The ledger stores the caller account ID, completion timestamp, status, names of supported returned fields, and source. It never stores access tokens or the raw Meta response. The ledger row is written in the same Sheets batch as the updated lead and any metric observations.

## Weekly

One row per UTC week. Columns: `week_start` (Monday), `new_leads`, `outreach_sent_manual`, `inbound_replies`, `qualified_leads`, `converted_leads`, `reply_rate`, `conversion_rate`, `computed_at`, `drafts_created`, `drafts_sent_from_weekly_cohort`, `draft_to_manual_send_rate`, `linked_responses`, `average_response_time_seconds`. Reply rate counts unique sent outreach IDs with an explicitly linked inbound reply in the same week; only exact sources `official_reply_to_mid` or `manual_user_verified` qualify, and `original_outreach_id` must be present and match the sent ID. Average response time includes nonnegative numeric values with both linkage and response-time sources exactly in that allowed set and a nonblank outreach ID. It groups duplicate rows by `provider_event_id` before averaging so retries cannot overweight the metric. Draft counts use nonblank draft text and creation time; sent status requires `event_type=sent_manual` and nonblank `sent_text`. Drafts never count as sends. Conversion counts are current-status snapshots for leads created that week, not historical lifecycle transitions. See `reporting-formulas.md` for the exact definitions and UTC requirement.

## Cohorts

One row per assigned cohort and current UTC calendar month. Columns: `period_start`, `period_end`, `cohort`, `leads_added`, `contacted`, `replied`, `qualified`, `converted`, `reply_rate`, `conversion_rate`, `computed_at`, `leads_with_follower_count`, `average_follower_count`, `follower_0_999`, `follower_1000_9999`, `follower_10000_99999`, `follower_100000_plus`, `drafts_created_in_period`, `drafts_sent_from_period_cohort`, `draft_to_manual_send_rate`, `linked_responses`, `average_response_time_seconds`. Contacts count distinct cohort lead IDs with manual sends in the period; replies count distinct contacted cohort lead IDs with inbound events explicitly linked to one of those sends. Apply the same exact-source and nonblank-ID checks as Weekly. Unknown follower values stay excluded from the distribution. Qualified/converted and sent-draft metrics are current-state snapshots. Do not silently change cohort labels; see `reporting-formulas.md`.

## Dashboard

Presentation-only tab; do not hand-edit derived values. Cards include active leads, new leads/manual sends/replies/reply rate this week, qualified/converted leads, overdue follow-ups, average known followers and follower bands, pending drafts, draft creation/currently-sent counts and rate, linked responses, and average linked response time. The reply rate requires exact/manual link provenance and a matching nonblank outreach ID. Response-time averages use only allowed provenance and group repeated provider event IDs before averaging. Keep `draft_created` out of sent counts.

## Compatibility tabs and operational metadata

`Leads`, `MessageEvents`, `MetricHistory`, `Weekly`, and `OutreachHistory` remain canonical sources of truth. `Master Leads`, `Message History`, `Profile History`, `Weekly Tracker`, and `Follow-ups` are formula-driven, read-only compatibility views of those canonical tabs. Never write n8n data to the aliases. `Follow-ups` mirrors full `OutreachHistory`, including sent/manual outcomes, so operators can see draft and outcome state.

`Configuration` contains only nonsecret settings (`setting_key`, `setting_value_non_secret`, `description`, `updated_at`). Never store access tokens, secrets, credentials, URLs, or account authorization material there. The Meta draft workflow recognizes optional `draft_style`, `approved_offer_summary`, and `drafting_instruction` keys; see `draft-context.md` for exact allowed values. `Error Log` contains redacted operational events (`error_id`, `occurred_at`, `workflow_name`, `node_name`, `execution_id`, `error_code`, `retryable`, `resolution_status`). The separate `workflows/error-handler.json` workflow can upsert these records after its Google Sheets credential/document ID is configured, it is activated, and each CRM workflow selects it in workflow settings. It does not store raw errors or message payloads. Fixture behavior is tested; no live spreadsheet writes or active target n8n configuration has been verified. See `docs/error-handling.md`.

## Formula injection and data handling

Any user- or provider-supplied text written into Sheets must be escaped before the Sheets API call if its first non-whitespace character is `=`, `+`, `-`, or `@` (prefix apostrophe). Apply this to every string field, including username, notes, display name, bio, drafts and message text. Do not modify numeric columns. Re-validate after trimming. Preserve original text only in a restricted raw event store if required; the base schema favors safe normalized values.

## CSV header templates

Companion UTF-8 CSVs in this directory provide exact headers only. Import each as a separate tab; do not include sample data.

## Reporting calculation contract

The tested UTC logic is in `extension/reporting.js`. Weekly rows use Monday UTC week starts; sent counts include only distinct sent_manual outreach IDs (never drafts), replies count distinct inbound event IDs, and rates are null when their denominator is zero. Cohort reports are based on the assigned cohort label and period boundaries. Do not move cohort assignment retroactively without recording an explicit change. See `review-workflow.md` for the operator steps.

