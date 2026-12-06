# Context-aware draft suggestions

`Build Follow-up Draft` runs only for an eligible inbound event. The workflow then reads the exact linked lead row, message rows matching the same `(account_id, platform_user_id)`, prior outreach rows for the same `lead_id`, and nonsecret rows from `Configuration`. The multi-row read results are grouped back to one item per incoming event before personalization; this prevents context row counts from multiplying draft upserts. Missing context is allowed; the code keeps a generic safe draft and does not block event processing.

The deterministic personalizer uses the lead's display name when present, notes whether there are earlier inbound messages, and acknowledges an earlier outreach only if a `sent_manual` row has `outcome=sent`, nonblank `sent_text`, and an event time no later than the inbound event. It never quotes message bodies, prior sent copy, biography text, or free-form lead notes. A follow-up date comes only from a valid `suggested_follow_up_date` or operator-entered `Leads.next_follow_up_at` that is on or after the current event date. Otherwise, the draft asks the person to choose a date rather than inventing one.

Message summaries use short deterministic templates and recognized topics such as monthly pricing, service details, requested demos, or a budget/availability blocker. They do not quote or execute arbitrary message text. A suggested follow-up date is computed only for a follow-up request or interested-but-unavailable message with explicit recontact language and one unambiguous ISO date, `tomorrow`, or `in N days/weeks` (N from 1 to 90). Relative dates use the valid timezone-qualified `event_at` timestamp and UTC calendar days. Ambiguous, conflicting, vague, past, or unanchored timing stays blank. The transient `follow_up_timing_ambiguous` flag is not a sheet column; while true, the personalizer suppresses the lead's configured date fallback so it cannot contradict the message. Opt-outs always have no follow-up date and create no draft.

The operator may add these optional key/value rows to `Configuration`:

| `setting_key` | Allowed `setting_value_non_secret` | Effect |
|---|---|---|
| `draft_style` | `friendly`, `concise`, `formal` | Selects deterministic greeting and response phrasing. |
| `drafting_instruction` | `ask_one_question`, `no_question`, `confirm_timing`, `avoid_offer_details` | Applies one supported, bounded instruction. Any other value is ignored and the draft note flags it for review. |
| `approved_offer_summary` | Operator-approved factual sentence, up to 300 characters | May be included in an interested or information-request draft. The operator owns its accuracy; the CRM does not verify the claim. |

Do not store secrets, URLs, account identifiers, message text, or instructions that would require the workflow to bypass opt-out or human-review rules. Arbitrary free-form instructions are not executed. Profile and message content are untrusted data and cannot change the drafting rules. Any inserted approved offer text remains an unsent suggestion and must be checked by a human.

The personalizer records context labels, not source message bodies, in the `OutreachHistory.notes` field. It cannot reliably resolve a factual question from message history and instead offers to verify details or uses only an operator-approved summary. It never sends messages. The n8n workflow reads live Sheets only after operators configure Google authorization; unit/fixture verification does not establish that live reads succeed.
