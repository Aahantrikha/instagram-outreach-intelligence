# Progress

## Latest continuation — 2026-12-24, stable local extension origin

Added a stable public Manifest V3 key so the extension ID no longer depends on its checkout path. Added a regression test that parses the SPKI key, derives Chrome's 32-character ID, and matches it against `.env.example` (1/1 passed). Configured the ignored local `.env` with this non-secret ID. OAuth client, Sheet ID, and refresh token remain absent. The handoff now warns an older unpacked installation must be reloaded after the ID change.

## Latest continuation — 2026-12-24, safer Google OAuth setup choice

Updated the Mac handoff and deployment checklist to recommend Google Auth Platform Personal mode for this single-user CRM, explain its one-way mode choice and owner-only authorization, and distinguish External/Testing's seven-day refresh-token expiry. This reduces the chance the user chooses an unsuitable audience mode while configuring the Google OAuth client. No Google account or credentials were used; local settings are still unconfigured.

## Latest continuation — 2026-12-24, current integration readiness

Following the user's direction to set aside Neo access, checked local integration readiness without printing secret values: `.env` has no configured Google OAuth client, Sheet ID, extension ID, or Meta token/secrets, and the separate Google refresh-token file is absent. No live integration can run until the Google Desktop client and extension ID are entered locally; Meta access needs separate authorization. The exact state is recorded at the top of `TEST_REPORT.md`.

## Latest continuation — 2026-12-24, Google Sheets scope recheck

Confirmed the selected OAuth `drive.file` scope is Google's recommended non-sensitive per-file Sheets scope and is explicitly accepted by `spreadsheets.create`. This validates the least-privilege design for creating a new CRM sheet. It does not verify OAuth or live Sheet behavior; no credentials or calls were used. Details and sources are in the latest Test Report entry.

## Latest continuation — 2026-12-24, official Meta contract recheck

Verified the local Business Discovery request against Meta's current official endpoint reference and overview. The local caller-ID/target-username request shape and v27 follower/media fields match the official example. The endpoint-specific page requires Facebook Login with the listed permissions and supports other Business or Creator targets; documentation remains inconsistent about Unified Login, so the implementation does not depend on it. This is documentation evidence only; live permission approval and API behavior remain unverified. Sources are recorded at the top of `TEST_REPORT.md`.

## Latest continuation — 2026-12-24, CRM acceptance recheck and resized tabs

Reviewed the requested Instagram prospect workflow evidence: synthetic extension-to-local-service intake persists available profile fields and a follower observation with provenance, manual outreach events are recorded with stable retry IDs, and the Sheets CRM maps these records to workbook tabs. Focused Google Sheets tests passed 15/15, including a new resized-tab case where metadata reports one row and the client appends one row before writing row 2. Full Node v24.24.0 serial suite under a 128 MiB V8 old-space cap passed 132, failed 0, skipped 1 because Chrome for Testing was not configured in this run. Existing separate CFT full browser evidence is recorded below. No credentials, real prospects, messages, live Meta/Google calls, installation, or deployment were used. Live Meta and Google OAuth/Sheets remain unverified; the actual 8 GB Mac Neo is not available for measurement.

Ran the offline HTTP benchmark on Node v24.24.0: 250 synthetic leads plus 250 manual outreach events, 1,250 history rows, 708 ms total, 1.96 ms p95, and 136.4 MB peak Node RSS on this 32 GB MacBook Pro. The benchmark uses in-memory Sheets and makes zero live Meta or Google calls; it does not verify Neo memory pressure or live Sheets latency.

Ran the 1,000-lead stress variant on the same host: 1,000 synthetic lead captures plus 1,000 manual outreach events, 5,000 history rows, 9,636 ms total, 8.95 ms p95, and 268.5 MB peak Node RSS. `--max-old-space-size=128` was set; the benchmark reported a 320 MiB V8 heap limit. This is an offline single-process workload, so it does not verify the combined Chrome/service footprint or 8 GB Neo behavior.

## Latest continuation — 2026-12-24, OAuth loopback and PKCE correction

Reviewed Google's current Desktop OAuth guide and found that the local flow used a path-suffixed loopback redirect and lacked PKCE. Changed the redirect to the bare `http://127.0.0.1:<port>` URL and added a per-request S256 verifier/challenge. OAuth tests passed 2/2; full Node 24 constrained suite passed 131 with one expected Chrome skip. No real client, credentials, consent, or Google API call was available or used.

## Latest continuation — 2026-12-24, supported-runtime browser E2E

Ran official Chrome for Testing 159.0.8154.112 with Node 24.24.0 after the latest Sheets and backend changes. Full serial suite passed 132/132 with no skips under the 128 MiB V8 old-space cap. The synthetic browser flow passed through authenticated header preflight, lead retry, and manual saved-draft-to-sent logging. Temporary browser files were removed after the process exited. Live Google/Meta, toolbar activation, and the 8 GB Mac Neo remain unverified.

## Latest continuation — 2026-12-24, validate before structural changes

Reordered Sheets batch validation so an oversized out-of-grid payload cannot append rows before being rejected. A regression confirms there are zero API calls in that case. Google Sheets tests passed 14/14; full constrained Node 24 suite passed 131, failed 0, with one expected Chrome E2E skip.

## Latest continuation — 2026-12-24, fail-closed growth regression

Added coverage for a denied Sheets grid expansion: the client returns a sanitized failure and never issues the values write past the existing grid. Focused Google Sheets tests passed 13/13. Full constrained Node 24 suite passed 130, failed 0, with one expected Chrome E2E skip. Live Sheet growth remains unverified.

## Latest continuation — 2026-12-24, Google Sheets grid growth

Closed the 1,000-row tab-capacity gap for direct API writes. The client now checks grid metadata only when a write goes past row 1,000/current known capacity and extends the affected tab before writing. A synthetic test covers Leads row 1,001 and MetricHistory row 4,001 and confirms a repeat write avoids another metadata read. Full constrained Node 24 suite passed 129 with one expected Chrome E2E skip. Live dimension growth/writeback still requires the user's Google OAuth and new disposable Sheet.

## Latest continuation — 2026-12-24, compact Sheets row lookup

Changed CRM writes to scan compact lead identity columns and history keys, then fetch the complete row only for a matched lead. This avoids reading every full lead row on each request while retaining fresh reads and no stale cache. Added regression coverage for range selection and selected-row fetches. Focused suites passed 18/18; full Node 24 constrained suite passed 128 with one expected Chrome skip. The corrected in-memory 1,000-lead/1,000-outreach benchmark improved from 34.7s to 10.6s (p95 25.94ms to 9.87ms); peak RSS stayed around 268MB. Existing-lead operations now incur an extra targeted Sheet read, so live Sheets latency remains a required check. Neo, live integrations, and Chrome E2E remain open.

## Latest continuation — 2026-12-24, constrained Node 24 stress run

Completed the documented 1,000-lead benchmark on Node v24.24.0 with a 128 MiB old-space cap: 1,000 synthetic lead saves plus 1,000 manual outreach events and 5,000 history rows in 34.7 seconds; 25.94 ms p95 and 266.5 MB peak Node RSS. This is an in-memory Sheets run on the 32 GB MacBook Pro with no Chrome or network API, so the target Mac Neo and live Sheet behavior remain unverified.

## Latest continuation — 2026-12-24, supported Node runtime check

