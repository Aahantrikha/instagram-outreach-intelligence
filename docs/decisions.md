# Decision log

## D-001: Keep n8n upstream unmodified

Use the official n8n GitHub repository as the runtime/reference and keep product workflows and extension in a separate project directory. This avoids maintaining a fork of a large application and keeps laptop resource use manageable.

## D-002: Manual-confirmed profile capture

Use visible-page fields only as editable suggestions. Do not scrape profile counts because Instagram page markup is unstable and access restrictions apply. Store metric provenance and permit unknown values.

## D-003: No automatic sending

Outbound content is stored as a draft and requires explicit human action in an approved Meta interface.

## D-004: Direct local Sheets service for lead capture

Lead intake, profile-history writes, official Business Discovery enrichment, and Meta event persistence use a small loopback Node.js service and Google Sheets API directly; n8n is optional for these CRM paths. The service has no npm runtime dependencies and requests the per-file `drive.file` scope for a workbook it creates. The local Meta relay verifies the signed callback, processes messages/read receipts, records context-aware review-only drafts, and never sends messages. Representative synthetic fixtures check draft parity with the n8n source. Live Google and Meta behavior remains unverified.
