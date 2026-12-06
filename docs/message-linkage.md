# Original outreach links and response time

## Automatic link rule

Meta's Instagram webhook reference documents a `reply_to` object on message events, and Meta's changelog says this reply reference is available on Message and Echo webhooks and the Conversations API. This project uses the webhook `message.reply_to.mid` value as an exact provider message ID. See the [Instagram webhook reference](https://developers.facebook.com/docs/graph-api/webhooks/reference/instagram) and the [Instagram Messaging API changelog](https://developers.facebook.com/documentation/business-messaging/instagram-messaging/changelog).

The relay stores that value as `MessageEvents.reply_to_message_id`. n8n links it to an `OutreachHistory` row only when all of these values match: `provider_message_id` equals the webhook MID, `lead_id` equals the event's exact `IdentityMap` match, `account_id` and `platform_user_id` equal the event's scoped identity, and the row is a completed `sent_manual` event with `outcome=sent` and nonblank `sent_text`. The linked ID and `linkage_source=official_reply_to_mid` are stored in MessageEvents. Matching message text, timing, username, or a conversation read watermark never creates a link.

`response_time_seconds` is computed as inbound `event_at` minus the linked outreach `occurred_at`. Both must be explicit ISO timestamps and the difference must be nonnegative. An exact MID link may still be retained when either timestamp is missing or invalid; the latency then remains blank with `response_time_source=unknown`. No outgoing message ID or time is fabricated.

This implementation consumes webhook `reply_to.mid`; it does not call the Conversations API. Meta documents `/{conversation-id}/messages` for conversation messages and the Message endpoint for an individual message, with account tokens and permissions required. A future authorized API reconciliation could use these endpoints only after receiving the exact conversation and matching the exact reply/message IDs; it must not join by nearest timestamp or text. See Meta's [Conversation reference](https://developers.facebook.com/docs/graph-api/reference/v27.0/conversation), [Conversation messages edge](https://developers.facebook.com/docs/graph-api/reference/v27.0/conversation/messages/), and [Message reference](https://developers.facebook.com/docs/graph-api/reference/v27.0/message). The project has no live Meta credentials, so no live webhook delivery or conversation request is claimed.

## Operator-maintained IDs and manual fallback

`OutreachHistory` adds `provider_message_id`, `account_id`, and `platform_user_id`. After a manual send, enter the exact provider message ID only when it is available in a verified Meta outbound event and the operator can confirm that event belongs to this send. Use the account and platform ID from the verified IdentityMap association. Keep these IDs as text. Leave any unavailable value blank.

If Meta does not supply a usable reply reference or no matching sent row has its exact provider message ID, leave the automatic link unknown. An operator may manually review the message and outreach in Meta, then set the exact `original_outreach_id` and `linkage_source=manual_user_verified` on MessageEvents. Set `response_time_seconds` and `response_time_source=manual_user_verified` only after verifying both timestamps and the exact original outreach. If either cannot be verified, leave latency blank. Workflow retries preserve this manual choice.

The workflow never sends a message. Read receipts remain opaque events and are not used for message or outreach linkage. New sheet installations use the expanded CSV headers; existing sheets must append the new fields without moving existing columns before workflow activation.