Found Node v24.24.0 already bundled in the local ChatGPT app and used it without installing software. The complete synthetic suite passed 127 tests, failed none, and skipped the Chrome for Testing case because CFT was not configured. Under `--max-old-space-size=128`, the 250-lead/250-outreach benchmark took 1.71 seconds, with 143.2 MB peak Node RSS and 4.87 ms p95. This confirms the local CRM path under the documented Node runtime range on the 32 GB MacBook Pro; it does not verify the 8 GB Neo or live integrations.

## Latest continuation — 2026-12-24, acceptance pass and fresh benchmark

Rechecked the current suite under a 128 MiB Node old-space cap: 127 passed, 0 failed, and the one Chrome for Testing E2E test skipped because no CFT executable was configured for this run. The existing report retains the separate Chrome-enabled 128/128 result. Ran the offline 250-lead/250-outreach HTTP benchmark: 1,250 history rows in 1.61 seconds, 92.7 MB peak Node RSS, and 4.35 ms p95 on the 32 GB MacBook Pro. The benchmark uses in-memory Sheets and makes no Google or Meta calls. Actual Sheets, Meta, toolbar activation, and 8 GB Mac Neo remain unverified.

## Latest continuation — 2026-12-24, browser suite under Node heap cap

Ran the complete 128-test suite serially with official Chrome for Testing 159.0.8154.112 while limiting Node V8 old-space to 128 MiB: 128 passed, 0 failed, 0 skipped. This includes the local CRM browser flow, status check, lead retry, and sent-draft logging. Chrome and system memory were not capped; host was still the 32 GB MacBook Pro. Temporary CFT files were returned to Trash. Actual Neo, live Sheets, and Meta checks remain open.

## Latest continuation — 2026-12-24, call-note regression coverage

Added a direct CRM test proving a call note remains a non-send event, does not count as a sent draft, and does not change the lead's sent-contact timestamp/status. Focused store tests passed 11/11; full local suite passed 127/128 with no failures and one expected CFT skip (the earlier CFT-enabled run passed 127/127 before this test-only addition). Shell safety remains 6/6.

## Latest continuation — 2026-12-24, complete Chrome E2E and full suite

Ran the updated extension flow in official Chrome for Testing 159.0.8154.112 using an isolated temporary profile and in-memory Sheets. The browser test passed through the authenticated status check, lead save/retry, and manual saved-draft-to-sent logging. The complete suite then passed 127/127 with no skips; macOS shell safety passed 6/6. Fixed a stale status assertion and added `checkConnection` to the test CRM wrapper. The CFT files were moved to macOS Trash after testing. This remains synthetic evidence: live Google Sheets/Meta, actual 8 GB Mac Neo performance, and physical toolbar interaction are open.

Ran a constrained 1,000-lead + 1,000-outreach benchmark under `--max-old-space-size=128`: 5,000 history rows in 21.8 seconds, 15.77 ms p95, 155.8 MB peak process RSS (V8 reported 224 MiB heap limit). The serial full suite also passed under that Node heap setting with 126 pass and one Chrome skip. These are not combined Chrome or Mac Neo measurements.

Checked current setup state without printing secrets: `backend/.env` exists, but the OAuth Desktop client, Sheet ID, and Chrome extension ID are not configured. No connected Google Sheets document session is available in this chat, so live workbook acceptance still needs the user's local OAuth setup.

## Latest continuation — 2026-12-24, direct manual outreach tracking

Closed a workflow gap in the direct CRM: the popup can now record a message a person already sent, a call note, or another outreach action. Authenticated local writes are idempotent for exact retries, update `last_contacted_at`, and never send messages. A saved initial draft can be marked sent in place, preserving the draft and supporting draft-to-send reporting; the synthetic reporting check gives one sent draft, zero pending, and a 100% rate. At this earlier checkpoint, the browser fixture had not yet been rerun; the later Chrome for Testing run is recorded above. Live Google, Meta, and actual Mac Neo checks remain open.

Extended the offline benchmark to exercise both lead capture and manual outreach. On this 32 GB MacBook Pro/Node 26, 250 leads plus 250 synthetic outreach events wrote 1,250 history rows in 1.49 seconds, with 91.2 MB peak Node RSS and 3.99 ms p95. Outreach timestamps are required to keep retry IDs stable. This doesn't establish behavior on the actual 8 GB Neo or with Chrome/live Sheets.

## Latest continuation — 2026-12-24, local acceptance check

Added an authenticated fake-HTTP integration proving the CRM read-only Sheet preflight uses the Google Sheets client, requests the exact Leads header range with a synthetic bearer token, and sends no write body. Current full suite: 123 tests, 122 passed, 0 failed, 1 skipped because Chrome for Testing is not configured. Focused Sheets/CRM tests pass 18/18; macOS shell safety passes 6/6; `git diff --check` is clean. No credentials, real prospect data, external messages, or external APIs were used. Live Meta/Google and actual 8 GB Mac Neo + Chrome acceptance remain unverified.

Added a Mac handoff section with the exact local OAuth → workbook creation → read-only connection check → synthetic lead readback sequence. This closes a setup-instruction gap; it does not replace the still-required authorized Google test. Node 24 is not present in this environment, so no supported-runtime rerun was attempted and no runtime was installed.

## Earlier continuation — 2026-12-24, read-only Google Sheet preflight

Added a token-authenticated, read-only `/api/status` path that fetches the complete Leads header range and rejects a mismatched workbook. The extension’s connection check now verifies local service reachability first, then verifies the Sheet schema when the local token is entered; it does not write a lead. Fake-backed popup, route, and Sheets tests pass. The local OAuth file contains placeholders only; no real Google/Meta calls were made.

## Latest continuation — 2026-12-23, browser E2E and acceptance record cleanup

Latest Chrome-enabled suite uses Chrome for Testing 159.0.8154.112 in an isolated profile: 120 passed, 0 failed, 0 skipped on both Node 26.15.0 and documented Node 24.24.0. The browser test checks local CRM health, then exercises the direct CRM server with in-memory Sheets and retries a synthetic write failure, verifies the seeded lead keeps its stable ID, and confirms an unsent draft is recorded. DevTools grants `loopback-network` to the test extension; an interactive first-run permission prompt and physical toolbar click remain unverified. The popup now detects explicit Chrome denial and explains how to restore access without clearing the lead form; it also offers a token-free CRM health check before lead entry. OAuth startup rejects untouched example placeholders locally. The owner-only `.env` template is present but still has no credentials. On Node 24.24.0, the offline 250-lead baseline used 143.7 MB peak RSS; the 1,000-lead/4,000-history run under a 128 MiB old-space cap completed at 271.3 MB process peak RSS and 22.03 ms p95. Both used this 32 GB MacBook Pro, in-memory Sheets, and no Chrome/live API, so neither replaces the actual Neo + Chrome + Google acceptance run.
The full Chrome-enabled Node 24 suite also passed 120/120 with a 128 MiB V8 old-space cap and serial test execution; Chrome and total system memory were not capped or measured.

Added a repeatable offline CRM benchmark. On Node 24.24.0/32 GB MacBook Pro: 250 leads/1,000 history rows used 143.0 MB peak RSS in 540 ms (2.08/3.27 ms p50/p95); 1,000 leads/4,000 history rows used 272.5 MB peak RSS in 6.47 s (6.46/11.76 ms p50/p95). These synthetic runs include in-memory Sheets cloning and no Chrome/live API; actual 8 GB Mac Neo acceptance remains open. Native macOS shell checks pass 6/6. Corrected stale task/setup records: direct official profile enrichment is implemented, Chrome E2E is no longer pending, and setup explains how to set the OAuth values and extension ID. Google OAuth/live Sheet remains unverified.

