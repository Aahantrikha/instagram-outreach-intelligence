# Deployment checklist

Use this checklist for a staged deployment. This repository has not been connected to the operator's Google or Meta accounts, and no production workflow is active.

## 1. Choose and secure the runtime

- [ ] Record Windows/macOS version, Node and n8n versions, and install channel. Use an n8n version supported for the operator's organization and test every workflow against that exact version.
- [ ] Before moving an existing n8n 2.x instance to 3.x, review and resolve **Settings → Migration Report** on the latest supported v2 release, create a protected full backup of its user data and matching encryption key, and test an isolated staging restore/upgrade first. Treat this as a one-way major migration: changing the version alone does not reverse database migrations, and v3 encryption-key rotation can make newly written credentials unreadable to v2. Rollback requires restoring the untouched pre-upgrade backup or applying an n8n-supported migration reversal where documented. Do not upgrade the existing business instance in place before staging passes and the operator approves. See the [v3 Migration Report](https://github.com/n8n-io/n8n-docs/blob/main/docs/changelog/v30-migration-tool.md), [upgrade and rollback guidance](https://github.com/n8n-io/n8n-docs/blob/main/docs/deploy/host-n8n/keep-n8n-running/update-n8n.md), and [encryption key rotation guidance](https://github.com/n8n-io/n8n-docs/blob/main/docs/deploy/host-n8n/configure-n8n/security/rotate-encryption-keys.md).
- [ ] Keep the n8n editor bound to `127.0.0.1`; do not expose the editor or raw n8n webhooks publicly.
- [ ] Use the project launcher only for one dedicated CRM n8n instance and make it the sole writer to the CRM Sheets tabs. It binds loopback and sets `N8N_CONCURRENCY_PRODUCTION_LIMIT=1`; this setting is global to that instance and does not serialize manual, CLI, error, or sub-workflow executions. Do not run another CRM instance or direct writer concurrently.
- [ ] On the exact target n8n version, send two simultaneous synthetic production webhook requests for the same new canonical username, wait for both executions, and confirm exactly one lead row and a stable lead ID. Repeat the duplicate/retry case. Keep all workflows inactive until this passes. This verifies the dedicated production path only; manual/CLI/other-instance writes are outside the concurrency limit.
- [ ] Review execution retention on the target runtime. Workflow `none` settings do not prevent transient input persistence. On a dedicated instance, evaluate the documented no-prune cleanup policy; keep real data out of editor/manual tests.
- [ ] Make a protected backup of the n8n user folder and encryption key before importing. Follow [operations: backup and restore](operations.md#backup-and-restore).

## 2. Prepare a disposable Google spreadsheet

- [ ] Create a test spreadsheet and set its timezone to `Etc/UTC`.
- [ ] Run `scripts/setup-reporting.gs` and confirm the canonical tabs, required aliases, headers, formulas, and zero-denominator behavior.
- [ ] Configure a Google Sheets OAuth credential in n8n; select the same test spreadsheet and correct tab on every Sheets node.
- [ ] Verify one new lead, duplicate refresh, metric history, message event, draft review, error row, dashboard, weekly periods, and cohorts in the resulting spreadsheet.
- [ ] Confirm spreadsheet formula-injection strings are stored as text and all prior rows/edits remain intact.

## 3. Import and verify inactive workflows

Import these exports while keeping them inactive:

- `workflows/lead-intake.json`
- `workflows/profile-enrichment.json`
- `workflows/meta-message-events.json`
- `workflows/meta-read-receipts.json`
- `workflows/error-handler.json`

- [ ] Configure n8n Header Auth credentials with newly generated local secrets; never put secrets in workflow JSON, extension source, or this repository.
- [ ] Confirm each workflow's spreadsheet and tab, response mode, duplicate keys, no-send graph, error workflow association, and execution-data settings.
- [ ] Run only synthetic/manual fixtures in the editor. Review n8n executions and spreadsheet results after each test.
- [ ] Re-run the duplicate, retry, identity-conflict, opt-out, timestamp, read-receipt, and error-redaction cases on the selected target version.

## 4. Install and verify the Chrome extension

- [ ] In Chrome, open `chrome://extensions`, turn on Developer mode, and load the unpacked `extension/` directory.
- [ ] Open Chrome's **Extensions** menu and pin **Outreach Lead Logger** to the toolbar so the one-click popup is discoverable.
- [ ] Configure the local Lead Intake webhook and the matching Header Auth token in the extension settings.
- [ ] Open the popup from Chrome's toolbar and verify the current profile URL is user-confirmed; manually correct profile fields and counts where legitimate API values are unavailable.
- [ ] In the disposable spreadsheet, verify create/update response, duplicate-click behavior, retry preservation, cohort, initial draft, metric provenance, and no automatic send.
- [ ] Follow the [Chrome E2E procedure](browser-e2e.md). The automated E2E opens the popup document directly; verify toolbar activation manually in the target Chrome installation.

## 5. Enable optional Meta message tracking

Keep this section disabled until the operator has an authorized professional account, Meta app permissions, and a tested secure callback path. The relay has no built-in IP/request rate limit. Do not expose its callback publicly until the rate-limited HTTPS reverse proxy is configured and shown to preserve the raw request body and `X-Hub-Signature-256` unchanged for the relay's HMAC check.

- [ ] Configure the app secret, verify token, relay Header Auth secret, and n8n webhook URLs in the protected process environment.
- [ ] Keep the relay bound to loopback; place only the required callback behind a rate-limited HTTPS reverse proxy that preserves the raw body and signature header. Do not require HTTP Basic/auth that Meta cannot satisfy. Never publish the n8n editor.
- [ ] Verify Meta signature handling, test delivery, account-scoped identity mapping, read-receipt events, retries, and suppression using a test account/sheet.
- [ ] Confirm the recurring cost of the public HTTPS domain/network path. If no suitable no-cost path exists, leave the relay inactive and use documented manual message logging.

## 6. Final pre-activation and recovery

- [ ] Complete `node --test tests/*.test.cjs` with the approved Chrome for Testing build, Windows operations tests, and the target-version n8n fixtures.
- [ ] Confirm all P1/P2 release findings are closed, current hashes match tested exports, all product workflows remain inactive, and no credentials or test data leaked into the repository.
- [ ] Confirm the protected n8n and spreadsheet backups can be restored; record the runtime version, encryption-key handling, and restore owner.
- [ ] Record resource usage on the actual laptop. The current Windows host has more than 8 GB RAM; its measurements do not substitute for an 8 GB device test.
- [ ] Obtain the operator's final approval before activating workflows or changing live Sheets/Meta business data.

## Current verified boundary

The Chrome popup-to-loopback mock E2E, local regression suite, pinned n8n 3.4.4 source-build fixtures, Windows operations, Git Bash fixture, and one disposable Windows n8n 3.4.4 user-folder restore rehearsal have passed. The rehearsal restored one inactive workflow and zero stored credential records; its workflow export has 10 empty-ID credential references. A sanitized summary is at [windows-n8n-restore-rehearsal-20261207.json](evidence/windows-n8n-restore-rehearsal-20261207.json). The target n8n installation, authorized Google Sheets writes/formula evaluation, live Meta delivery, native macOS, and real 8 GB hardware remain unverified. See [GOALS.md](../GOALS.md), [TEST_REPORT.md](../TEST_REPORT.md), and [operations](operations.md) for evidence and limits.
