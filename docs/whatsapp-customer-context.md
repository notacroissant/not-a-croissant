# Customer context in the WhatsApp inbox

Opening a conversation loads its customer context automatically through the admin-only `/api/admin/whatsapp/customer` endpoint. The customer name and **Ficha** button open a separate mobile panel, leaving the message composer and draft intact.

The panel contains the existing customer identity, language, CRM note/tags, active orders, history, payment status and amount due. Staff can open any returned order, including orders absent from the admin feed, or explicitly link an order to the conversation. No customer message is sent by these actions.

## Matching and selection

- A persisted linked order takes precedence over phone matching and previous profile selection. Load its existing customer/account key and history, falling back to its stored contact details when the account is absent. The panel identifies the source as **Cliente del pedido**, shows a different stored phone separately, and displays **Sin email registrado** when no email exists. This does not edit contact details or order ownership.
- Legacy linked orders with no reliable account/email/phone identity show their own contact snapshot only; names alone never merge customer histories. A missing linked order falls back to normal phone discovery. Arbitrary client-supplied order IDs cannot act as trusted links.
- Match complete normalized numbers, including country code. Never match suffixes or display names.
- Use indexed equality queries for canonical order phones, common historical formats, account phones and CRM phone overrides. Current order-feed matches can supply up to 30 IDs; the server reads and validates their stored phone before accepting them.
- Once a customer key is found, fetch their order history by the existing account/contact key. Manual customers are never grouped under the shared `manual` user ID.
- A unique complete match is a suggestion. Shared numbers require staff selection; only the selected profile's history and totals appear. Explicit selection is stored with staff ID/time and an audit event. It does not change order ownership or link an order.
- A phone match is not proof of identity or authorization to share order details. No internal profile data is automatically inserted in an outgoing reply.

## Bounds and freshness

The initial indexed lookups are bounded. At most 20 candidate profiles are returned. History equality queries are capped at 1001 records each; a visibly marked partial result never claims lifetime totals. A truncated candidate search cannot silently select a single profile.

The client loads context when opening a conversation, when the linked order or matching order IDs change, once per minute while visible, on returning to the tab, or on explicit refresh. Linking/relinking/unlinking clears stale explicit profile selections. The client scopes cached results and in-flight requests to the conversation, phone and linked order; a previous link's response cannot restore the wrong profile. Message polling is separate. Failed context requests leave messaging available. Drafts are retained.

New reserved and manually created orders store the server-derived `customerPhoneE164`; customer contact edits maintain `phoneE164` on the CRM meta. Historical records are unchanged. Unusual old phone formatting outside the loaded feed may require finding and linking the order. No database-wide scan or migration runs on message receipt.

## Checks

UI tests cover automatic context, history outside the loaded feed, shared-number selection, link/unlink refresh, linked-source contact labels, draft preservation and lookup failure. Firestore emulator tests exercise the real equality queries, linked orders with different/missing phones, absent guest accounts, incomplete legacy orders, old history, manual-customer isolation, stale index/client hints, admin authorization and data projections. The existing WhatsApp delivery/idempotency and mobile viewport tests remain in place.