Constrained-heap follow-up on this 32 GB Mac: Node 26.15.0 with `--max-old-space-size=128` completed 1,000 leads/4,000 history rows in 6.80 s, 12.86 ms p95, 154.7 MB process peak RSS; actual V8 heap-size limit was 224 MiB. Updated benchmark JSON to report the runtime heap limit. This remains Node-only synthetic evidence, not the Mac Neo + Chrome + live Sheets test.

## Earlier continuation — 2026-12-23, complete local Meta draft context and shared write serialization

Ported the context-aware draft composition path into the direct Meta CRM, including verified lead name, prior inbound count, prior manual send timing, strict follow-up-date checks, operator-approved configuration, one-question/no-question policies, and safe fallback notes. A test compares a representative direct draft byte-for-byte with the existing n8n source. Manual profile capture remains direct; official Business Discovery profile enrichment remains optional n8n functionality.

Fixed cross-route Sheets append races by passing one write queue to both extension lead saves and Meta event processing. Added queue recovery and ordering coverage. Full Node suite is now 107 passed, 0 failed, 1 skipped because no Chrome for Testing path is configured; `sh tests/ops-safety.sh` passed 6 assertions; backend syntax and `git diff --check` passed. A 1,000-event synthetic batch measured 68,878,336 bytes maximum RSS (~65.7 MiB) on this 32 GiB Apple M1 Max. This does not establish behavior on the target 8 GB Mac Neo or with live Google API latency/data volume.

Setup checklist and operations docs now describe the direct no-n8n path. Live gates remain: local Google OAuth setup, new workbook creation/readback, live Sheets writes/formulas, Meta secrets/permissions and HTTPS proxy delivery, target-device performance run, and Chrome toolbar acceptance. No external Google/Meta data was touched.

## Latest continuation — 2026-12-15, direct Meta-to-Sheets path

Moved signed Meta callback event processing into the local CRM so message/read-receipt ingestion no longer needs n8n. It handles raw-body HMAC verification, opaque receipt dedupe, server-side triage before formula escaping, exact account/user identity mapping, exact sent-MID reply linkage, retry-safe event/outreach upserts, human-review preservation, and negative/opt-out draft suppression. It starts from `start-crm.cjs` only when both Meta secrets are configured. Direct context-aware draft personalization has representative parity coverage; official-API profile enrichment remains optional n8n functionality.

Testing caught and fixed two issues: formula-leading text had been escaped before classification, and multi-event batches reused the same destination row. A signed HTTP-to-fake-Sheets end-to-end test now verifies the complete callback, mapping, exact reply linkage, receipt, and draft path. A synthetic 1,000-event batch passes in bounded 100-range Sheets writes; `/usr/bin/time -l` measured 73,121,792 bytes peak RSS (~70 MiB) on the current Apple M1 Max/32 GiB Mac. This remains synthetic current-host evidence, not an 8 GB Mac Neo result or live API measurement.

Verification: full Node suite 101 passed, 0 failed, 1 skipped (Chrome for Testing path missing); six shell safety assertions pass; backend syntax and `git diff --check` pass. No Google OAuth, live Sheet, Meta secrets/callback, public HTTPS proxy, or target 8 GB device was available. No external data was changed.

## Latest continuation — 2026-12-15, no-n8n Sheets CRM prototype

Started a direct, lightweight Google Sheets path for lead capture. Added a dependency-free Node loopback server, Google OAuth desktop flow, token refresh, protected local credential storage, workbook creation from all 12 checked-in CSV schemas, and lead persistence for Leads, MetricHistory, UsernameHistory, and OutreachHistory. Lead updates preserve unknown/manual fields and stable IDs; verified renames require history; drafts remain unsent. Each lead mutation uses one Sheets value batch. The server enforces a per-install extension origin and random API token and reads only lead rows plus history identifiers needed for deduplication. The extension now defaults to the local CRM but retains its n8n webhook compatibility URL.

The new service path is synthetic/mock-tested, not live-connected. Google Drive/Sheets connector discovery returned `DISABLED_BY_ADMIN`, and computer control could not access the user's Chrome session. The user selected “create a new CRM Sheet”; `backend/create-workbook.cjs` now creates the spreadsheet itself once the user's OAuth Desktop client is configured locally. No Sheet was created in this turn, and no Google/Meta data was touched. Meta event ingestion and profile enrichment still use existing n8n workflows, so the entire project has not yet been migrated away from n8n.

Verification: focused local CRM/OAuth/API/workbook/extension suite passed 41/41; full `node --test tests/*.test.cjs` passed 95, failed 0, skipped 1 because `CHROME_FOR_TESTING_PATH` is not configured; shell safety fixture passed 6 assertions, shell/Node syntax checks passed, and `git diff --check` passed. A mock HTTP-to-Sheets process smoke peaked at 74,629,120 bytes RSS (~71 MiB) on the current 32 GiB Apple M1 Max; this is not a Mac Neo or real 8 GB workload measurement. OAuth, real workbook creation/writes/formulas, target Meta account, and 8 GB device remain open gates.

## Continuation — 2026-12-15, macOS checkout and export reproducibility

Authenticated GitHub CLI and cloned the active private branch to this workspace at `a54e205`. The first local regression run found three Profile Enrichment failures because generated workflow JSON embedded CRLF while canonical `.js` sources used LF. Normalized line endings in the Lead Intake, Meta Message Events, and Profile Enrichment builders, then regenerated the affected exports. A structural JSON comparison confirmed the two changed exports differ only by embedded CRLF-to-LF normalization.

On an Apple M1 Max MacBook Pro with 32 GiB RAM, Node 26.15.0, and Chrome for Testing 159.0.8154.59, the full Node suite passes 68/68 with zero skips, including the actual isolated extension popup-to-loopback mock E2E. `sh tests/ops-safety.sh` passes 6 assertions and the macOS shell syntax checks pass. The suite's initial three failures were fixed before the final run. This is native macOS evidence, but not the requested 8 GB target-device measurement; Node 26.15.0 is also outside the documented 20.19–24.x n8n runtime range. No local n8n command/runtime or Google Sheets connector is available; the Google Drive connector is disabled by admin in this environment. No live workflow, credential, spreadsheet, Meta account, or business data was used.

Follow-up compatibility check used official Node.js v24.24.0 for macOS arm64 after verifying its published SHA-256. The full Chrome-enabled Node suite again passed 68/68 with zero skips under this documented runtime range.

Repeated all three workflow builds and confirmed they made no further changes, establishing builder output repeatability on this macOS checkout. A code scan found no unimplemented TODO/FIXME markers in the implementation; the remaining gaps are the explicitly external integration/hardware/acceptance gates listed above.

Remaining product gates still include authorized n8n-to-Sheets writes and initializer execution, live Meta permissions/callback, target n8n version/concurrency/retention, real 8 GB device workload, physical Chrome toolbar activation, and human acceptance. Workflows remain inactive. The line-ending repair is local and uncommitted.

## Latest continuation — 2026-12-15, reporting empty-set repair

Audited the generated Dashboard, Weekly, and Cohorts count formulas after the live disposable Sheet showed `COUNTUNIQUE(FILTER(...))` could display 1 for an empty source. Fixed the shared formula builder to convert empty-filter row-count errors to zero before calling COUNTUNIQUE, added stable-ID guards, and synchronized local weekly qualified/converted snapshots with the created-in-week definition. A separate reviewer checked the exact change and tests with no remaining P1/P2.

