# MacBook handoff

This repository contains the product source and project records. It does not contain n8n user data, Google/Meta credentials, a connected business spreadsheet, or a production approval. Those stay on the operator's device and must be configured again locally.

## Clone the working branch

Install Git and GitHub CLI, sign in to the authorized GitHub account, then clone the active branch:

```sh
gh auth login --hostname github.com
gh auth setup-git
gh repo clone Aahantrikha/instagram-outreach-intelligence
cd instagram-outreach-intelligence
git switch codex/instagram-outreach-crm
git status --short --branch
```

If HTTPS authentication is unavailable, configure GitHub SSH access and clone the same branch using its SSH URL.

## Local tools

- macOS with Chrome or another Chromium browser supporting Manifest V3.
- Node.js 20.19 through 24.x, npm, and Git. The local tests use Node's built-in test runner; there is no project-level `npm install` step.
- A local n8n installation only if you want to import/run the optional workflow exports. The CRM core uses the local Node service and does not require n8n. If using n8n, record its version and installation channel; keep its editor on localhost and do not upgrade an existing instance as part of this handoff.
- A Google account and authorized test spreadsheet for live Sheets work. Meta app/account access and a public HTTPS callback are separate prerequisites for live message delivery.

## Resume from the tracked project state

Read these files first:

1. `AGENTS.md` for repository and safety rules.
2. `GOALS.md`, `PLAN.md`, `TASKS.md`, and `PROGRESS.md` for remaining acceptance gates.
3. `REVIEW_LOG.md` and `TEST_REPORT.md` for independent findings and actual evidence.
4. `docs/deployment-checklist.md` and `docs/operations.md` before configuring n8n or credentials.

The optional n8n workflows are intentionally inactive. Current acceptance gaps include authorized Google OAuth and direct Sheets writes, Apps Script initialization, authorized Meta delivery, target 8 GB hardware checks, physical Chrome toolbar interaction, and human client acceptance. Do not report any of these as verified based on local fixtures.

## Run checks on the MacBook

From the repository root:

```sh
node --test tests/*.test.cjs
sh tests/ops-safety.sh
bash -n scripts/start-n8n.sh scripts/backup-n8n.sh scripts/assert-loopback-listener.sh
```

The Chrome popup-to-mock test may skip if Chrome for Testing is unavailable; record that clearly. Use `TEST_REPORT.md` to capture actual results. The repo's Windows operations suite is PowerShell-specific and is not a substitute for native Mac testing.

## Load the extension

1. Open `chrome://extensions` in Chrome.
2. Enable **Developer mode**, choose **Load unpacked**, and select this checkout's `extension/` folder.
3. Pin Outreach Lead Logger from the Extensions menu.
4. Use only the synthetic test fixtures until Google OAuth and a test Sheet are configured. Follow `docs/browser-e2e.md` and the deployment checklist.

## Configure the direct Google Sheets CRM

The direct CRM is the recommended path for the 8 GB Mac Neo target; it does not require n8n or an npm install. Continue only on a disposable test spreadsheet until the local save and readback checks pass.

1. In Google Cloud Console, select/create the project and enable the Google Sheets API. Since this is a single-user local CRM, choose **Personal mode** for the OAuth app if you will authorize with the same Google account that creates it. Google says Personal mode is owner-only, avoids OAuth verification and the seven-day testing-token expiry, and cannot later be changed to External or Internal. Then create a **Desktop app** OAuth client. If you use an External app in Testing instead, add the account as a test user and expect its refresh token to expire after seven days. Keep the client ID and secret on the Mac; do not paste them into chat. See Google's [Desktop OAuth guide](https://developers.google.com/identity/protocols/oauth2/native-app) and [Personal mode setup and limitations](https://support.google.com/cloud/answer/15544987?hl=en).
2. Load this checkout's `extension/` folder in Chrome. Its manifest now contains a stable public key and the expected extension ID is `ahhflmbglhlahpjffdlhmlnkabcbpnkg`, prefilled in `backend/.env.example`. If this unpacked extension was loaded before that key was added, remove the old entry and load it again so Chrome uses the stable ID. Create `backend/.env` from the example with owner-only permissions; set the two OAuth client values. Leave `GOOGLE_SHEETS_ID` as the placeholder for workbook creation.
3. Run `node backend/authorize-google.cjs` and complete sign-in in the system browser. Then run `node backend/create-workbook.cjs` to create the new CRM workbook and save its ID locally.
4. Start `node backend/start-crm.cjs`, set its printed local API token in the extension, and use **Check local CRM connection**. Confirm the Leads header check passes before saving a synthetic test lead. Verify that the lead and its history appear in the test workbook.
5. Run `scripts/setup-reporting.gs` from that workbook's Apps Script editor for dashboard formulas and compatibility views. Record any write/readback or formula failure in `TEST_REPORT.md` before using real prospect data.

The local acceptance suite and offline benchmark do not replace this authorized live Sheets test. Never send OAuth values or the local API token in chat or commit them.

## Keep credentials and business data local

`backend/.env.example` is a template only. If the relay is intentionally configured, create `backend/.env` locally, fill it with approved secrets, and verify it remains ignored by Git. Create or configure n8n credentials in the local n8n credential store; never add them to workflow exports, screenshots, documentation, or commits. Do not copy a Windows n8n data folder to macOS without a protected backup, matching encryption key, and restore plan.

The reporting formulas were manually evaluated in a disposable Sheet during development. No Apps Script initializer or n8n workflow wrote to that Sheet. Obtain authorization and use a fresh disposable spreadsheet for the direct-write acceptance test.
