# Instagram Outreach Intelligence

Single-user, local-first lead CRM built around n8n and Google Sheets, with a Chrome extension for user-confirmed profile logging. Instagram API access is optional and permission-bound. Unsupported profile metrics can be entered manually with a source and timestamp. No message is sent without a human action.

## Current status

Development implementation with tested local helpers, Chrome extension source, and n8n workflow exports. The installed n8n target, Google/Meta credentials, and HTTPS relay are not available in this workspace, so live synchronization and messaging are unverified. n8n is used as an upstream runtime; its core is not modified.

## Project contents

- `docs/`: architecture, requirements traceability, threat model, decisions.
- `extension/`: Manifest V3 extension source.
- `workflows/`: importable n8n workflow JSON.
- `tests/`: local checks and fixtures.
- `docs/deployment-checklist.md`: staged installation, credential, validation, and release gates.
- [`MACBOOK-HANDOFF.md`](MACBOOK-HANDOFF.md): clone, restore local setup, and resume the active work on macOS.
- `docs/screenshots/extension-popup.png`: synthetic Chrome extension popup capture.

## Constraints

Zero required recurring costs, macOS and Windows, 8 GB RAM, Sheets as shared store, official APIs only, no fabricated data, no automatic outreach.