Root independently ran the full Chrome-for-Testing suite (68/68, zero failures/skips), Windows operations (15 assertions), and Git Bash operations (6 assertions plus syntax checks). In the disposable Sheet, source-equivalent formulas yielded manual_sends=0 with blank reply_rate when no sends existed, and manual_sends=1 with reply_rate=0 for one synthetic manual send and no replies. Temporary send and diagnostic cells were cleared; only the previously entered synthetic lead remains. These were manually entered formulas, not Apps Script initialization or n8n workflow writes. Direct n8n-to-Sheets, credentials, Meta authorization, target n8n, macOS/8 GB hardware, toolbar, and human acceptance remain open.

The current checkout is published on the private GitHub repository `Aahantrikha/instagram-outreach-intelligence`, branch `codex/instagram-outreach-crm`. [`MACBOOK-HANDOFF.md`](MACBOOK-HANDOFF.md) gives the clone, local setup, validation, extension loading, and resume steps. The repository scan found no tracked credential file, private key, database, or backup archive; `backend/.env.example` is the only tracked environment file.

## Latest continuation — 2026-12-09

Re-read the acceptance/task/review records and refreshed the full local regression against the committed checkout. Chrome for Testing 158.0.8127.107 passed 68/68 Node tests, zero skips; Windows operations pass 15 assertions and Git Bash operations pass 6. One invocation mistakenly pointed the E2E at branded Chrome and failed its extension-load setup; rerunning with the retained official CFT binary passed. Remaining requirements still depend on live account credentials, target runtime details, physical hardware and human approval; see `TASKS.md` and `REVIEW_LOG.md`.

Tried the physical toolbar check in a fresh task-scoped Chrome for Testing profile. The computer-use helper returned one Chrome window but rejected state capture twice as belonging to Chrome; refreshing the window list once did not resolve it. Stopped the exact launched CFT process without clicking or submitting. The isolated temp profile remains because recursive cleanup is not attempted; the toolbar gap remains open.

## Latest continuation — 2026-12-07, operations/security and integration audit

- The product tree is now an independent local Git repository on `codex/instagram-outreach-crm`, with no remote configured. The sibling `../n8n` clone is unchanged at GitHub `n8n@2.50.7`; native n8n 3.4.4 fixtures use pinned upstream commit `a527b5e260da5c73392d90a6225169b4343ffabc`.
- Corrected acceptance records to say the Chrome popup emits exactly 17 fields; earlier 7- and 9-field browser records are historical. Root's Chrome for Testing direct-popup run passed 1/1; the independent Client Representative reran the full Node/Chrome suite at 68/68 with no skips. Physical toolbar click remains unverified.
- Root independently matched the retained Windows restore archive against the sanitized evidence JSON: 510,543 bytes, SHA-256 `40465DB5CAC72A6662472117BDEA39C4697B0E7D55BF7C887E58DB71A37A1855`. The archive is synthetic-only and unencrypted. Exact-path removal was rejected by automatic review; no alternate cleanup was attempted, and the fixture remains marked sensitive in `%TEMP%`.
- DevOps guidance now covers the one-way v2→v3 migration gate, precise zero stored credential records vs. 10 unbound workflow references, and protected backup handling. Backup scripts require explicit stopped-instance and protected-destination attestations; the ZIP remains unencrypted. Independent security re-review closed the two P2s after clarifying the external rate-limited HTTPS proxy requirement for any public Meta callback. Root reran the updated Windows suite (9 assertions) and Git Bash safety/syntax suite (6 assertions). No P1/P2 remains in that scoped review; it is not deployment approval.
- Exact-hash runtime work is complete and independently reviewed: the 17-field popup payload passed through a local proxy to Lead Intake's n8n 3.4.4 webhook; corrected Meta, Profile Enrichment, and Error Handler runs passed their synthetic native cases. Root checked hashes, SQLite, inactive workflow state, credential counts and shutdown. No live Google or Meta integration was performed. Concurrency remains unverified after the local recorder did not receive the diagnostic request.
- The clean Error Handler production-trigger run and earlier synthetic diagnostic are reconciled in `TEST_REPORT.md`; only the diagnostic's deliberately sentinel-bearing thrown error matched its event log. Manual/editor fixtures retained synthetic payloads, so they remain synthetic-only.
- Historical checkpoint (superseded by the later client-authorized private GitHub handoff): independent Client Representative review is complete with a conditional deployment rejection. The C1–C10 evidence and remaining external release gates are recorded in `REVIEW_LOG.md`; this internal verdict is not human client approval. At that checkpoint, local product sources and evidence were committed on `codex/instagram-outreach-crm` at `cb87439017e886cd68eac939b8eae6eb7490894a`, with no remote configured and nothing published.

## Latest continuation — 2026-12-07, release corrections and verification

Historical checkpoint — the C4/C5 source corrections were later verified on exact-hash n8n 3.4.4 in 12/12 runs; see the C5 closure entry below and `TEST_REPORT.md`.

Independent Profile Enrichment review found a P2: duplicate canonical usernames could select the first matching lead. The author changed lookup to return all matches, added fail-closed 409 handling for duplicate/missing stable IDs before API/Sheets writes, added a second merge guard, and changed upsert matching to the validated `lead_id`. Export SHA `834D03594A459366C50B21ED7C5B0D6D645EC789541014FDCC459988BA885EA6`; source review approved and focused tests pass 9/9. Corrected-hash native runtime verification remains active.

The corrected Lead Intake export SHA `1E5DA352DBB414494FE5A8BA06754EB8B715B7BBC0F54981F0E78612C9EDA0BE` passed isolated n8n 3.4.4 rename/replay/conflict, history-write failure/retry, all-field profile provenance, and strict calendar fixtures. Root inspected the retained assertions: history precedes lead mutation; C1 valid leap-day data yields four metric observations and a 4.0 ratio; invalid input dates fail closed; manual following count and stable IDs are preserved. These were pinned fixture outputs with no external writes, zero credentials, and no concurrency claim.

Historical checkpoint — the Error Handler allowlist was rebuilt after Profile graph changes; static tests passed 6/6 and exact-hash native projection verification later passed, as recorded in `TEST_REPORT.md`.

The full Chrome-enabled Node suite passes 68/68 with zero skips; Windows operations pass 8 assertions; Git Bash syntax and operations fixtures pass 5. The CFT test now optionally saves the synthetic popup screenshot at `docs/screenshots/extension-popup.png`; screenshot-specific E2E passes 1/1 and the image was visually inspected. It depicts the popup document, not a toolbar click or real account.

Root completed a Windows disposable n8n user-folder backup/restore rehearsal on upstream source commit `a527b5e260da5c73392d90a6225169b4343ffabc` (n8n 3.4.4, Node 24.13.0). The backup script archived a task-scoped imported inactive Lead Intake workflow; after extraction, `/healthz` returned HTTP 200 and export preserved the workflow name and inactive state. Credential export found zero credentials; post-shutdown export succeeded; the test process/ports were stopped and the default `.n8n` folder remained absent. This verifies a synthetic source-build folder, not the client's target install.

Historical checkpoint — the interim review rejected the stale Profile export/source mismatch. Corrected Profile, Meta, and Error Handler exact-hash native fixtures and the final independent conditional acceptance review have since been completed. Live Google Sheets writes/formulas, live Meta events, target runtime/concurrency, native macOS, actual 8 GB hardware, toolbar activation, and human client approval remain open.

