# Tasks

## New direct Sheets path — 2026-12-15

- [x] Implement and test a no-n8n lead-capture service using built-in Node modules, direct Google Sheets API calls, desktop OAuth, protected local token files, and a workbook creator for the checked-in CSV schemas.
- [x] Route the extension's default endpoint to the local CRM while preserving its existing n8n URL option. Add auth/origin/body bounds and synthetic end-to-end persistence coverage.
- [x] Add human-only outreach logging to the direct popup and authenticated local service: record sent text/call notes, retry idempotently, update the lead contact timestamp, and convert a saved initial draft into a sent record without sending anything. Synthetic API/UI/Sheets tests pass.
- [ ] Finish Google OAuth setup: the Personal mode onboarding page is open with the Desktop client name filled. The account holder must accept Google's API Services User Data Policy and continue; then configure the client locally, authorize the account, create the new CRM Sheet, and run live write/readback and Apps Script formula checks. No credentials or Sheet have been created yet.
- [x] Port signed Meta message/read-receipt ingestion, deterministic triage, exact identity/reply linkage, review-only draft persistence, suppression, and retry-safe Sheets writes into the local service; no n8n required for this event path.
- [x] Port context-aware draft personalization using verified profile, prior contact context, confirmed timing, and allowlisted configuration; representative output is checked against the n8n source.
- [x] Port official Business Discovery profile enrichment into the local CRM, including field provenance, metric history, and idempotent request history; keep the n8n workflow optional.
- [ ] Add `META_APP_SECRET` and `META_VERIFY_TOKEN` to the protected local environment only after Google Sheets is configured; configure and security-test a public HTTPS proxy before enabling Meta callback delivery.
- [x] Chrome for Testing 159.0.8154.112 E2E passed after the read-only `/api/status` addition and manual outreach UI changes; full suite passed 127/127 with no skips. The fixture uses in-memory Sheets and grants loopback access through DevTools. Physical toolbar activation remains unverified.
- [ ] Measure actual runtime/resource use on the target Mac Neo with 8 GB RAM. Latest Node 24.24.0 offline mock runs on this 32 GiB MacBook Pro: 250 leads + 250 manual outreach events + 1,250 history rows, 136.4 MB peak RSS; and 1,000 leads + 1,000 events + 5,000 rows, 268.5 MB peak RSS, 8.95 ms p95. Both used `--max-old-space-size=128`; the latter reported a 320 MiB V8 heap limit. Neither includes combined Chrome, live Sheets latency, or the target device.

## Verified

