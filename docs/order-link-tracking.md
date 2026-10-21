# One sharing control; a complete customer order view

## Duplicate controls

OrderWorkspaceBody rendered two sibling components with the same `key={o.id}`:
ManualOrderCustomerLink and ManualOrderAddressReview. React reconciliation could
leave a second sharing block after live snapshots and conditional content changes.
The regression reproduced a count of 2 instead of 1 on the previously shipped
source. Distinct role-prefixed keys fix the root cause, rather than hiding DOM
nodes with CSS. Eight live updates, pending-address changes and task-tab changes
now retain exactly one copy button and one send button.

Preparation run 39674231513 / job 119479750626 confirmed the original regression
fails, then passes after the key fix. TypeScript and 35 focused tests passed.
The temporary preparation workflow/script is removed from the release tree.

## Customer experience

The same existing private /complete-order link now opens **Your order / Tu
pedido**. The dashboard shows the real stored order stage, item quantities and
units, totals/fees/discounts, payment status, delivery/pickup date and time slot,
contact details and customer notes. Payment verification is separate from
preparation progress; a receipt never says that a bank payment is verified.
Address proposals are visibly pending and never replace the accepted address.
Editing details and uploading a receipt are secondary actions, only when allowed.

While visible, the page fetches current server data every 60 seconds, refreshes
when focused, and offers an explicit Refresh button. It pauses hidden-tab polls,
preserves dirty form fields, indicates stale data after network errors, and
clears private content if a read reports invalid/revoked/expired access. This is
status refresh, not GPS tracking or a physical-iPhone end-to-end claim.

## Boundaries

Closed/cancelled/refunded orders remain readable through a valid private link.
Writes remain forbidden for closed orders; contact changes are also blocked
once in transit/delivered, including a transactional recheck. The API projects
only customer-facing fields: never internal notes/costs, account IDs, raw Stripe
credentials, receipt-image URLs or driver coordinates. Read/write rate budgets
are separated so periodic viewing does not exhaust editing allowance.

Existing manual, guest and registered-account sharing destinations are retained.
No new order or automatic charge/message is created by viewing or sharing.
Final CI, integration, preview/mobile browser checks and production alias
verification are still required before reporting publication.
