# Reporting calculations

`scripts/setup-reporting.gs` initializes Dashboard, Weekly, and Cohorts. Before running it, set the spreadsheet time zone to `Etc/UTC`. The initializer checks this before creating tabs or changing formulas, because `TODAY()` and `EOMONTH()` otherwise use spreadsheet-local dates. The Apps Script Spreadsheet service exposes `getSpreadsheetTimeZone()` for this check; see the [Google Apps Script Spreadsheet reference](https://developers.google.com/apps-script/reference/spreadsheet/spreadsheet#getSpreadsheetTimeZone()).

The local calculation mirror and fixture coverage are in `extension/reporting.js` and `tests/reporting.test.cjs`. Initializer structure and fail-closed behavior are checked by `tests/reporting-setup.test.cjs`. These tests do not execute formulas in an authorized Google Sheet; live formula evaluation remains an integration gate.

## Weekly

One row per Monday UTC week across a rolling 52-week window. Columns are `week_start`, new leads, manual sends, inbound replies, current-status qualified/converted leads from that acquisition week, reply/conversion rates, `computed_at`, drafts created, drafts from that week's creation cohort currently marked sent, draft-to-manual-send rate, linked responses, and average response time in seconds.

- A manual send is a distinct `OutreachHistory.outreach_id` with `event_type=sent_manual` and an `occurred_at` in the week. Drafts never count as sends.
- Inbound replies count distinct provider event IDs by `event_at`; unlinked inbound messages remain visible in this count.
- Reply rate counts distinct outreach IDs from that week's manual sends that have an inbound message in the week with a nonblank `original_outreach_id` pointing to the send and `linkage_source` exactly `official_reply_to_mid` or `manual_user_verified`, divided by manual sends that week. Missing/other sources do not count as replies for this rate. It is blank when there were no sends.
- Qualified and converted counts are current status snapshots for leads created in that week. They are not historical status-transition counts; append-only lifecycle events would be required for that.
- Drafts created count distinct nonblank `draft_text` rows by `created_at`. Drafts sent from the creation cohort count those rows now marked `sent_manual` with nonblank `sent_text`. The rate is a current snapshot and can change as drafts are reviewed or manually sent; it is blank with no drafts.
- Linked response count and average response time include inbound events in the week with a nonblank `original_outreach_id`, a nonnegative numeric `response_time_seconds`, and both `linkage_source` and `response_time_source` exactly `official_reply_to_mid` or `manual_user_verified`. Unlinked/unknown responses are excluded. Averages group rows by `provider_event_id` first, so a duplicated provider event receives one event-level average weight rather than one weight per row. The average is blank when none qualify.

## Cohorts

Rows use each assigned cohort label and the current calendar month in UTC. `leads_added` counts distinct lead IDs with `created_at` in the period. `contacted` counts distinct cohort leads with manual sends in the period. `replied` counts distinct contacted cohort leads with an inbound event in the period explicitly linked to one of those period sends. `reply_rate` is replied leads divided by contacted leads, blank with no contacts. Qualified and converted are current cohort status snapshots; `conversion_rate` is current converted leads divided by current qualified leads, blank with no qualified leads.

The appended profile distribution columns count leads with known follower values among nonterminal leads in each cohort and show the average and four ranges: 0–999, 1,000–9,999, 10,000–99,999, and 100,000+. Unknown values are excluded, never converted to zero. Draft counts use nonblank draft text and `created_at` in the period; `drafts_sent_from_period_cohort` is the current sent state for those rows. Their conversion rate remains a snapshot and can change after the period ends.

Linked-response and response-time columns are period event-time measures. Response time is computed only for an exact supported `reply_to.mid` match to an outreach message or a human-verified manual link. The C3 workflow writes `original_outreach_id`, `linkage_source`, `response_time_seconds`, and `response_time_source`; it leaves the ID/time blank and source `unknown` when it cannot safely link them. The reporting formulas require a nonblank ID, exact allowed provenance, and nonnegative numeric time. Duplicate rows are grouped by provider event ID before calculating the average.

## Dashboard

The dashboard has the eight core cards (active leads; new leads, manual sends, inbound replies, and reply rate this week; qualified and converted leads; overdue follow-ups) plus average known followers, active-lead follower bands, pending drafts, weekly drafts created/currently sent, linked responses, and average linked response time.

Active-lead follower distribution excludes archived, disqualified, and blank-status rows. It only counts known numeric follower values. Pending drafts are `draft_created` rows with nonblank draft text and blank sent text; they remain human-review items and are never sent automatically. The weekly draft rate uses the same current-state cohort definition as Weekly.

## Period and coverage limits

Weekly rates use Monday UTC boundaries and Cohorts uses UTC calendar months because the initializer refuses to run unless the spreadsheet time zone is `Etc/UTC`. Cohort assignment labels are preserved as entered. Existing Leads/MessageEvents/OutreachHistory schemas remain canonical; their compatibility tabs mirror the full current source ranges.

The formulas are generated for source tabs and checked structurally in local tests. Google Sheets authorization, formula evaluation, actual source rows, and timezone behavior in the target spreadsheet have not been live-verified. Set up a disposable authorized spreadsheet before release verification; do not use live business data for fixture tests.