- [x] Workflow builders normalize CRLF/LF source input before embedding Code-node text, keeping exports reproducible across macOS and Windows. Regenerated Lead Intake and Profile Enrichment exports; latest Chrome-enabled suite passed 115/115 under both Node 24.24.0 and 26.15.0 on Apple Silicon.
- [x] Persistent requirements, architecture, security, review, plan, progress, and test records.
- [x] Publish the complete project checkout and MacBook continuation guide to the private GitHub repository `Aahantrikha/instagram-outreach-intelligence` on branch `codex/instagram-outreach-crm`; confirm the remote branch and default branch match the local HEAD.
- [x] MV3 current-profile URL capture, user-confirmed save, manual correction/counts, validation, local-only endpoint, and session-scoped webhook token.
- [x] “Use current profile” click-handler tests verify normalized fill, review status, invalid URL rejection, and no submission while filling.
- [x] Popup text validation matches workflow limits (display name 120, notes 2,000); independent security review approved.
- [x] Chrome for Testing E2E passed in a fresh temporary profile against the direct local CRM and in-memory Sheets; it verifies the popup health check before lead save; the full Chrome-enabled Node 24 suite also passes under a 128 MiB V8 old-space cap with serial test execution; stable lead ID, retry behavior, unsent draft, duplicate-click suppression and no-send behavior verified. DevTools grants loopback-network to the fixture; explicit denial recovery is tested, while interactive first-run permission and physical toolbar activation remain unverified.
- [x] Lead workflow normalizes usernames, upserts by canonical handle, preserves lifecycle fields, records metric provenance, and deduplicates metric history.
- [x] Corrected Lead Intake export response mode to `responseNode`, restored normalizer source/export parity, fixed post-count Sheets expressions, and aligned the node schema to the canonical header without shifting existing columns.
- [x] Per-metric provenance is authoritative for follower/following/post counts; missing legacy provenance stays `unknown` rather than inheriting the ambiguous shared metric source.
- [x] Official Business Discovery workflow supports an ID-only update without fabricated count history, and writes source/timestamps independently for each metric.
- [x] Extension and Lead Intake capture requested manually confirmable profile fields (bio including confirmed blank, posts, account ID, type, verification), retain unknowns, assign per-field provenance/time, preserve fields on retries, derive follower/following ratio and handle zero denominator; 41-column Leads schema and focused unit/browser tests pass. Corrected Lead Intake SHA `1E5DA352...` and Profile Enrichment SHA `834D0359...` passed exact-hash isolated n8n 3.4.4 fixtures, including fail-closed duplicate/missing-ID cases. Live Meta/Sheets verification remains pending.
- [x] Official `messaging_seen` webhook payloads are normalized into account-scoped, deterministic `MessageReceipts` records; they do not enter message classification or attach to guessed messages.
- [x] Independent re-review closed the four P1 findings in webhook modes, metric-source spoofing, legacy provenance inheritance, and explicit Meta message direction.
- [x] Isolated n8n 3.4.4 imported current Lead Intake, Profile Enrichment, and Read Receipts exports inactive and executed five pinned-output fixtures for source spoofing, legacy provenance, count enrichment, ID-only enrichment, and receipt persistence; no external writes/calls occurred.
- [x] Meta relay verifies raw-body HMAC, binds to loopback, bounds its queue, and fails closed on ambiguous downstream results.
- [x] Meta event workflow deduplicates, scopes identities by account+platform ID, preserves human state, suppresses unsafe drafts, and cancels pending drafts on opt-out/negative events.
- [x] Context-aware draft source path, strict prior-sent timestamps, allowlisted configuration, exactly-one-question policy, and retry preservation are implemented. Corrected Meta SHA `ED7387FB...` passed independent source approval and 12/12 native n8n 3.4.4 requests, including event-scoped context, retries, both opt-out orders, strict dates and one response per request. All external nodes remained pinned; no credentials or external writes. Earlier F8/9EDE failures are historical pre-fix evidence.
- [x] Local classification, sheet-based human review, and manual-send history procedure; no automatic-send node exists.
- [x] Canonical Sheets schemas and local reporting initializer/tests for Dashboard, Weekly, and Cohorts.
- [x] Reporting initializer fails closed before overwriting modified scaffold cells, rejects custom/old Weekly windows and formulas in date cells, never clears content, and preserves Cohorts spill/outside ranges; independent P2 review closed with no new findings.
- [x] Required exact-name Sheets tabs coexist with canonical source tabs via five read-only aliases; Configuration and Error Log schemas are initialized. Error Handler projects eight allowlisted fields to its pinned sink. Error Handler SHA `B889AA6212C14902197C5A1A0F742933581A5864B8A9D295220B3B428DD8D5DF` passed exact-hash n8n production-trigger privacy fixtures. Manual/editor runs can retain synthetic raw payload, so they must remain synthetic-only. Live Sheets writes/formulas remain open.
- [x] Latest full local run passes 115 Node tests with Chrome E2E included and zero skips; macOS shell operations pass 6 assertions.
- [x] Isolated upstream n8n 3.4.4 Lead Intake execution verified the four draft/metric branches and a retry seeded with `event_type=sent_manual`; independent database audit confirmed five successful executions, one response per path, all workflows inactive, no credential rows, and pinned Sheets outputs only. Runtime hash matches the current workflow export; no live Sheets write occurred.
- [x] Profile URL helper requires the exact credential-free HTTPS Instagram origin with no non-default port; lookalike schemes/ports/credentials are rejected.
- [x] Both inactive workflows imported/exported in isolated n8n 2.50.7; official upstream 2.50.7/3.4.4 Sheets-node contracts verified.
- [x] n8n 2.50.7 loopback health smoke check passed; no credentials or workflows were configured in that runtime.
- [x] Windows and macOS operation/backup scripts added; Windows archive fixture and Git Bash shell fixture pass. A disposable Windows n8n 3.4.4 source-build user-folder backup/restore rehearsal passed; native macOS and target-runtime restore remain unverified.
- [x] Loopback-only mock n8n fixture and browser harness independently reviewed; no remaining P1/P2 finding in the reviewed harness.
- [x] Meta metric documentation checked against current official references; Business Discovery and public-field limitations are documented.
- [x] All five product workflow exports set success/error `none`, manual false, and progress false; static tests cover each export. Native n8n 3.4.4 production failure/Error Workflow run on isolated `EXECUTIONS_DATA_PRUNE=false` confirmed transient raw source input, no sentinel in the Error Workflow row, one safe eight-field recorder result, and zero execution rows/data after completion. Manual/editor run still retains synthetic payload in a soft-deleted row. Latest B889 allowlist rebuild passed static checks; corrected-hash native run and target runtime policy remain open.
- [x] C8 Dashboard/Weekly/Cohorts include follower distribution, draft-to-send funnel, exact-linked reply metrics, and response-time metrics. Fixed empty FILTER/COUNTUNIQUE formulas counting as one, aligned weekly qualified/converted snapshots to created-in-week leads, and tightened identity-guard regressions. Independent review approved the revised formulas; manual live Sheet checks confirmed zero sends + blank reply rate and one send + zero replies = reply rate 0. The direct local reporting initializer and live formulas are now verified; the separate n8n writer remains an open architecture gate.
- [x] Correct the current Chrome contract in the acceptance records to the exact 17 fields; earlier 7-/9-field results are now labeled superseded. Extension-to-mock E2E directly verifies the 17-key object; actual CFT popup-to-local-proxy-to-native Lead Intake webhook passed once with HTTP 200 and all normalized assertions. Sheets outputs were fixture-pinned, not live.
- [x] Initialize `outreach-system` as a standalone local Git repository on `codex/instagram-outreach-crm`; original no-remote status was superseded when the client later selected and authorized the private GitHub remote. Ignore rules exclude local n8n data, databases, backup ZIPs, `node_modules`, and secrets.
- [x] Close the scoped security P2s: public Meta callback is gated on an external rate-limited HTTPS proxy; backup scripts require explicit stopped-runtime and protected-destination attestations and disclose that archives remain unencrypted. Independent security re-review found no remaining P1/P2 in its source scope; final runtime/client acceptance is still open.
- [x] Cross-platform operation fixtures after backup attestation changes: Windows PowerShell passes 9 assertions; Git Bash syntax and safety fixtures pass 6 assertions. Native macOS `ditto` archive creation remains unverified.

