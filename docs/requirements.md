# Requirements and acceptance matrix

| ID | Requirement | Acceptance evidence | Status |
|---|---|---|---|
| R1 | User-confirmed lead logging | Extension form posts validated lead to the loopback CRM; browser and Sheet evidence | Implemented and Chrome E2E verified with a synthetic loopback fixture; live Sheet pending |
| R2 | No duplicate leads | Canonical Instagram username key; upsert behavior | Implemented and locally tested; live Sheet/race test pending |
| R3 | Profile capture with provenance and ratio | Value, source, observed timestamp; allow unknown | Local CRM records manual and Business Discovery fields with per-field source/time, metric history, and request history; unknown values remain unknown. Synthetic tests pass; live Meta/Sheets remain unverified. |
| R4 | Google Sheets central store | Authorized direct Google Sheets API writes; upsert by username | Direct API client and authenticated read-only Leads-header preflight are implemented and fake-tested; OAuth authorization, new Sheet creation, and live read/write verification pending |
| R5 | Supported message tracking | Official Meta webhook integration; dedupe event IDs | Direct loopback relay and signed-event processing are synthetic-tested; Meta authorization, public HTTPS callback, and live delivery pending |
| R6 | Classification and follow-up drafts | Deterministic fallback; draft only, human review | Implemented in local CRM; direct popup can log human-sent messages and call notes without sending, and keeps a sent initial draft on its stable row; fake-backed retry tests pass, live Sheets execution pending |
| R7 | Dashboard and weekly/cohort reporting | Sheet formulas/pivots documented and checked | Apps Script initializer and local stub tests implemented; live formula evaluation pending |
| R8 | Secure local operation | Loopback binding, secret handling, validated webhook | Implemented and locally tested; configured target integration and external callback verification pending |
| R9 | Cross-platform under 8 GB | Install/run docs and measured resource evidence | Partially verified: dependency-free Node CRM and Chrome E2E pass on Node 24; a 1,000-lead/1,000-outreach/5,000-history synthetic run under `--max-old-space-size=128` peaks at 268.5 MB RSS and 8.95 ms p95 on a 32 GB MacBook Pro (Node reported a 320 MiB V8 heap limit). Per current user direction, actual Mac Neo acceptance is deferred. Live Sheets integration is independently pending; combined Chrome + live Sheets acceptance remains unverified. |
| R10 | Recovery | Backup and restore instructions plus idempotent writes | Procedures/scripts present; restore rehearsal pending |

## Platform constraints

Official Instagram APIs do not grant arbitrary access to personal profiles or their follower lists. Access to professional-account messaging and metrics depends on product configuration, permissions, and Meta review. Manual entry with explicit provenance is the fallback; missing data stays missing.

