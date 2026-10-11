# Order SMS: campaign correction and activation

The restored program is for order messages only. This does not register customers for marketing or send promotion codes by SMS.

## Public verification URLs

- Program information and exact disclosure: https://www.notacroissant.com/sms
- Actual checkout contact form: https://www.notacroissant.com/app/checkout?step=details#sms-consent
- Actual Zelle order contact form: https://www.notacroissant.com/app/order?step=details#sms-consent
- Privacy: https://www.notacroissant.com/privacy#sms
- Terms: https://www.notacroissant.com/terms#sms

These are the live forms. `step=details` opens the actual details step; it does not collect or submit anything by itself and does not waive product, contact, date, stock, payment or server validation. No login or cart is needed to inspect the checkbox. To place an order, customers choose products and supply the required contact details; SMS remains optional. A new visit never preselects the checkbox, and changing the number clears it.

## Campaign description

Not a Croissant sends automated transactional SMS about bakery orders to customers who explicitly choose SMS at checkout. Messages include order confirmations, private order links, payment instructions and reminders, and pickup or delivery updates. Message frequency varies by order. No marketing messages, purchased lists, or third-party lead generation. Customers can order without SMS consent and continue receiving email order updates.

## Message Flow / Call to Action — ready to paste

Customers opt in while placing their own order on Not a Croissant's website. The actual optional SMS checkbox and phone field are publicly visible without login at https://www.notacroissant.com/app/checkout?step=details#sms-consent and https://www.notacroissant.com/app/order?step=details#sms-consent (Zelle orders). These are two entry points to the same live checkout. Customers enter their mobile number and must affirmatively select a separate checkbox that is unchecked by default. SMS is optional, separate from accepting terms, and never required to purchase. Entering a phone number alone is not consent. The selection is recorded only on submission of the order, with the number, server timestamp, language, source form and exact disclosure version. The checkbox identifies Not a Croissant and order-only messages (confirmations, private order links, payment instructions/reminders, pickup/delivery updates), variable frequency, message/data rates, STOP to unsubscribe, HELP for help, no marketing, and consent not being a condition of purchase. Both English and Spanish disclosures are available. The full program and disclosure are at https://www.notacroissant.com/sms. Privacy: https://www.notacroissant.com/privacy#sms. Terms: https://www.notacroissant.com/terms#sms. Privacy expressly excludes sharing mobile information and SMS opt-in consent with third parties or affiliates for marketing/promotional purposes; service providers only process necessary data to operate order messaging. Help: hola@notacroissant.com. These website checkboxes are the only enrollment paths; START only resumes previously chosen order messages after STOP. Sending stays disabled until the campaign is verified and the service is activated.

## Sample messages

Use the registered Not a Croissant brand name. Substitute actual order references and first-party order URLs; do not use shared URL shorteners.

1. Not a Croissant: We received your order NAC-123456. View order details and payment instructions: https://www.notacroissant.com/app/orders#order-example. Reply STOP to unsubscribe, HELP for help.
2. Not a Croissant: Your order NAC-123456 is ready. View pickup details: https://www.notacroissant.com/app/orders#order-example. Reply STOP to unsubscribe, HELP for help.
3. Not a Croissant: Recibimos tu pedido NAC-123456. Detalles e instrucciones de pago: https://www.notacroissant.com/app/orders#order-example. Responde STOP para darte de baja, HELP para ayuda.
4. Not a Croissant: Tu pedido NAC-123456 está en camino. Consulta la entrega: https://www.notacroissant.com/app/orders#order-example. Responde STOP para darte de baja, HELP para ayuda.

The `order-example` fragment is illustrative sample text, not an evidence page. Actual messages use the intended customer's authenticated order URL or the existing private guest link on the same domain.

## Existing campaign

Correct the existing rejected campaign; do not recreate the brand or buy another number just for this rejection. Keep its registered use case unless Twilio specifically requires a correction. Replace the incomplete CTA with the flow above, include both actual form URLs, update the privacy/terms fields and order-only sample messages, and submit for review. No approval can be promised before Twilio's review. The account login and any Twilio registration attestations must be completed by the account holder if required.

## Required Messaging Service settings

Before activation, configure the existing Messaging Service's incoming webhook to POST to:

https://www.notacroissant.com/api/sms/incoming

Enable **Advanced Opt-Out**. Keep STOP and START handling, configure HELP, and use branded confirmations, e.g.:

- STOP: Not a Croissant: You have unsubscribed from order SMS. No more messages will be sent. Reply START to resume.
- START: Not a Croissant: Order SMS has resumed for orders you previously chose. Frequency varies by order. Message and data rates may apply. Reply STOP to unsubscribe or HELP for help.
- HELP: Not a Croissant: For help with order SMS, email hola@notacroissant.com or visit https://www.notacroissant.com/sms. Reply STOP to unsubscribe. Message and data rates may apply.

The signed incoming webhook records STOP/START without sending duplicate confirmations when Advanced Opt-Out has already handled them. Provider rejection 21610 also suppresses further sends. Outgoing status callbacks are supplied per message; callbacks validate the Twilio SDK signature and canonical URL. They record actual acceptance/delivery/failure separately.

## Vercel activation

Use the primary project `not-a-croissant-app`. Server-only production variables:

- `TWILIO_ACCOUNT_SID`: the account owning this campaign.
- `TWILIO_AUTH_TOKEN`: set securely as a sensitive production variable; never paste it into chat, commit it or expose it under `NEXT_PUBLIC_`.
- `TWILIO_MESSAGING_SERVICE_SID`: the existing Messaging Service.
- `TWILIO_BRAND_REGISTRATION_SID`: the registered brand.
- `TWILIO_SMS_ENABLED`: stays `false` until service settings and approval are confirmed, then set `true` and redeploy.
- `NEXT_PUBLIC_SITE_URL`: must be the same canonical HTTPS origin used by Twilio webhook settings.

Even after enabling, the server queries the service's A2P registration and sends only when the actual campaign is `VERIFIED` for this account, brand and Messaging Service. Preview deployments never send SMS. A logistics phone or a historical receipt alone never enables sending. Pending historical messages are not queued for bulk dispatch when activation occurs.

SMS is connected to order creation, payment confirmation, Zelle receipt review, confirmed dates, payment reminders and ready/delivery status changes. Each event has a durable deduplication record. A network timeout stays unknown and is not blindly retried, to avoid duplicate charges/messages. Email remains available throughout.

## Official references

- https://www.twilio.com/docs/api/errors/30909
- https://help.twilio.com/articles/11847054539547-A2P-10DLC-Campaign-Approval-Requirements
- https://www.twilio.com/docs/messaging/tutorials/advanced-opt-out
- https://www.twilio.com/docs/usage/webhooks/webhooks-security
- https://www.twilio.com/docs/messaging/api/usapptoperson-resource