- [x] Reject impossible ISO dates in C1 `capturedAt`, `profileCapturedAt`, and stored ratio-observation timestamps; Feb-30/leap-year regressions and source/export parity pass locally and in corrected Lead Intake/Profile native fixtures.
## Verified — latest native integration and closeout

- [x] Commit the complete 122-file product/evidence snapshot to local branch `codex/instagram-outreach-crm` (`cb87439017e886cd68eac939b8eae6eb7490894a`); this is historical baseline evidence. The client later authorized private publication; the active Mac handoff is verified on GitHub at the current branch head recorded below. Ignore rules exclude environment secrets, n8n data, databases, ZIP backups and dependencies; the sibling upstream n8n checkout remains unchanged.
- [x] In isolated upstream n8n, verify the initial-draft retry with a pre-existing `event_type=sent_manual` row; event type, human-edited draft, sent text, approvals, outcome, notes and timestamps persisted under the stable ID, and independent DB review confirmed the run.
- [x] Benchmark Qwen2.5 1.5B and Llama 3.2 1B on the fixed 24-case fixture; neither passed the 85% accuracy and 100% opt-out recall gates, so the deterministic rules remain the only classifier. Reports are saved under `docs/ollama-*-eval.json`.
- [x] Current Meta workflow integration independently audited on n8n 3.4.4 at SHA `DA9B8BD3E7BC301519F7754FCD0B734BA494CA4EBF9F27FEF0930F7C2985193C`: positive draft, opt-out suppression/cancellation, human-reviewed retry, 24/24 classifier parity; four executions each returned once. All workflows inactive, zero credentials, fixture writes blocked, runtime stopped and ports free. Live Meta/Google integrations remain unverified.
- [x] Wire validated popup `cohort` and `initialDraft` into Lead Intake and OutreachHistory: formula-safe values, one stable `draft_created` row, blank-draft skip, preserved cohort on blank retry, and retry preservation of human edits/approval/sent fields. Independent P2 review caught and closed `event_type` regression; local workflow tests pass. Independent isolated n8n execution and database audit are complete.
- [x] Run frozen Meta `ED7387FB89A95179FDC78A3BA6234B1FE76542DC1B07878F36A50A4CC89EEFB2`, Profile `834D03594A459366C50B21ED7C5B0D6D645EC789541014FDCC459988BA885EA6`, and Error Handler `B889AA6212C14902197C5A1A0F742933581A5864B8A9D295220B3B428DD8D5DF` in isolated upstream n8n 3.4.4. Meta passed 12/12 once-response cases; Profile/Error passed 7/7 unique/duplicate/missing-ID/error-projection cases; root independently inspected hashes, SQLite, inactive states, credential rows and shutdown.
- [x] Independently re-review current Meta source/export SHA `ED7387FB89A95179FDC78A3BA6234B1FE76542DC1B07878F36A50A4CC89EEFB2`: opt-out priority across both event orders and strict configured-date timestamp parsing pass source review, 17/17 focused tests, and 12/12 native n8n executions.
- [x] Reject impossible ISO calendar timestamps in C3 exact-link latency calculations; regression preserves exact reply linkage but leaves latency blank/unknown. Latest Meta export native n8n verification passed both valid and invalid date fixtures.
- [x] Verify C6 post-run retention in the supported production failure path on isolated no-prune n8n 3.4.4; keep real business payloads out of manual/editor runs. Target policy and shared-instance behavior remain to be confirmed.
- [x] Rebuild Error Handler workflow/node allowlists from the current final graph exports; B889 static tests pass 6/6 and exact-hash native error projection passed, including unknown-node mapping and exactly eight safe fields.
- [x] Fix C7 rename partial-write recovery by persisting idempotent UsernameHistory before mutating Leads. Corrected Lead Intake SHA `1E5DA352DBB414494FE5A8BA06754EB8B715B7BBC0F54981F0E78612C9EDA0BE` passed n8n 3.4.4 rename/replay/conflict, history-first retry, strict dates, and native Chrome popup→production-webhook mapping. Profile Enrichment SHA `834D03594A459366C50B21ED7C5B0D6D645EC789541014FDCC459988BA885EA6` passed exact-hash native unique/duplicate/missing-ID no-write checks and stable `lead_id` upsert. Target concurrency, shared Sheets non-atomicity, and true multi-device serialization remain open.
- [x] Fix C5 same-contact batch opt-out outcome mismatch and event-order precedence: both native event orders persist `suppressed_no_contact`, cancel pending drafts, and create no draft upsert.
- [x] Complete C4 message-specific summary/date output with strict explicit/event-anchored timing, ambiguous timing blank, and opt-out suppression; ED7387 source, independent review, 27 fixtures, and 12 native runs pass.
- [x] Resolve the corrected native Profile Enrichment duplicate-row fixture; duplicate username and missing lead ID both fail closed before Meta/Sheets writes.
- [x] Close C8 P2 findings and independently re-review Sheets formulas against local mirror and duplicate-event fixtures; live Sheets formula execution remains open.
- [x] Verify corrected exact-hash Lead Intake, Meta, Profile Enrichment and Error Handler exports in isolated upstream n8n 3.4.4 with fixture-pinned external writes; 17-field Chrome popup payload reached Lead Intake production webhook once and returned HTTP 200. Full evidence is in `TEST_REPORT.md`; these fixtures do not verify live Sheets.
- [x] Independently review the clean production-trigger Error Handler privacy run and reconcile the earlier synthetic diagnostic; clean run had one safe 8-field row, no sentinel in its event log, and zero completed execution/data rows. Manual/editor retention remains documented.
- [x] Record the final independent Client Representative C1–C10 verdict, reconcile it into `GOALS.md`, and list remaining gates in `REVIEW_LOG.md`. The verdict is conditional rejection for deployment; actual human client acceptance remains required separately.

