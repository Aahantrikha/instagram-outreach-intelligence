# Official follower and post-count enrichment

The local CRM exposes authenticated `POST /api/enrich` for a user-requested Business Discovery lookup. n8n is optional. The bearer token is read from `META_ACCESS_TOKEN` in the owner-only `backend/.env`; keep that token private and use an authorized Facebook User token with the permissions Meta currently requires for the account. The endpoint makes no request without a configured token.

Example local CRM request:

```json
{
  "username": "example.creator",
  "callerInstagramAccountId": "17841400000000000",
  "requestId": "9a51f2bb-85d9-4d51-9841-df9e24cba2ca"
}
```

POST it to `http://127.0.0.1:8789/api/enrich` with `Content-Type: application/json` and the same `X-Outreach-Token` used by the Chrome extension. The Node service serializes enrichment writes with lead saves and Meta event writes. Graph API version defaults to `v27.0` and can be set with `META_GRAPH_VERSION`.

The local path validates the username, caller account ID, and stable request ID; only enriches one matching existing lead; checks Meta's returned username; and accepts only biography, app-scoped ID, followers, and media count. It records `official_api` provenance and request-scoped MetricHistory IDs, preserves manual following/profile fields and lifecycle state, and recalculates the ratio only from known sources and valid timestamps. API/network errors never write profile data. This route has synthetic tests but has not been run with a real Meta token or Google Sheet.

The optional, inactive n8n implementation remains in `workflows/profile-enrichment.json` for teams using n8n. Its historic request contract uses snake_case field names; use the local camelCase request above for `POST /api/enrich`.

---

`workflows/profile-enrichment.json` is a separate, inactive n8n workflow for one user-requested Instagram Business Discovery lookup. It only queries the official Meta Graph API. It does not scrape Instagram, send messages, create leads, or fill missing metrics with zero.

## Supported data and limits

The workflow requests the target username, app-scoped `id`, `biography`, `followers_count`, and `media_count` through Business Discovery. It stores the returned biography in `Leads.bio` with `bio_source=official_api` and `bio_observed_at`; an omitted or null biography leaves the existing value and provenance unchanged. A returned empty string is a valid observation and may clear a prior bio. Sheet formula prefixes are escaped before the API value is written. It stores `media_count` as `post_count`. The returned username is required and checked against the requested handle. If Meta returns a numeric-string target ID, it is written to `Leads.instagram_account_id` with `instagram_account_id_source=official_api` and `instagram_account_id_observed_at`; if that field is absent, any existing ID and provenance are retained. A returned follower count is written to `Leads.follower_count` with `follower_source=official_api` and `follower_observed_at`; returned post count is written to `Leads.post_count` with `post_source=official_api` and `post_observed_at`. The latest-known follower/following ratio is recomputed when both values exist and following is nonzero; it stays blank for unknown values or zero denominator and is marked derived. Follower and post observations are upserted into `MetricHistory` with `source=official_api`; Lead Intake also records explicit manual profile values and derived ratio history. The legacy shared `metrics_source` and `metrics_observed_at` fields are retained but are not used to infer a retained count's source.

Meta's current IG User reference marks `biography`, `username`, `followers_count`, `media_count`, and `id` as public; the ID is available for Page-backed accounts. The field `follows_count` exists but is not marked Public, so the workflow does not request or infer a target following count. `name` is also not marked Public; keep using the user-confirmed display-name path. Business Discovery establishes that a target is an eligible Business or Creator account, but does not distinguish the exact account type or expose an `is_verified` field. The extension provides manual fields for biography, post count, account ID, exact account type, and verification state; n8n derives source and timestamp from confirmed field values. Personal targets, age-gated professional targets, missing supported fields, and API errors produce an unavailable result and do not reach either Sheets upsert. If only biography or a valid ID is returned, the existing lead can be updated without fabricating metric history. The workflow only enriches a lead already present in the `Leads` tab.

See Meta's [Business Discovery endpoint reference](https://developers.facebook.com/documentation/instagram-platform/instagram-graph-api/reference/ig-user/business_discovery), [IG User field reference](https://developers.facebook.com/documentation/instagram-platform/instagram-graph-api/reference/ig-user), and [Graph API version list](https://developers.facebook.com/docs/graph-api/changelog/versions). The workflow pins Graph API `v27.0`; review the version and endpoint requirements before upgrading it.

