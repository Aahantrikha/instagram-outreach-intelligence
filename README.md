# Instagram Outreach Intelligence

Single-user, local-first lead CRM built around Google Sheets, with a Chrome extension for user-confirmed profile logging. Lead capture and spreadsheet writes run in a small built-in Node.js service; n8n is not required for that path. Instagram API access is optional and permission-bound. Unsupported profile metrics can be entered manually with a source and timestamp. No message is sent without a human action.

## Current status

The local Node CRM supports lead intake, Google Sheets persistence, user-recorded manual outreach, signed Meta message/read-receipt events, human-review draft suggestions, and official Business Discovery enrichment. Its outreach form records messages a person already sent; the CRM never sends them. n8n is optional and its workflow exports are retained for teams that want them. Mock tests cover OAuth, workbook setup, lead upsert, metric and enrichment history, verified rename history, manual outreach logging/retry, Meta event persistence, triage, exact reply linkage, and unsent draft suppression. Real Google authorization, Sheet creation/writes, Meta delivery, and the target 8 GB Mac Neo resource check remain unverified.

## Project contents

- `docs/`: architecture, requirements traceability, threat model, decisions.
- `extension/`: Manifest V3 extension source.
- `backend/`: loopback CRM server, direct Sheets client, and Google desktop OAuth setup (Node built-ins only).
- `workflows/`: importable n8n workflow JSON.
- `tests/`: local checks and fixtures.
- `docs/deployment-checklist.md`: staged installation, credential, validation, and release gates.
- [`MACBOOK-HANDOFF.md`](MACBOOK-HANDOFF.md): clone, restore local setup, and resume the active work on macOS.
- `backend/.env.example`: local setup template. OAuth refresh and extension API tokens are stored outside the repository.
- `docs/screenshots/extension-popup.png`: synthetic Chrome extension popup capture.

## Constraints

Zero required recurring costs, macOS and Windows, 8 GB RAM, Sheets as shared store, official APIs only, no fabricated data, no automatic outreach. The Node service adds no npm dependencies; testing on the target 8 GB Mac Neo remains open.