## Active

- [x] Repair and verify reporting empty-set semantics end to end: implementation, independent review, full local regression, and two live disposable-Sheet cases complete. Continue the external authorization/hardware acceptance gates below; the overall project is not complete.

## Pending / blocked on external authorization or hardware

- [x] Run synthetic lead and manual-outreach writes through the local CRM service to the newly authorized Google Sheet, verify live readback including metric provenance, then remove test rows and verify cleanup (2026-12-25; evidence in `TEST_REPORT.md`).
- [x] Initialize live Dashboard, Weekly, Cohorts, and compatibility views through the local CRM Sheets client; verify generated formulas and empty-workbook values, then run the initializer again to verify safe idempotence (2026-12-25; `TEST_REPORT.md`). The Apps Script editor itself remains unused.
- [ ] Meta app/account authorization, documented permissions/access level, HTTPS callback and authorized event delivery.
- [ ] Native macOS runtime/install checks and a real 8 GB performance profile; hardware is unavailable in this environment.
- [ ] Confirm the actual target n8n runtime/channel, target-runtime restore, retention policy and concurrency behavior; no target instance or credentials are configured here. Verify one dedicated CRM n8n instance is the sole Sheets writer, its production limit is 1, and two simultaneous synthetic production webhook submissions for one new canonical username produce exactly one stable lead row. Manual/CLI/second-instance writes bypass this serialization and must not run concurrently.
- [ ] Verify Chrome toolbar activation on the user's installed Chrome profile; prior computer-use binding failed, so toolbar action is not verified.
- [ ] Obtain actual human Client Representative acceptance against the completed evidence. The internal independent reviewer conditionally rejected business deployment pending the remaining external gates documented in `REVIEW_LOG.md`; no live account is authorized.