## Continuation — 2026-12-07

Re-read all seven persistent project records and resumed from the C1/C3/C5/C6/C8 gaps. Independent acceptance review now confirms C1's manual-profile path, false verification and confirmed-empty bio semantics, 41-column schema, ratio/zero-denominator behavior, server-controlled provenance and popup retry timestamps; it found no P1/P2 issue. The same review closed the C5 source-level multirow fan-out issue and verified event-time filtering, while requiring native n8n execution before calling the context chain runtime-proven.

The Chrome-for-Testing E2E now asserts `manifest.action.default_popup` points at the tested popup and was rerun successfully against Chrome 158.0.8127.107. It verified the exact 17-field payload, retry preservation, in-flight duplicate-click suppression, failure messaging, and no-send ledger with a fresh profile. A toolbar click still is not automated: this build has no service worker, so the attempted `chrome.action.openPopup()` harness path was not usable; the passing test intentionally opens the declared popup document directly.

The isolated upstream n8n 3.4.4 Error Handler run passed its pinned safe-output assertion but failed the manual-run DB retention check: SQLite retained all ten synthetic raw sentinels in soft-deleted execution data despite `saveManualExecutions:false` and success/error `none`. The isolated database was retained, no credentials or external writes were used, and the runtime stopped cleanly. Exact 3.4.4 source confirms settings govern completed-run retention and do not prevent the initial execution-input write. A production-trigger synthetic failure is now verified under isolated no-prune settings: the raw source sentinel existed only while its workflow was active, the Error Workflow row had no sentinel, the safe eight-field recorder row arrived once, and both execution payloads were removed at completion. Manual/editor runs still retain payload and must remain synthetic-only.

C3 exact reply-to/original-outreach linkage and response latency source implementation passed independent review and focused tests. The reviewer found a P2 timestamp parser issue for impossible ISO calendar dates; correction and native runtime verification are active. The CRM remains inactive; no live Google Sheets or Meta access was used.

## Native C5 integration defect — 2026-12-07

The first isolated upstream n8n 3.4.4 run at F8E86D failed: with one eligible event, bundlers emitted 3/4/3 items, produced three partial-context drafts, and one ignored `avoid_offer_details`. The corrected A0331D2 export has now passed the native one-event and correct-shape two-event fixtures. Each event yielded one draft; grouped message/outreach/config arrays were `[3,2]`, `[4,2]`, and `[3,3]`; Avery/Jordan context and style stayed paired; the approved-summary sentinel was absent. All external nodes were pinned, no credentials were configured, and the run DB contained five execution rows with `data=[]` under the isolated no-prune test configuration. The malformed two-trigger-item diagnostic is retained but not treated as a product defect. Independent re-review and retry/opt-out runtime regression remain open.

## Continuation — 2026-12-07, C3/C6/C8 review results

Independent review closed both C8 formula/mirror P2s: formulas require exact linkage provenance and IDs, deduplicate event rows consistently with the local mirror, and corrected reporting tests pass. Live Sheets formula execution remains open. C3 linkage source and relay fixtures pass 15/15, but review found impossible calendar dates accepted by `Date.parse`; a fix and regression are assigned. Root's C1 profile/reporting/safety focused rerun passes 9/9 after correcting stale legacy-provenance test fixtures. The Error Handler safely projected one pinned row but failed the manual-run DB retention check: all 10 synthetic raw-payload sentinels remained in soft-deleted SQLite execution data despite workflow save settings. Its runtime is stopped, port 18791 closed, and DB evidence is retained. The exact 3.4.4 source confirms no workflow setting prevents the initial execution-input write; success/error `none` can reduce post-run production retention, but editor/manual mode is an exception. A production-trigger retention fixture is queued.

## Continuation — 2026-12-06, official biography capture

The Meta API audit verified that `biography` is a Public IG User field available through eligible Business Discovery field expansion. Profile Enrichment now requests it and stores a returned string in `Leads.bio` with `bio_source=official_api` and UTC `bio_observed_at`. Omitted/null responses retain both existing bio and provenance; an empty string is treated as a valid observed blank. API text that starts with a Sheets formula prefix is escaped. Exact account type, verification status, and target following count remain unknown/manual-confirmed; no live Meta or Google credentials were used.

Added `bio_source` and `bio_observed_at` as appended Leads columns, extended the reporting view through AB, and made Lead Intake preserve the provenance on retry. Focused profile/reporting tests pass 6/6; the Lead Intake node contract test passes. The workflow remains inactive, and independent review plus live authorization/Sheets verification remain open.

## Current state — 2026-12-06

Historical baseline (superseded): an earlier Chrome for Testing popup-to-loopback-mock run checked a seven-field payload. The current exact 17-field payload is covered by the latest browser test. Both runs open the manifest's popup document directly; the toolbar click itself is not covered. The setup and that limit are documented in `docs/browser-e2e.md`.

The latest full Node run passes 22 cases across 13 files with 355 counted assertions. Windows operations pass 8 assertions; Git Bash syntax and fixture checks pass 5. UI tests also exercise “Use current Instagram profile” and reject invalid URLs without sending. Security review identified URL-origin edge cases; the helper now rejects non-HTTPS schemes, non-default ports, and embedded credentials while accepting the canonical :443 origin.

Both workflows import/export in isolated n8n 2.50.7. Its loopback health check passed, but the smoke runtime had no credentials and did not execute CRM nodes or write to Sheets. Upstream GitHub source checks cover n8n 2.50.7 and 3.4.4 node contracts. The isolated n8n 3.4.4 dependency install and 76-package source build graph completed; runtime/import and pinned-output execution checks remain active. One build command initially lacked `N8N_USER_FOLDER` and generated a new user-default `.n8n/config`; the build was stopped, metadata confirmed it was the only item, the file and empty directory were removed, and root independently confirmed `C:\Users\Aahan\.n8n` absent. All remaining n8n commands must set `N8N_USER_FOLDER` inside the isolated temp worktree.

Current Meta documentation confirms Business Discovery is documented for eligible Business/Creator targets and marks `followers_count` Public; `follows_count` is not marked Public. Its overview and endpoint reference conflict about Unified Login, which is documented as unresolved. The CRM records manually confirmed follower/following counts with provenance. API enrichment and live permission checks remain unimplemented.

## Remaining release gates

- Target n8n execution with disposable Google Sheets, including resulting rows, duplicate retries, and concurrency behavior.
- Authorized Meta app/account, HTTPS callback, permissions/access level, and test delivery.
- Live Sheets formula evaluation; native macOS checks; 8 GB hardware/profile; real n8n data-folder restore.
- Target runtime choice and independently evidenced client acceptance.

No live business data has been changed. n8n workflows remain inactive, no messages are sent automatically, and no live deployment has occurred.

## Environment notes

The machine has 15.69 GB physical RAM, so the recorded n8n idle snapshot (main ~388 MiB, task runner ~105 MiB) is only a baseline, not an 8 GB benchmark. Windows ops and disposable restore fixtures passed, but macOS and real-user-folder recovery are not verified.

## Continuation — 2026-12-06

Re-read the original 32 KB client prompt and expanded `GOALS.md`, `PLAN.md`, and `TASKS.md` to track its complete profile, message, AI, Sheets-tab, reporting, operations, and review requirements. Several items are now explicitly marked partial instead of being hidden inside the MVP summary, including account ID/post-count/profile fields, initial outreach and cohort inputs, the original requested tab names, and the full AI output taxonomy.

