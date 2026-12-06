# Local Chrome extension E2E fixture

These checks use only a local mock endpoint. They do not run n8n, write Google Sheets, or contact Instagram or Meta.

## Automated popup-to-endpoint test

The repeatable browser test requires Node.js 22 or newer and an official [Chrome for Testing build](https://googlechromelabs.github.io/chrome-for-testing/). Regular branded Chrome is not used because current branded builds ignore the command-line flags for loading unpacked extensions.

Set `CHROME_FOR_TESTING_PATH` to the Chrome for Testing executable, then run:

```powershell
$env:CHROME_FOR_TESTING_PATH = 'C:\path\to\chrome-win64\chrome.exe'
node --test tests/chrome-e2e.test.cjs
```

The test starts its own in-process mock on `127.0.0.1:5678`, loads the unpacked extension in a fresh temporary Chrome profile, verifies `manifest.action.default_popup` points to `popup.html`, and opens that document directly. The mock delays the first response and returns HTTP 503, then succeeds on an explicit retry. The test verifies the save button disables immediately, a repeated click during the request adds no submission, failed submissions preserve the entered data with a retry instruction, and the retry preserves the lead/profile fields and timestamps. Profile fields in this fixture are manually entered; it verifies biography, post count, exact-text Instagram account ID, account type, verification boolean and ISO profile capture time. The payload field list and no-send behavior are also checked. The browser toolbar icon itself is not clicked, so toolbar placement and click behavior remain unverified.

If port 5678 is already occupied, the test skips without stopping, replacing, or displacing that process. The fixture token is `outreach-e2e-only-token`; it is not a business credential. The mock retains captured fields only in memory and does not log token or payload.

The project suite includes this E2E test. To run it with the other Node checks, set `CHROME_FOR_TESTING_PATH` and run `node --test tests/*.test.cjs`. Without the variable, the browser test skips.

To save a reproducible screenshot of the populated synthetic popup before submission, also set `OUTREACH_E2E_SCREENSHOT_PATH` to a PNG path and run `node --test tests/chrome-e2e.test.cjs`. The checked-in `docs/screenshots/extension-popup.png` is generated this way; it depicts the extension popup document directly, not a toolbar click or a live Instagram account.

![Chrome extension popup with synthetic lead fields](screenshots/extension-popup.png)

## Manual mock setup

1. Verify `127.0.0.1:5678` is free. Do not stop or replace an existing n8n process. If free, run `node tests/mock-n8n.js` from the project directory; the server binds only to `127.0.0.1`.
2. Load the unpacked extension from the `extension` directory using `chrome://extensions` Developer mode.
3. Set endpoint to `http://localhost:5678/webhook/outreach/leads-v2` and token to `outreach-e2e-only-token`.
4. Enter a synthetic username, optional name/notes/counts, submit, and confirm “New lead saved.” Stop the mock with Ctrl+C.
5. To inspect update or HTTP 503 UI, restart with `OUTREACH_E2E_MODE=updated node tests/mock-n8n.js` or `OUTREACH_E2E_MODE=failure node tests/mock-n8n.js`.

The workflow's display-name and notes limits are 120 and 2,000 characters. Unit tests accept those boundaries and reject the next character.
