# Private customer link for manually entered orders

An order created inside the admin panel has `source=manual` and `userId=manual`.
The standard /app/orders, /app/pay and guest session links do not grant access to
that manual order. Do not send the raw /app/pay?order= URL to a manual customer.

## Use

In **Hoy / Pedidos**, open the manual order. Select **Crear y copiar enlace del
pedido** and send the copied link directly to the intended client via WhatsApp,
DM or email. New links remain valid while the order is active, then for 30 days
after closure. Reissuing preserves previous valid links; explicit replacement
revokes all previous links. Legacy links keep their original 14-day deadline.
The private secret stays in the URL fragment, is
kept only in the customer's browser session, and is stored as a SHA-256 digest
on the server.

The link shows the order number and basic status. To see products, scheduling,
contact information or a paid pickup address, the customer enters a one-time
code sent to the email already on the order. Code verification also lets them
correct their name or phone, propose an address, or leave a note. Only staff
can change the email used for verification. For a manual order without an
email, add the customer's email in the panel so they can verify their access.
The address proposal never changes the active delivery route until an admin
selects **Aplicar dirección** in the order workspace (or rejects it). A
successful save notifies admins; no new order or charge is created.

For an unpaid manual Zelle order, the page accepts a JPG/PNG/WebP screenshot
compressed to under 4 MB. The server validates and stores the image in the
normal Firebase bucket, associates it with the original order, and invokes the
existing OCR/payment-proof review. A screenshot is *not* a confirmed bank
payment. Admin staff still verify the transfer. The customer cannot change
items, prices, payment status or delivery date.

The link and code checks are rate-limited. The code expires in 10 minutes and
can be used once. The verified browser session lasts up to eight hours and
applies to the specific link, order and recorded email. Issuing links and
approving addresses require admin authentication. Closed orders remain readable
with valid access. Cancellation or refund blocks changes. Explicitly replace all links
if one was sent to the wrong recipient. Do not put secrets in logs, query parameters,
analytics, SMS previews or screenshots.

## Validation

Use Firestore emulators and an authorized preview for tests. Never create real
customer orders, send a real Zelle transfer or mark an order paid for QA.
Release only after dependency audit, TypeScript, integration checks and mobile
tests pass. Check a successful save, rejected stale link, proof image and
per-order address review before publishing.