Metric count handling is now being aligned to a 15-decimal-digit ceiling across the extension, mock, local store and n8n workflow so numeric Sheets values remain within the conservative spreadsheet precision limit. Direct n8n/store callers now reject booleans, whitespace, objects, decimals and exponent strings instead of coercing them. Focused validation/unknown/zero tests passed before the latest local-store text-preservation correction; that final correction is queued for independent review and rerun. Workflow source/JSON synchronization is asserted.

Official Meta documentation was checked again. The current Graph API is v27.0; Business Discovery documents follower and media counts and returns the target's app-scoped ID in its example. The dedicated endpoint reference documents Facebook Login, while its overview also mentions Unified Login; the workflow will use the dedicated Facebook Login requirements and preserve the conflict in the docs. Only `followers_count`, `media_count`, `username`, and the returned `id` are being considered for enrichment; `follows_count` is not public.

Historical integration checkpoint — the metric review-field mapping was corrected and passed a 12-node isolated n8n 3.4.4 fixture with pinned Sheets output. Its independent review and the preliminary Profile Enrichment validation have since been completed against corrected exact-hash exports; see `TASKS.md`, `TEST_REPORT.md`, and `REVIEW_LOG.md`.

Ollama 0.40.11 is installed. Two synthetic 12-case prompt runs yielded Qwen2.5 1.5B at 4/12 and 5/12 (after adding definitions/examples), and Llama 3.2 1B at 4/12. Both showed confident misclassifications, including opt-out/intent errors; neither is acceptable for live classification at this point. A reproducible benchmark and deterministic safe fallback review are active. These host results are not an 8 GB hardware benchmark.

## Continuation — 2026-12-06, popup cohort and draft wiring

The Lead Intake contract now consumes the popup's cohort and initial draft. Cohort is trimmed/formula-escaped and updates only when supplied; a blank cohort preserves the existing value. A nonblank initial draft creates one `draft_created` OutreachHistory row keyed by `<lead_id>|initial_draft`; blank drafts skip the row. Retries preserve manual edits, sent text, approvals, outcome, timestamps, and the original event type. Every draft-present/blank × metric-present/blank graph branch reaches one webhook response; no send node was added. The builder now synchronizes the draft-merge source into the export.

Independent review caught a P2 where a later capture changed a manually sent row's `event_type` back to `draft_created`. This was fixed and re-reviewed closed; the regression asserts `sent_manual`, sent text and outcome survive retry. The then-current full suite passed 35/35 with actual Chrome E2E; Windows ops passed 8 assertions, and Git Bash syntax/fixture passed 5 assertions. Fresh Lead Intake import/execution in the isolated n8n source runtime is complete and recorded below. Subsequent full suites now pass 40/40. Remaining work includes Meta runtime verification, profile/API fields, contextual drafts, automated error logging, and external release gates.

The isolated n8n 3.4.4 source runtime imported and executed the 36,377-byte Lead Intake export at SHA-256 `9cde48b2a3aa53acbca7808a698cfa60352bbe3e02fa94329431ecaefad3555d` from upstream commit `a527b5e260da5c73392d90a6225169b4343ffabc`. Five manual Lead Intake fixtures passed for the draft/blank × metric/blank combinations, with exactly one response each, stable row IDs, formula escaping and pinned Sheets nodes. The final retry fixture started with `event_type=sent_manual`; it preserved that event type, human edits, sent text, approvals, outcome, notes and timestamps. An independent acceptance agent inspected the runtime SQLite database, matched the current workflow hash, verified all six workflows inactive, zero credential rows, all five successful executions and no external writes. Runtime stopped and ports are free; the scoped evidence folder remains intentionally retained. No live Google Sheets data was changed.

Cross-platform operator guidance in `docs/operations.md` now covers Windows/macOS installation and runtime selection, local startup and stop, encrypted n8n backups and staged restore, single-laptop handoff/recovery, no-paid-service boundaries, and a measured 8 GB acceptance procedure. It explicitly distinguishes what was exercised here from native macOS/container/8 GB hardware behavior. Independent review caught a stale 3.4.4 runtime claim and overbroad workflow count; both were corrected and the re-review approved the exact scopes. No hardware claim was made.

The structured-classifier workflow integration is implemented. Its first concurrent focused run failed because the test harness supplied `$input.all()` to a `runOnceForEachItem` node; n8n provides `$input.item` in that mode. The harness was corrected and now explicitly verifies human-reviewed `opt_out` and structured triage fields survive retry. Focused workflow/triage, 24-case backend/n8n parity, setup-schema, and independent review all pass; isolated n8n import/execution of Meta Message Events is active.

The reporting initializer's zero-data-loss guard is now independently re-reviewed after a P2 fix. The final fix rejects formulas in Weekly A2:A53 even if their evaluated dates look like generated Mondays; the test mock tracks formula metadata separately and confirms the formula/value remain untouched when setup refuses. Independent reviewer closed the P2 with no new findings. The latest full suite passes 40/40 across 18 Node files with Chrome E2E; Windows operations pass 8 assertions and Git Bash operations pass 5. No live Sheets formulas have been evaluated.

The Sheets initializer now creates the original required tab names alongside all canonical tabs: `Master Leads`→`Leads`, `Message History`→`MessageEvents`, `Profile History`→`MetricHistory`, `Weekly Tracker`→`Weekly`, and `Follow-ups`→`OutreachHistory` are read-only formula views. Configuration and Error Log headers were added; the Error Log is explicitly not auto-populated yet. Independent review confirmed the 16-tab mapping and no-data-loss preflight. Live spreadsheet formulas/writes remain unverified.

The isolated n8n 3.4.4 run of Meta Message Events found a high-severity integration defect despite green unit/parity tests: `Attach Lead Identity` read the pre-classifier node output. The source now reads the classified item, and a node-chain regression verifies positive intent through actionable draft creation and opt-out through suppression/cancellation. The current 59,268-byte hash `DA9B8BD3E7BC301519F7754FCD0B734BA494CA4EBF9F27FEF0930F7C2985193C` passed four inactive manual fixtures: positive draft, opt-out suppression/cancellation, human-reviewed retry, and 24/24 classifier parity; each emitted one response and all writes were blocked pins. Independent audit of the runtime database confirmed ten workflows inactive, no credentials, clean shutdown/ports, and no external write. The prior failure is limited to the previous `6b4377f...` hash. The workflow stays inactive.

## Continuation — 2026-12-06, workflow contract repair

Historical fix checkpoint — corrected the Lead Intake response mode, source/export normalizer drift, and malformed post-count Sheets mappings with a source-to-export builder. Later exact-hash native fixture and Chrome payload-to-webhook proof passed; nine Google Sheets nodes were pinned, so no live Sheets writes were made. See `TASKS.md` and `TEST_REPORT.md` for the verified state.

## Continuation — 2026-12-06, independent release corrections

The independent release reviewer found four P1 issues, all now closed and re-reviewed: (1) Message Events used an unsupported webhook response mode; (2) Lead Intake trusted caller-controlled metric source; (3) Lead Intake copied legacy shared provenance onto a count; and (4) Meta message direction ignored explicit `message.is_self`. Lead Intake now always records entered counts as `manual_user_verified`, only preserves per-metric source/timestamps, and leaves unknown counts without observation times. The merge node is source-backed and rebuilt into the JSON export. Meta event direction honors the explicit boolean with sender/account comparison as fallback.

