# Partner memberships

In **Tienda → Promos → Socios y equipos**, create a partner/team group, paste one or up to 100 authorized email addresses, and save them. Saving never sends mail. Existing memberships retain their state and expiry when reimported.

Select recipients and review the group, language and addresses before sending. Individual and bulk invitations use the same endpoint. Bulk sending runs sequentially in the open panel and can be stopped between recipients; already processed recipients remain recorded. The admin limit is 150 send attempts per hour. Provider acceptance is shown separately from confirmed delivery. Retry uses the same persisted email and provider idempotency key, so an ambiguous response does not create another invitation. Sent links can be renewed after their seven-day expiry.

The recipient must create an account or sign in using the invited email and independently verify it. Activation checks the current Firebase Auth account, email, token hash, invitation expiry and membership state on the server. Guest accounts cannot activate or redeem a member benefit. A forwarded link cannot be activated by a different verified email. No staff role is granted and no newsletter/SMS consent is implied.

Choose **Quién puede usarlo → Socios: partner / equipo** on a coupon to require active membership. A partner label alone is still only an internal label. Both preview validation and order creation check membership; the order stores member/group/partner/team attribution for future reporting. Coupons are not auto-created or activated. Frequency and discount terms still need to be agreed with each partner.

Suspend members who leave the partner, or set an expiry. Restoration returns a member to pending and invalidates previous invitations; send a new one. This is an administrator-maintained roster, not a live connection to SOCIO's membership system. The partner must supply authorized members and updates.

All new collections are server-only under the existing Firestore default-deny rules. Tokens are hashed in membership records; the protected email outbox retains the email payload for safe retry. Admin listing omits tokens and payloads. Tests use the Firestore emulator and a stubbed email provider; never test sends using actual customer addresses.
