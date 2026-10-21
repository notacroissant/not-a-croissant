# Copy or send the existing order link

The existing order workspace now has **Copiar enlace** and **Enviar enlace**.
The share control is at the existing ManualOrderCustomerLink integration point,
but supports manual, guest and registered-customer orders.

- Manual: scoped 14-day completion link for the same order.
- Guest: the existing guest access flow, with its account/session protections.
- Registered customer: login with a validated next destination pointing at that
  order. A shared URL never grants access to someone else's registered account.

Copying again reuses the URL, including reopening the order in the same tab
while the memory cache is fresh. The cache is scoped to the signed-in admin and
order ownership/contact identity, is not stored in localStorage, and is cleared
on account changes. If the existing manual secret cannot be recovered, the
server returns LINK_EXISTS instead of silently invalidating an earlier link.
Replacement requires an explicit confirmation. Issuance is transactional so
concurrent initial requests cannot silently supersede each other.

Enviar enlace reveals WhatsApp and email composers with the order number and
link. It does not send a message or enable automated SMS/WhatsApp. The user
chooses the recipient and sends the prepared message. Native sharing is offered
when supported and is invoked from a direct click. Clipboard failure exposes a
selected read-only link; cancelling native share is not reported as delivery.
No prices, products, payment states or existing order identifiers are changed.

Verification: run the UI/API unit suites plus manualOrderLinkShare.emulator.test.ts.
Existing manual receipt and completion release gates in PR #165 still apply.
Do not claim production availability until the branch is merged and deployed.