The independent reviewer ran 11 focused cases with 0 failures and verified all four workflows use `responseNode`; no new P1/P2 was found in the scoped re-review. Focused local suites currently pass after the corrections. Isolated n8n import/execution of the latest bytes and the full post-fix regression are still active. The reproducible Qwen2.5 1.5B run scored 13/24 (54.2%), 100% opt-out recall, 2.25 s median/2.94 s p95, about 1.17 GB loaded. Llama 3.2 1B scored 3/24 (12.5%), 0% opt-out recall, 2.68 s median/6.81 s p95; the Ollama process listed both models loaded at about 2.70 GB combined. Neither passes the 85% accuracy plus perfect opt-out gate; deterministic rules remain selected. The host has 15.69 GB RAM, so this does not establish 8 GB device performance. Full per-case reports are saved as `docs/ollama-qwen2.5-1.5b-eval.json` and `docs/ollama-llama3.2-1b-eval.json`. The frontend specialist has implemented the initial outreach draft and cohort popup fields; n8n persistence integration remains a subsequent task.

The cohort and initial-draft popup slice is now implemented and independently reviewed. Root ran the full 16-file Node suite with the real Chrome E2E: 31/31 cases passed, 0 skipped; Windows operations passed 8 assertions; Git Bash/macOS shell fixture passed 5. The focused popup/mock/browser run passed 14/14. The initial draft is visibly labeled as saved-only, and the mock contains no send route. The independent reviewer confirmed that Lead Intake still needs to persist the submitted `cohort` and `initialDraft`; workflow integration and formula escaping are the next task.

Isolated n8n 3.4.4 verification then imported the current pre-draft-persistence Lead Intake, Profile Enrichment, and Read Receipts exports inactive, plus five pinned-output fixtures. Five manual executions passed: spoofed API source stayed manual; legacy shared provenance remained unknown; count enrichment wrote official follower/post provenance; ID-only enrichment saved the ID without history; and read receipt passed validation. All external HTTP/Sheets/Respond nodes were pinned, all workflows remained inactive, the server stopped, ports 18789/5679 were free, and the default `.n8n` remained absent. Peak working set was 1,036.8 MB on a 15.69 GB host; not an 8 GB profile. The next integration is persisting popup cohort and initial draft to `Leads` and `OutreachHistory`.

## Latest continuation — 2026-12-07, C1/C3/C5/C7 follow-through

C5 historical checkpoint — the pre-fix `9EDE40E5...` stage introduced strict event-time filtering and exactly-one-question logic but still had a same-contact opt-out history outcome mismatch. The corrected ED7387 exact-hash native run later passed 12/12; both event orders safely suppress and cancel drafts. See the 2026-12-09 C5 closure entry.

C3 exact-link source now rejects impossible calendar timestamps for latency calculation. The February 30 regression retains the exact outreach ID and leaves latency blank with unknown source. Exact-hash ED7387 native fixtures later verified valid and impossible event dates.

The frozen pre-fix C7 Lead Intake export SHA `B7D81318068DC4F6999A2AF5FE81932FC3AC5E2F7B58A347059B104456072C61` passed six isolated n8n 3.4.4 synthetic identity fixtures twice. The DB audit found seven workflows inactive, zero credentials and 12 successful retained synthetic manual executions in the scoped test database; all Sheets/Respond writes were pinned, runtime/port shutdown passed, and default `.n8n` remained absent. Independent review found the username-history partial-write P2; corrected ordering and failure-injection retry coverage are being implemented.

C1 impossible-date validation and exact-hash Lead Intake/Profile native checks are complete. The final Error Handler allowlists were regenerated and its exact-hash native projection check passed. C6 docs reflect the post-run production cleanup and active/manual retention boundary. Live Google/Meta permissions, target runtime, concurrency, macOS, actual 8 GB hardware, toolbar, and human approval remain external gates.

The C7 source fix persists deterministic UsernameHistory before mutating Leads, with failure-injection recovery tests. Strict calendar validation rejects impossible C1 profile/count timestamps. Corrected Lead Intake SHA `1E5DA352DBB414494FE5A8BA06754EB8B715B7BBC0F54981F0E78612C9EDA0BE` and Profile Enrichment SHA `834D03594A459366C50B21ED7C5B0D6D645EC789541014FDCC459988BA885EA6` passed exact-hash native fixtures. Current Chrome-enabled full suite is 68/68 with zero skips; Windows/Git Bash operations fixtures pass 9/6 assertions.

Historical finding — native run on pre-fix SHA `9EDE40E5...` exposed a P2 same-contact opt-out outcome mismatch. The source fix, focused regression, independent QA, and corrected ED7387 native run resolved it. The pre-fix artifact remains for traceability only.

The frozen 9EDE native audit and database review are complete. Across seven functional fixtures, n8n 3.4.4 returned once per request, preserved all event/lead context and retried reviewed fields safely. It confirmed strict prior timestamp filtering, one-question output, exact-ID latency behavior and opt-out cancellation. The scoped database held 28 successful synthetic manual execution records with empty `data=[]`, no credentials/markers and eight workflows inactive. Runtime stopped, task ports closed and default `.n8n` remained absent. One P2 status mismatch in the positive event affected by same-contact opt-out is being corrected before the current C5 requirement can close.

## 2026-12-09 — Sheets connector dependency

Checked available integrations: the Google Drive connector remains available but is not installed/connected, and there is no native Google Sheets tool available to this session. Independently, the existing signed-in Edge session opened Sheets and created a new disposable spreadsheet; a synthetic header row and one test lead row were visibly saved. This proves Google UI/storage availability only. Direct n8n writes, CRM tab initialization and formulas remain unverified. Continue independent work while the connector or n8n credential dependency remains unresolved.

## 2026-12-09 — Disposable Sheets UI check

Created a new spreadsheet (`1HqL0lLqaNy9uQioQdW08TuY-PdLLOONDM4YYApwBMOk`) from the Sheets home screen and entered a synthetic two-row fixture directly into the grid. A subsequent screenshot showed the `lead_id`, `handle`, `followers`, and `following` headers and `TEST-CRM-001`, `fixture_brand`, `1250`, `340`. No existing customer sheet was opened or modified. This proves Google UI/storage availability only. The independent Client Representative re-review confirmed the evidence is accurately labeled and does not imply n8n wrote it. Direct n8n writes, CRM tab initialization, formula evaluation, and n8n authorization remain open.

## 2026-12-09 — C5 native status mismatch closure

Reconciled the stale C5 progress/review notes against the exact corrected Meta export. Current hash `ED7387FB89A95179FDC78A3BA6234B1FE76542DC1B07878F36A50A4CC89EEFB2` matches the retained n8n 3.4.4 run artifact. It has 12/12 successful synthetic executions and one response per request; the two mixed opt-out orders both produce `suppressed_no_contact`, cancel pending contact drafts, and do not upsert a draft. All external nodes are fixture-pinned, credentials absent, workflow inactive, and all external effects blocked. The older `9EDE40E5...` P2 finding is historical and superseded. Root also reran the focused source suite (`node --test tests/meta-workflow.test.cjs tests/meta-triage-persistence.test.cjs`): 17 tests, 0 failures, 0 skips. Exact native fixture details and the artifact path are in `TEST_REPORT.md`.

## 2026-12-09 — Recheck of live integration prerequisites