## Release boundary

Do not activate production workflows, change live Sheets/business data, expose n8n, or send messages. Any live deployment requires final client approval. No mandatory paid service may be introduced.

- [x] Verify Google Sheets account access in the existing signed-in browser session; create a new disposable spreadsheet and visibly write one synthetic header/lead row. This validates only the UI and Google storage, not the n8n connector or workflow.
- [ ] Connect the Google Drive/Sheets app connector or provide an authorized n8n Google credential so the workflow can write directly to a disposable spreadsheet and formulas can be verified. Current check found no available workspace connector connection/request, the connector is available but not installed, and no local n8n process/listener is running on the documented test ports.

## Verified continuation — 2026-12-09, Windows listener preflight and extension discoverability

- [x] Replaced the blocking Windows listener inspection with a bounded 3-second `netstat` subprocess and strict fail-closed parsing. It recognizes exact-port IPv4/IPv6 listeners and known TCP states; empty/unrecognized output, command errors and timeout cannot be mistaken for a free port. Timeout regression confirms the child process is terminated.
- [x] Independent architecture re-review found no P1/P2; focused PowerShell suite passes 15 assertions and actual host inspection reports no listener on port 5678. Git Bash safety suite passes 6 assertions; current Chrome-enabled Node suite passes 68/68 with zero skips.
- [x] Extension install docs now tell operators to pin Outreach Lead Logger from Chrome's puzzle-piece Extensions menu; independent Client Representative review approved the instructions. Physical toolbar use remains unverified.
- [ ] Remaining gates are live n8n-to-Sheets integration, authorized Meta callback/account, selected target runtime, native macOS and actual 8 GB hardware, physical toolbar interaction, and human client acceptance. No business workflow was activated.

- [ ] Physical Chrome toolbar click was attempted again on 2026-12-09 using isolated CFT 158.0.8127.107 + loopback mock. Windows Computer Use window-handle capture again failed before interaction; no submission occurred. The exact process tree and mock were stopped, profile retained; automated popup E2E remains green.

## Verified continuation — 2026-12-15, Mac handoff and local regression

