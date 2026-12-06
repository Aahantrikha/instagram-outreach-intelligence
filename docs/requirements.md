# Requirements and acceptance matrix

| ID | Requirement | Acceptance evidence | Status |
|---|---|---|---|
| R1 | User-confirmed lead logging | Extension form posts validated lead to n8n | Implemented; browser/live Sheet pending |
| R2 | No duplicate leads | Canonical Instagram username key; upsert behavior | Implemented and locally tested; live Sheet/race test pending |
| R3 | Profile capture with provenance and ratio | Value, source, observed timestamp; allow unknown | Extension has manual biography, follower/following/post counts, app-scoped ID, account type and verification inputs; n8n assigns source/time, records history and derives ratio only for known values with a nonzero denominator. Inactive Business Discovery adds public bio/follower/media counts and Page-backed app-scoped ID. Local tests pass; live Meta/Sheets remain unverified. |
| R4 | Google Sheets central store | Authenticated n8n Sheets node; upsert by username | Credential dependent |
| R5 | Supported message tracking | Official Meta webhook integration; dedupe event IDs | Credential/permission dependent |
| R6 | Classification and follow-up drafts | Deterministic fallback; draft only, human review | Implemented in local workflow logic; Sheets-based review/manual-send procedure documented; n8n credential execution remains pending |
| R7 | Dashboard and weekly/cohort reporting | Sheet formulas/pivots documented and checked | Apps Script initializer and local stub tests implemented; live formula evaluation pending |
| R8 | Secure local operation | Local editor binding, secret handling, validated webhook | Implemented locally; configured target integration and external access verification pending |
| R9 | Cross-platform under 8 GB | Install/run docs and measured resource evidence | Not verified |
| R10 | Recovery | Backup and restore instructions plus idempotent writes | Procedures/scripts present; restore rehearsal pending |

## Platform constraints

Official Instagram APIs do not grant arbitrary access to personal profiles or their follower lists. Access to professional-account messaging and metrics depends on product configuration, permissions, and Meta review. Manual entry with explicit provenance is the fallback; missing data stays missing.

