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
- A local n8n installation if you want to import/run workflows. First record its version and installation channel; keep its editor on localhost. Do not upgrade an existing instance as part of this handoff.
- A Google account and authorized test spreadsheet for live Sheets work. Meta app/account access and a public HTTPS callback are separate prerequisites for live message delivery.

## Resume from the tracked project state

Read these files first:

1. `AGENTS.md` for repository and safety rules.
2. `GOALS.md`, `PLAN.md`, `TASKS.md`, and `PROGRESS.md` for remaining acceptance gates.
3. `REVIEW_LOG.md` and `TEST_REPORT.md` for independent findings and actual evidence.
4. `docs/deployment-checklist.md` and `docs/operations.md` before configuring n8n or credentials.

The workflows are intentionally inactive. Current acceptance gaps include authorized n8n-to-Sheets writes and Apps Script initialization, authorized Meta delivery, the target n8n runtime/concurrency policy, native macOS and real 8 GB hardware checks, physical Chrome toolbar interaction, and human client acceptance. Do not report any of these as verified based on local fixtures.

## Run checks on the MacBook

From the repository root:

```sh
node --test tests/*.test.cjs
sh tests/ops-safety.sh
bash -n scripts/start-n8n.sh scripts/backup-n8n.sh scripts/assert-loopback-listener.sh scripts/ops-common.sh
```

The Chrome popup-to-mock test may skip if Chrome for Testing is unavailable; record that clearly. Use `TEST_REPORT.md` to capture actual results. The repo's Windows operations suite is PowerShell-specific and is not a substitute for native Mac testing.

## Load the extension

1. Open `chrome://extensions` in Chrome.
2. Enable **Developer mode**, choose **Load unpacked**, and select this checkout's `extension/` folder.
3. Pin Outreach Lead Logger from the Extensions menu.
4. Use only a local synthetic n8n fixture until a test webhook and credential are configured. Follow `docs/browser-e2e.md` and the deployment checklist.

## Keep credentials and business data local

`backend/.env.example` is a template only. If the relay is intentionally configured, create `backend/.env` locally, fill it with approved secrets, and verify it remains ignored by Git. Create or configure n8n credentials in the local n8n credential store; never add them to workflow exports, screenshots, documentation, or commits. Do not copy a Windows n8n data folder to macOS without a protected backup, matching encryption key, and restore plan.

The reporting formulas were manually evaluated in a disposable Sheet during development. No Apps Script initializer or n8n workflow wrote to that Sheet. Obtain authorization and use a fresh disposable spreadsheet for the direct-write acceptance test.