- [x] Private GitHub handoff verified: `Aahantrikha/instagram-outreach-intelligence` is private, default branch `codex/instagram-outreach-crm`. At initial verification, commit `4fb09f7a61561e93b503ecc10806f176cde48bb8` was the branch head; the corrected Mac instructions and updated evidence are included in this continuation's follow-up push. Repository contains 124 tracked files including all seven project records and `MACBOOK-HANDOFF.md`; credentials/business data are excluded.
- [x] Fixed handoff test command referencing absent `scripts/ops-common.sh`; independently identified during Mac handoff review. Remaining `bash -n` targets all exist.
- [x] Re-ran current Node suite with Chrome for Testing 158.0.8127.107: 68/68 passed, zero failures/skips; CFT popup-to-loopback mock E2E executed. Windows PowerShell operations suite: 15 assertions passed. Git Bash safety suite: 6 assertions passed; shell syntax checks passed.
- [ ] Live n8n-to-Sheets and Meta gates, target n8n/credential/retention/concurrency review, native macOS and 8 GB device checks, physical toolbar interaction, and human client acceptance remain open. Do not mark the goal complete.

- [x] Independent architecture and n8n reviews confirmed sequential retries are idempotent but Sheets lookup-then-upsert is not transactional under concurrent writers. The existing Windows/macOS launchers set production concurrency to 1; do not claim multi-writer safety. The deployment checklist now requires one authoritative writer plus an exact-target concurrent synthetic webhook acceptance case.

## Active goal status

**Active; not complete.** Local Google OAuth, CRM workbook creation, canonical header setup, synthetic direct lead/outreach write-readback, and live reporting formulas are verified. Continue with Meta path/authorization, actual 8 GB Mac Neo workload, supported-runtime and target integration checks, and human acceptance. No live Meta event or 8 GB test has been performed.

## Continuation — 2026-12-25

- The full local suite passed 133 tests with 0 failures and 1 skipped Chrome for Testing E2E (`CHROME_FOR_TESTING_PATH` is unavailable). This Mac has Node 26.15.0, outside the documented Node 20.19–24.x range.
- The direct local CRM benchmark and constrained-heap stress evidence is recorded in `TEST_REPORT.md`; it is from a 32 GB MacBook Pro and does not satisfy Mac Neo acceptance.
- The GitHub repo has no open issues or pull requests. Local branch and remote head are synced at `e650a59`.
- OAuth remains at the account-holder policy agreement step. The extension-to-Sheets live path, Meta, Neo, and human release acceptance remain open.

## Continuation — 2026-12-25, direct Sheets integration

- [x] Completed Google OAuth locally, created the CRM workbook, and initialized/checked all 13 canonical tabs and headers.
- [x] Verified synthetic lead metric/provenance and manual-outreach write/readback against the live Sheet through the local CRM service; removed all synthetic test records and confirmed cleanup. See `TEST_REPORT.md` for exact assertions.
- [x] The direct local CRM reporting initializer replaced the need to depend on the Apps Script editor for this product path. It writes the same formulas from `scripts/setup-reporting.gs` through the existing Sheets OAuth client, fails closed on non-scaffold content, and passes a live exact rerun.
- [ ] Keep Meta, target n8n runtime/concurrency, 8 GB Mac Neo, physical toolbar activation, and human client acceptance as separate open gates. No real prospect data or message was used or sent.

## Continuation — 2026-12-25, live reporting scaffold

- [x] Added `backend/setup-reporting.cjs` and a fail-closed/idempotent reporting initializer that reuses formula functions from `scripts/setup-reporting.gs`; it requires UTC and matching canonical headers and refuses non-scaffold data/formulas before writing.
- [x] Corrected the 100,000+ follower formula so it has no unsafe numeric upper bound. Added migration tolerance for Google's rounded legacy formula and its normalized alias formulas.
- [x] Ran the initializer against the authorized CRM workbook twice. Live API readback verified 18 total tabs, 5 compatibility views, 19 Dashboard metrics, 52 Weekly rows, 500 Cohort rows, 38/676/10,501 formulas, UTC timezone, zero formula errors, and zero initial metrics.
- [x] Full local Node suite: 135 passed, 0 failed, 1 skipped (Chrome for Testing path not configured). Focused reporting setup tests: 2 passed.
- [ ] Meta account permissions/event, 8 GB Mac Neo, supported Node runtime on target, physical Chrome toolbar use, target n8n runtime/serialization, and human acceptance remain open.