Re-read all seven project records. Google Drive/Sheets is still available but not installed; the workspace connection inventory and pending requests are both empty. `netstat` plus process inspection found no listener on local n8n ports 5678, 5679, 18789, 18791, 18792, or 18793 and no n8n process. There is no target runtime or authorized Google credential to run the direct-write acceptance test. The existing synthetic Sheet remains UI-only evidence. No project workflow was activated and no business data was changed. Remaining host-independent action is to continue improving documentation/reconciliation; direct integration must wait for a connected credential/runtime.

## Continuation — 2026-12-09, Windows listener preflight

A DevOps review found `Get-NetTCPConnection` could stall during Windows startup preflight. Replaced it with a 3-second bounded `netstat` invocation and parser that fails closed on timeout, process errors, malformed TCP rows, unknown output, or unknown TCP states. Added IPv4/IPv6 exact-port fixtures, recognized header-only no-listener behavior, malformed-output cases, missing-executable behavior, and a child termination timeout regression. Architecture re-review found no P1/P2. `pwsh -NoProfile -File tests/ops-safety.test.ps1` passes 15 assertions; `scripts/assert-loopback-listener.ps1 -Port 5678` on this host reports `none`. Documentation records the English-header localization caveat.

Also improved the Chrome installation instructions: operators are told to pin the extension from Chrome's puzzle-piece Extensions menu. Independent client-representative review approved the documentation; physical toolbar interaction is still unverified. The corrected full suite remains 68/68 Node tests, zero skipped, and Git Bash remains 6/6 assertions. Live Google/Meta, target runtime, native macOS, real 8 GB hardware, toolbar interaction, and human acceptance remain open.

## Physical Chrome toolbar retry — 2026-12-09

Launched the retained Chrome for Testing 158.0.8127.107 with an isolated temporary profile, loaded the unpacked project extension, and started only the repo's loopback synthetic mock. The Computer Use helper showed the Chrome window, but both direct capture and capture from the refreshed window list failed with a Chrome window ownership mismatch. No controls were clicked and no request was sent. Stopped the exact task-scoped CFT process tree and mock; retained the profile. The toolbar criterion remains unverified. The same 68/68 automated CFT popup E2E passed independently through the test harness.

## Active-goal handoff state — 2026-12-09

All currently available local implementation, integration-fixture, review, regression, and documentation work is complete. The active goal is **not complete** and must not be represented as deployment ready. Further progress on its remaining acceptance criteria requires external state or human-controlled access: (1) a configured target n8n runtime plus authorized disposable Google Sheets credential for direct write/formula verification; (2) authorized Meta app/account and callback for live event tests; (3) an available Mac and actual 8 GB device for native/resource acceptance; (4) physical Chrome toolbar interaction, since Windows computer-use capture repeatedly rejects the isolated Chrome window handle; and (5) final human Client Representative acceptance. Workflows remain inactive; no live business data was changed. Resume by checking whether these dependencies have become available, then execute the corresponding acceptance tests. Latest local evidence: Node 68/68 (CFT 158.0.8127.107, zero skips), Windows ops 15 assertions, Git Bash ops 6 assertions, all committed at `909b98c` after the bounded listener fix.

## Continuation — 2026-12-15, Mac handoff and regression recheck

Verified the selected GitHub repo is private, with `codex/instagram-outreach-crm` as default branch; the repository and handoff are now current through this continuation's follow-up push. At initial verification, the clean checkout contained 124 tracked files, including the complete project records, workflow/source/test artifacts, and `MACBOOK-HANDOFF.md`. Credentials and business data are not tracked. An independent handoff reviewer found that the Mac guide's shell syntax command included a nonexistent `scripts/ops-common.sh`; fixed the command and confirmed the remaining targets exist.

Re-ran the full Node suite with Chrome for Testing 158.0.8127.107: 68/68 passed, 0 skipped; the popup-to-loopback mock test ran. `pwsh -NoProfile -File tests/ops-safety.test.ps1` passed 15 assertions. Git Bash `tests/ops-safety.sh` passed 6 assertions, and `bash -n` passed for all listed shell scripts. These checks do not close native Mac testing.

Acceptance gate inventory remains unchanged: no connected Google Sheets connector/authorized n8n credential or target n8n runtime was available; no authorized Meta account/callback, Mac/8 GB hardware, successful physical Chrome toolbar interaction, or actual human client acceptance. Workflows remain inactive. The goal remains active and deployment acceptance is incomplete.
An independent architecture audit and n8n workflow review confirmed an important boundary: a pair of first-time simultaneous requests can both read an empty Google Sheet and append separate generated lead IDs because Sheets upsert is not transactional. The existing dedicated-instance launchers set `N8N_CONCURRENCY_PRODUCTION_LIMIT=1`, which queues production webhook/trigger executions on that instance, but manual/CLI/error/sub-workflow executions and other writers bypass it. Official n8n guidance confirms those scope limits. The deployment checklist now requires a single authoritative writer and a two-request synthetic concurrency check on the exact target runtime before activation. No workflow-only patch can supply cross-instance atomicity without an added lock/database service; the target gate remains open.

## Continuation — 2026-12-23, Mac CRM idempotency and Sheet setup

Added an `EnrichmentHistory` workbook tab so successful official profile enrichments are idempotent even when Meta returns biography/account ID without metric counts. Retries now reuse the recorded result and do not call Meta again. Added a biography-only retry regression.

Latest local verification: `node --test tests/*.test.cjs` — 114 passed, 0 failed, 1 skipped (Chrome for Testing path not configured); `git diff --check` passes. New live CRM Sheet creation is blocked because `backend/.env` has no Google OAuth Desktop client ID or secret. The creation command fails closed with that setup instruction. No Google Sheet was created.

Native macOS shell checks also pass (6 ops safety assertions and `bash -n` for the listed scripts) on a 32 GB MacBook Pro with Node v26.15.0. This is not the target 8 GB Mac Neo, and Node 26 is outside the documented Node 20.19–24.x range. Updated the Mac handoff and architecture/readme to describe n8n as optional and direct local Business Discovery enrichment accurately.

Added `scripts/benchmark-local-crm.cjs` as an offline target-machine benchmark. On this Mac it created 250 leads and 1,000 history rows in 598 ms (p50 2.24 ms, p95 3.76 ms; 15.8 MB starting / 83.9 MB peak Node RSS). It never reads credentials or calls Google/Meta. Latest full Node suite: 114 passed, 0 failed, 1 skipped because Chrome for Testing is not configured. The Mac Neo/live Sheets workload is still required.
## Continuation — 2026-12-23, browser E2E and offline resource benchmark

Installed Google's current Chrome for Testing macOS ARM64 build in `/tmp` only and ran the isolated popup test. The test exposed an IPv4-only loopback mock combined with a `localhost` endpoint and missing CORS preflight handling. Fixed the n8n endpoint allowlist to accept only `localhost` or `127.0.0.1` on the exact loopback port, added that explicit host permission, and taught the synthetic mock to answer OPTIONS only for a syntactically valid Chrome extension origin. The Chrome 159 test now passes and confirms an HTTP 200 loopback probe, retry safety, and no message send.

Latest full suite with Chrome enabled: **115 passed, 0 failed, 0 skipped**. `sh tests/ops-safety.sh` passes 6 assertions, shell syntax and `git diff --check` pass. The offline 250-lead benchmark measured 83.9 MB peak Node RSS on the 32 GB MacBook Pro. This still does not establish the 8 GB Mac Neo + Chrome + live Sheets requirement. Google credentials and the real Sheet remain absent.
