# Deployment checklist

Use this checklist for a staged local CRM setup. The repository has not been connected to the operator's Google or Meta accounts. Keep real workflows and public callbacks disabled until the related live checks pass.

## 1. Prepare Google Sheets

- [ ] Install Node.js 20.19–24.x and Chrome/Chromium with Manifest V3 support. n8n is not required.
- [ ] In Google Cloud Console, select/create the project and enable Google Sheets API. For this single-user CRM, prefer **Personal mode** and authorize with the same Google account that creates the app. Google says Personal mode is owner-only, avoids OAuth verification and the seven-day testing-token expiry, and cannot later be switched to External/Internal. Then create a **Desktop app** client. If using External/Testing instead, add the account as a test user and expect the refresh token to expire after seven days. See Google's [Desktop OAuth guide](https://developers.google.com/identity/protocols/oauth2/native-app) and [Personal mode setup and limitations](https://support.google.com/cloud/answer/15544987?hl=en).
- [ ] Create the private config with `umask 077 && cp backend/.env.example backend/.env`. Set `GOOGLE_OAUTH_CLIENT_ID` and `GOOGLE_OAUTH_CLIENT_SECRET` from the OAuth Desktop client. In Chrome, open `chrome://extensions`, enable Developer mode, and load the unpacked `extension/` folder. Its stable ID is derived from the manifest's public key and prefilled in `.env.example` as `CRM_EXTENSION_ID`; confirm Chrome displays that ID. If you loaded this unpacked extension before its key was added, remove the old entry and load it again. Do not paste any secret into chat or commit `.env`.
- [ ] Run `node backend/authorize-google.cjs` and finish Google sign-in in the system browser.
- [ ] Run `node backend/create-workbook.cjs`. Confirm it creates the requested CRM spreadsheet with project tabs, headers only, and UTC timezone.
- [ ] Run `node backend/prepare-workbook.cjs` to confirm the sheet structure. Run `scripts/setup-reporting.gs` in the spreadsheet's Apps Script editor to add dashboard/report formulas.
- [ ] For official Business Discovery enrichment, set `META_ACCESS_TOKEN` in the owner-only `backend/.env`; the popup asks for the caller's professional account ID and invokes authenticated `/api/enrich`.
- [ ] Verify spreadsheet formula-like values are stored as text and no existing rows or edits change on retry.

### Optional n8n workflow deployment

