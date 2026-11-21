# Private pickup instructions

Set the server-only `PRIVATE_PICKUP_ADDRESS` in the production environment. Do not
use `NEXT_PUBLIC_*`, `config/store.pickupPoints`, public business settings, source
code, or order documents to store a residential pickup address.

The home address and a directions link appear only for noncancelled pickup orders
whose payment is confirmed and which have no outstanding balance. An uploaded or
accepted Zelle receipt alone does not unlock the address. Delivery orders never
receive it. The copy explains that pickup is at a private residence by prior order,
at the confirmed date and agreed time.

Authenticated account and guest customers use an owner-checked, private/no-store
endpoint. Manual private links use the existing verified token and receive the
same details in their read response. Existing paid pickup orders work immediately;
no migration or resend is needed. Cancelling/refunding an order removes future
access, but cannot recall a previous email.

Payment confirmation, date confirmation, ready-for-pickup and order-update emails
resolve the address server-side at send time, after checking the current order and
matching the exact customer recipient. No extra email is sent by this feature.
The public storefront and checkout remain address-free.

Validation: pickupDetails.test.ts covers authorization, payment eligibility,
recipient matching, escaping and public config exclusion. Customer and manual
tracking UI tests cover visibility and the directions link; manual tracking
emulator tests verify private-link access as payment and order state change.