The endpoint reference currently specifies a Facebook User access token with `instagram_basic`, `instagram_manage_insights`, and `pages_read_engagement`. It also lists `ads_read` or `ads_management` when the user's Page role was granted through Business Manager. Configure the app and access level as Meta requires for the authorized account. Meta's Business Discovery overview and endpoint reference disagree about Unified Login support; this workflow uses the documented Facebook Login path only and does not assume Unified Login works.

## Google Sheets preparation

Before importing/activating the workflow:

1. Keep the existing `Leads` column order unchanged and add the appended provenance fields from `docs/Leads.csv` after existing columns. Do not reorder installed columns; preserve all rows and existing formulas.
2. Allow `posts` as a `MetricHistory.metric_name` value. Its header is unchanged.
3. Keep the existing `username` and `metric_observation_id` columns unique. The workflow matches leads by canonical username and metric history by `metric_observation_id`.
4. In n8n, replace `REPLACE_WITH_GOOGLE_SHEET_ID` on both Google Sheets nodes and attach the `Google Sheets account` credential.

The workflow updates only supported values returned by Meta and retains the lead ID, original creation time, cohort, lifecycle status, notes, manual following count, and any bio omitted or returned as null. It does not overwrite the user-confirmed display name, exact account type, or verified status. Google Sheets does not provide an atomic transaction across the two tabs; run one enrichment request at a time for a given lead.

## Credentials and activation

Import the workflow with `active=false`. Set up these credentials in n8n; credential values are intentionally absent from the export:

- **Outreach webhook token** — an HTTP Header Auth credential whose header name is `X-Outreach-Token`; choose a random local secret. The webhook uses this credential to authenticate the caller.
- **Meta Facebook User Access Token** — an HTTP Bearer Auth credential containing the authorized Facebook User token. Do not put the token in workflow parameters, the request body, or a URL.
- **Google Sheets account** — the OAuth credential authorized for the destination spreadsheet.

The endpoint also requires the caller's own professional Instagram account ID. It is not a secret and is supplied per request so the workflow does not contain a machine-specific account ID. Use the IG User ID for the professional account making the Business Discovery query, not the target lead's ID.

After configuration, first validate the request and response in a disposable test spreadsheet and with an authorized test Business/Creator account. Keep the workflow inactive until those checks pass. The project has no Meta or Google credentials here and has not performed a live request or write.

## Request contract

POST to `/webhook/outreach/profile-enrichment` with the `X-Outreach-Token` header and JSON body:

```json
{
  "username": "example.creator",
  "caller_instagram_account_id": "17841400000000000",
  "request_id": "9a51f2bb-85d9-4d51-9841-df9e24cba2ca"
}
```

`request_id` is a caller-generated idempotency key (16–100 alphanumeric, underscore, or hyphen characters). Generate a new ID for each intended refresh and reuse it if retrying that same request. Follower/post history IDs use `<lead_id>|<metric>|<request_id>`. When a fresh official follower count recalculates a known follower/following ratio, the derived ratio is also written to MetricHistory with the latest component observation time and `source=derived_from_latest_known_counts`; retries upsert the same row. A zero denominator produces no ratio value/history observation.

Responses are JSON. An existing lead with returned metrics reports `status=updated`. A missing CRM lead returns `status=lead_not_found` without calling Meta. Unsupported, ineligible, missing, or invalid metric data returns `status=unavailable`; it does not update a lead or history row. Network failures fail the n8n execution before Sheets writes.

## Build and local verification

The workflow JSON embeds the versioned Code-node sources under `workflows/profile-enrichment-*.js`. Regenerate it after changing those sources:

```sh
node scripts/build-profile-enrichment-workflow.cjs
```

`tests/profile-enrichment.test.cjs` evaluates the actual Code-node bodies with fixtures, checks graph routing and credential boundaries, and verifies the JSON stays inactive. Those fixture tests do not establish Meta permissions, API response behavior for a live target, or Google Sheets writes.