- [ ] Record Windows/macOS version, Node and n8n versions, and install channel. Use an n8n version supported for the operator's organization and test every workflow against that exact version.
- [ ] Before moving an existing n8n 2.x instance to 3.x, review and resolve **Settings → Migration Report** on the latest supported v2 release, create a protected full backup of its user data and matching encryption key, and test an isolated staging restore/upgrade first. Treat this as a one-way major migration: changing the version alone does not reverse database migrations, and v3 encryption-key rotation can make newly written credentials unreadable to v2. Rollback requires restoring the untouched pre-upgrade backup or applying an n8n-supported migration reversal where documented. Do not upgrade the existing business instance in place before staging passes and the operator approves. See the [v3 Migration Report](https://github.com/n8n-io/n8n-docs/blob/main/docs/changelog/v30-migration-tool.md), [upgrade and rollback guidance](https://github.com/n8n-io/n8n-docs/blob/main/docs/deploy/host-n8n/keep-n8n-running/update-n8n.md), and [encryption key rotation guidance](https://github.com/n8n-io/n8n-docs/blob/main/docs/deploy/host-n8n/configure-n8n/security/rotate-encryption-keys.md).
- [ ] Keep the n8n editor bound to `127.0.0.1`; do not expose the editor or raw n8n webhooks publicly.
- [ ] Use the project launcher only for one dedicated CRM n8n instance and make it the sole writer to the CRM Sheets tabs. It binds loopback and sets `N8N_CONCURRENCY_PRODUCTION_LIMIT=1`; this setting is global to that instance and does not serialize manual, CLI, error, or sub-workflow executions. Do not run another CRM instance or direct writer concurrently.
- [ ] On the exact target n8n version, send two simultaneous synthetic production webhook requests for the same new canonical username, wait for both executions, and confirm exactly one lead row and a stable lead ID. Repeat the duplicate/retry case. Keep all workflows inactive until this passes. This verifies the dedicated production path only; manual/CLI/other-instance writes are outside the concurrency limit.
- [ ] Review execution retention on the target runtime. Workflow `none` settings do not prevent transient input persistence. On a dedicated instance, evaluate the documented no-prune cleanup policy; keep real data out of editor/manual tests.
- [ ] Make a protected backup of the n8n user folder and encryption key before importing. Follow [operations: backup and restore](operations.md#backup-and-restore).

## 2. Install and test the Chrome extension

- [ ] In `chrome://extensions`, enable Developer mode and load the unpacked `extension/` directory if you have not already done so above.
- [ ] Pin **Outreach Lead Logger** to the toolbar.
- [ ] Start the local service with `node backend/start-crm.cjs`, then set the printed API token in the extension settings. Press **Check local CRM connection** before the first lead; on Chrome 142+, allow the extension loopback permission if prompted. Confirm the authenticated read-only check verifies the Google Sheet's Leads header. Keep the terminal open while using the CRM.
- [ ] Test a new lead, duplicate refresh, confirmed username rename, manual profile values, metric history, notes/cohort, initial draft, retry after failure, and no automatic send.
- [ ] In the disposable Sheet, use **Record outreach you completed** to log a synthetic sent message and call note. Verify `OutreachHistory` and `last_contacted_at`; verify that marking a saved initial draft as sent updates the same row. Confirm no message is sent by the CRM.
- [ ] Run `node --test tests/*.test.cjs`. Set `CHROME_FOR_TESTING_PATH` to an approved Chrome for Testing executable to include the isolated popup-to-loopback E2E case.
- [ ] Follow [browser-e2e.md](browser-e2e.md) and verify toolbar activation in the target Chrome installation.

## 3. Optional Meta event tracking

The local Node service can receive signed Meta events directly; n8n is not required. Keep the callback disabled until Meta permissions and a public HTTPS proxy are ready.

- [ ] In protected local `backend/.env`, set `META_APP_SECRET` and a long random `META_VERIFY_TOKEN`. Do not commit secrets.
- [ ] Start `node backend/start-crm.cjs`. Confirm the relay listens only on `127.0.0.1:8788`.
- [ ] Put only `/meta/instagram` behind a narrowly scoped HTTPS reverse proxy with request/IP rate limits, body/time limits, and raw request-body preservation. Confirm `X-Hub-Signature-256` reaches the relay unchanged. Do not add HTTP Basic authentication that Meta cannot satisfy; redact `hub.verify_token` from proxy logs.
- [ ] Configure the same HTTPS callback and verify token in Meta. Subscribe only the authorized professional account to the required message and read events.
- [ ] Using a test account and spreadsheet, verify message/read receipt writes, exact account/user identity mapping, exact reply MID linkage, retries, reviewed-field preservation, opt-out suppression, and that drafts remain unsent.
- [ ] Confirm the public HTTPS domain/network path cost. If no suitable path exists, leave live callbacks disabled and use manual CRM tracking.

## 4. Resource and recovery acceptance

- [ ] On the actual 8 GB Mac Neo, run Chrome and the local CRM through a representative single-user session. Record peak Node/Chrome memory, CPU, OS memory pressure/swap, response duration, and any crashes.
- [ ] Before adding credentials, run `node scripts/benchmark-local-crm.cjs 250` on the target device. This exercises the real local HTTP and CRM merge path against isolated in-memory Sheets; it never calls Google or Meta. Save its JSON output, then do the live Sheet/Chrome check below because synthetic storage cannot model network latency or the full desktop workload.
- [ ] Optional constrained-heap stress check: `NODE_OPTIONS=--max-old-space-size=128 node scripts/benchmark-local-crm.cjs 1000`. Record the emitted V8 heap limit and process RSS. This is a Node-only stress run and does not cap Chrome or replace the real workload test.
- [ ] Repeat after restart while testing lead upsert, reporting refresh, and duplicate Meta delivery. Save OS/runtime and measurements in the release report.
- [ ] Make a protected export/backup of the spreadsheet and record who can restore it.
- [ ] Complete all live Google/Meta tests and user acceptance before calling the CRM ready. A 32 GB Mac mock test and fake Sheets API tests do not satisfy this gate.

## Optional n8n workflow exports

The `workflows/` exports remain for teams that want to run selected automation in n8n. They are not needed for the local CRM core. Follow the per-workflow docs and keep credentials out of exported JSON. Direct local Meta draft composition has representative parity coverage with the n8n source. Official Business Discovery enrichment is available directly through the local service; the n8n workflow is optional.

## Current verified boundary

Local synthetic tests cover direct Sheets transport, lead persistence, signed Meta callback processing, and a 1,000-event batch. No real Google OAuth/Sheet write, Meta callback delivery, public proxy, or 8 GB device measurement has been completed. See [TEST_REPORT.md](../TEST_REPORT.md) and [operations](operations.md) for the evidence and remaining gates.
