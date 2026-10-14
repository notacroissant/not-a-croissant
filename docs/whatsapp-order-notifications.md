# WhatsApp order notifications

Prepared 2026-10-14. Automatic sends are OFF in Vercel production, preview and development (`TWILIO_WHATSAPP_ORDERS_ENABLED=false`). The existing SMS and manual WhatsApp configuration is preserved. No real customer messages were sent during implementation.

## Templates submitted to Meta

Account: My First Twilio Account (`ACfac0948ed5c53c138a4bf152a4ceb6d1`). Sender: `whatsapp:+19144547959`. The builder was empty before creation. All ten Text templates were submitted as Utility using fictitious Alex / NOT-1042 examples. The last observed state was **Received / under review**, not approved. Exact bodies and SIDs are in `src/lib/whatsappTemplates.ts`.

| Name | Language | Content SID | Observed status |
| --- | --- | --- | --- |
| not_order_received_en_v1 | en | HX135dd0545b0953831661ee321063d15e | Received |
| not_order_received_es_v1 | es | HXfe19eae647d36095507c25a07672ab55 | Received |
| not_date_confirmed_en_v1 | en | HX19121d61126212e3188fabda0d0688ec | Received |
| not_date_confirmed_es_v1 | es | HX3866631b621d04bf36c8fe875d17e3a4 | Received |
| not_payment_received_en_v1 | en | HXb97e73a20e21297fe9a6cdeda110483f | Received |
| not_payment_received_es_v1 | es | HX546c2e93ab1cfae8ff22e1d241f1273b | Received |
| not_pickup_ready_en_v1 | en | HX23bd82ecc01e99988654e69d0b1bcf97 | Received |
| not_pickup_ready_es_v1 | es | HXde60c6b82d699ff1e8603ad29e97d657 | Received |
| not_out_for_delivery_en_v1 | en | HXde292559e84f4dfe5bb729bb849829f4 | Received |
| not_out_for_delivery_es_v1 | es | HX2d4ded206959b022fdd0f0b8422e62a1 | Received |

Variables: `1` customer name, `2` order reference. Payment adds `3` verified order amount. Date confirmation adds `3` agreed date and only an explicitly confirmed slot, `4` Pickup/Recogida or Delivery, `5` secure order/payment details link. Ready/delivery adds `3` agreed date and `4` order details link. No requested slot is used as a confirmed promise. Receipt does not confirm availability or request payment. Date confirmation requests only a balance actually due. A Zelle screenshot or its acceptance never qualifies as bank verification.

## Consent and channels

Checkout has separate unchecked WhatsApp consent in English/Spanish. Server validation records the exact disclosure, version, phone, server timestamp, source, purpose and language. The order's language selects the template. Changing the phone/locale clears the checkbox. Requests select exactly one mobile channel: WhatsApp, SMS or none. Email remains independent. Legacy SMS consent and configuration are unchanged; there is no automatic cross-channel fallback. STOP/BAJA and Twilio error 21610 persist a separate WhatsApp opt-out. An opt-out is not silently erased by a later checkbox.

## Events, delivery and operational review

The real order transaction writes a durable `whatsappOrderEvents` record alongside the order change. Creation, schedule confirmation, verified Stripe/bank/manual payment, pickup-ready (status 2, pickup), and out-for-delivery (status 3, delivery) have explicit predicates. The bank verification endpoint records `whatsappBankVerifiedAt`; generic Zelle paid edits do not satisfy that check. A correction that becomes genuinely verified can then qualify. Payment notices are once per order; date notices are once per distinct confirmed schedule, including fulfillment. Returning to a previously notified status/date does not resend it.

Before sending, the dispatcher checks current order state, consent, phone, language, opt-out, event age, sender/account and the exact body/language/category/approval of all ten templates using Twilio's Content API. It reserves a deterministic message and the existing conversation lock in a transaction, then calls Twilio with SDK retries disabled. Messages are recorded as **NOT · Automático**, with order reference, Content SID, variables, provider SID and delivery history. Signed callbacks are deduplicated; late/out-of-order callbacks cannot regress delivered/read/terminal states. Existing webhook signature validation and the 24-hour restriction on free-text staff replies remain in place.

The daily cleanup job recovers only recorded events that have never been attempted. There is no scan of historical orders to generate messages. Pending events expire after 24 hours or become superseded when their relevant order details change. Once the provider attempt starts, no automatic retry occurs, including failures and unknown outcomes. Unknown outcomes retain the conversation lock. Inspect Twilio and reconcile the provider SID/status through a controlled administrative repair if no signed callback arrives; never clear the lock or delete the event merely to resend. `whatsappOrderEvents` retains blocked reasons and superseded/opted-out events; attempted messages and their status history appear in the inbox. These collections remain server-only under the existing Firestore rules.

## Activation procedure (not performed)

1. Verify all ten templates are approved as Utility, with the exact names, languages, bodies and SIDs above. If Meta rejects/reclassifies one, correct and resubmit it and update the manifest only after reviewing the new content. The dispatcher fails closed if any check fails or Twilio is unavailable.
2. Verify the existing server-only `TWILIO_ACCOUNT_SID`, `TWILIO_AUTH_TOKEN`, `TWILIO_WHATSAPP_FROM`, `TWILIO_WHATSAPP_ENABLED=true` and canonical `NEXT_PUBLIC_SITE_URL=https://www.notacroissant.com`. Never paste credentials into chat or source control. Keep SMS variables unchanged. The code also requires `VERCEL_ENV=production`.
3. Obtain an explicitly authorized test recipient. Set `TWILIO_WHATSAPP_ORDERS_TEST_TO` to that one E.164 number before any pilot. Set `TWILIO_WHATSAPP_ORDERS_ACTIVATED_AT` to the planned ISO UTC activation instant and enable `TWILIO_WHATSAPP_ORDERS_ENABLED=true` in a new production deployment only after approvals and configuration are complete. Preview/development sends are blocked. Create a new test order with explicit WhatsApp consent; exercise genuine transitions and verify messages plus signed delivery callbacks. Never fabricate a payment confirmation: use an actual verified test payment or simulated tests only.
4. For general release after successful pilot, remove the test-recipient restriction and set a NEW activation timestamp in the release deployment. Only orders created under that activation epoch can generate events. Orders placed before activation (including while disabled) and orders from a different epoch cannot receive retroactive notices. Roll back by setting the flag to false and redeploying; already submitted provider messages cannot be recalled.

## Automated verification

Unit/UI checks cover consent, one-channel selection, language, unchecked opt-in, automatic labels, errors/history and uncertain-send controls. Firestore emulator coverage includes concurrent attempts, all five transitions, repeated schedules/statuses, unsigned callbacks, duplicate and out-of-order callbacks, timeout reconciliation, bank verification versus receipts/partial balances, changed phone, cancellation, expiry, opt-out, approval gates, pilot recipient restrictions and server-side consent persistence. Existing SMS and WhatsApp manual-workspace suites are retained. Tests use demo Firestore projects and simulated Twilio/fetch calls, never production services.
