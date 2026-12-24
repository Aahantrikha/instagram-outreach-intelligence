# Local Chrome extension E2E fixture

The automated browser test launches the unpacked extension and connects it to the actual local CRM HTTP server backed by isolated in-memory Sheets. It does not call Google, n8n, Instagram, or Meta.

## Automated popup-to-CRM test

The test requires Node.js 22 or newer and an official [Chrome for Testing build](https://googlechromelabs.github.io/chrome-for-testing/). Regular branded Chrome is not used. Set `CHROME_FOR_TESTING_PATH` and run:

```sh
CHROME_FOR_TESTING_PATH='/path/to/Google Chrome for Testing' node --test tests/chrome-e2e.test.cjs
```

The test starts the direct CRM on `127.0.0.1:8789`, loads the extension in a fresh temporary Chrome profile, and opens the popup document directly. Chrome DevTools grants the isolated extension origin the `loopback-network` permission for the test. The popup first probes local service health, then uses a synthetic token for an authenticated read-only check of the complete Leads header. It makes no Sheet write for either connection check. The first lead write fails synthetically, then an explicit retry updates a seeded lead while preserving its stable ID and adding one unsent initial draft. The extended fixture also marks that draft as manually sent and checks that the same row keeps the draft and stores synthetic sent text and the contact timestamp. This exercises spreadsheet logging only; no message is sent. All records stay in memory. The extended browser case has not yet been rerun with Chrome for Testing.

On Chrome 142 and later, Chrome gates loopback access behind its Local Network Access permission. The automated test grants that permission through DevTools; it does not verify the first-run interactive permission prompt on a normal user profile. The user can press **Check local CRM connection** in the connection section to trigger this permission. With a local API token entered, the button also verifies Google access and the Leads schema; without a token, it confirms only local service health. Allow the extension to connect when Chrome asks. The physical toolbar click is also untested; the test opens the configured popup document directly.

If port 8789 is occupied, the browser test skips without stopping or displacing the existing process. The project suite includes this E2E test; without `CHROME_FOR_TESTING_PATH`, it skips.

For a screenshot, set `OUTREACH_E2E_SCREENSHOT_PATH` to a PNG path and run the browser test. The checked-in `docs/screenshots/extension-popup.png` depicts synthetic fields in the popup document, not a live account.

![Chrome extension popup with synthetic lead fields](screenshots/extension-popup.png)

## Manual local CRM setup

1. Start the local CRM using the setup instructions in the project README. It listens on `127.0.0.1:8789`.
2. Load the unpacked extension from the `extension` directory through `chrome://extensions` with Developer mode enabled.
3. Set the endpoint to `http://127.0.0.1:8789/api/leads` and enter the local CRM API token configured in `backend/.env`.
4. Press **Check local CRM connection**. If Chrome prompts for loopback/Local Network Access, allow the extension to connect. With the API token configured, confirm the Google Sheets/Leads-header status; without a token, this checks only local service health.
5. Submit a synthetic lead and confirm the saved status and spreadsheet rows after completing Google OAuth setup.
