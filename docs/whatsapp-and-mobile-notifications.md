# NOT shared WhatsApp inbox and mobile notifications

For the October 14, 2026 order-template integration and its disabled rollout, see [WhatsApp order notifications](whatsapp-order-notifications.md). The setup notes below describe the original inbox rollout.

The admin panel includes Clients → WhatsApp (`/app/admin?s=whatsapp`). Access is limited to administrators. The new collections are accessed only through authenticated server routes; existing Firestore rules deny unmatched collections.

## Mobile notifications

This uses native Web Push with a root service worker (`/not-push-sw.js`). It does not need a Front subscription, a native mobile app, or a Firebase console VAPID key. Existing FCM registrations remain supported. Registration, test delivery, and removal are per device. Notification delivery checks the user's current administrator role; revoked accounts are removed. Signing keys never leave the server except for the public key.

Configure `WEB_PUSH_PUBLIC_KEY` and `WEB_PUSH_PRIVATE_KEY` in the canonical production Vercel project `not-a-croissant-app`. Generate a pair with web-push's `generateVAPIDKeys()`. Keep the private key in a sensitive environment variable. Redeploy after configuring them. These variables have NOT been created in this change: automatic approval review blocked the production secret mutation pending explicit authorization.

On iPhone/iPad, add NOT to the Home Screen, open the installed app, sign in, and tap **Activar en este dispositivo**. Repeat on each of the three devices and use **Enviar prueba**. A successful server delivery does not prove the device displayed it; confirm the actual notification on the device. Focus settings and OS notification permissions still apply.

Push triggers include new orders, Zelle receipts, incoming WhatsApp messages, and confirmed payments. Payment alerts are deduplicated per order. Push is best effort; failed deliveries do not undo an order or payment. No timed escalation/reminder scheduler is enabled in this change.

## WhatsApp activation

The account's existing Twilio number must be registered as a WhatsApp sender through Twilio Self Sign-up and Meta. Sign-in was not completed during implementation; no number has been registered, no paid service has been purchased, and no customer messages were sent.

Server variables:

- `TWILIO_ACCOUNT_SID` (already present)
- `TWILIO_AUTH_TOKEN` (server-only; absent during preparation)
- `TWILIO_WHATSAPP_FROM=whatsapp:+<registered-number>`
- `TWILIO_WHATSAPP_ENABLED=true` only after registration and a verified sender

Configure the WhatsApp sender's webhook with POST to:

- `https://www.notacroissant.com/api/whatsapp/incoming`
- `https://www.notacroissant.com/api/whatsapp/status`

Outbound replies include their own status callback with the thread/message IDs. Callbacks validate Twilio's signature using the exact canonical URL and Account SID. SMS settings and the pending A2P campaign are independent and remain disabled. WhatsApp registration does not approve SMS.

## Team workflow

Select a conversation, press **Atender**, reply, link an order if appropriate, and mark it resolved when finished. Another admin can explicitly **Tomar conversación**, but not while an outbound request is pending. Every reply has a durable client request ID and a transaction lock. Provider timeouts preserve an uncertain state instead of resending automatically. A signed status callback can reconcile that state. If no callback arrives, inspect the message in Twilio and reconcile its provider SID/status before removing the lock through a controlled administrative repair; there is no unsafe reset button.

Free-text replies are limited to the 24-hour customer service window. Outside it, use an approved template in Twilio or wait for a new customer message. Automatic order notifications to customers through WhatsApp and a template editor are not enabled. Incoming attachment counts are displayed; viewing/sending attachments in this panel is not implemented. Review attachments in Twilio.

The inbox refreshes every ten seconds while visible and keeps conversation drafts and older loaded messages. The API provides paginated conversation and message history. Existing credentials and customer/payment flows are preserved.

## Verification

Unit checks cover reply-window limits, signature/status boundaries, safe push provider endpoints, revoked roles, expired subscriptions, and navigation. Firestore emulator tests cover forged webhooks, duplicate inbound callbacks, concurrent claiming, idempotent outbound replies, and uncertain provider results. Real device notifications and real-number WhatsApp delivery require activation and have not yet been verified.

