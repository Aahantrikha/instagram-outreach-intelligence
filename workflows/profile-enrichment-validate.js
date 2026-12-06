// n8n Code node source: validate an explicit request for one Business Discovery lookup.
const body = $json.body ?? $json;
const username = String(body.username ?? '').trim().replace(/^@+/, '').toLowerCase();
if (!/^[a-z0-9._]{1,30}$/.test(username)) throw new Error('Invalid Instagram username');

const callerInstagramAccountId = String(body.caller_instagram_account_id ?? '').trim();
if (!/^\d{5,30}$/.test(callerInstagramAccountId)) throw new Error('caller_instagram_account_id must be a professional Instagram user ID');

const requestId = String(body.request_id ?? '').trim();
if (!/^[A-Za-z0-9_-]{16,100}$/.test(requestId)) throw new Error('request_id must be a stable 16-100 character idempotency key');

return { json: { username, caller_instagram_account_id: callerInstagramAccountId, request_id: requestId } };
