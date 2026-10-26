# Recent shopping activity — 26 October 2026

The admin's `Hoy`, `Pedidos` and `Consultas web` views now show recent anonymous
shopping interactions. Steps are store browsing, product selection, details/delivery,
and payment screen. Admin polling runs every 15 seconds while visible; entries expire
from the display after five minutes. An idle tab is not kept alive by a heartbeat timer.
This is recent interaction, not guaranteed online presence or unique-person counts.

The existing optional analytics consent, DNT/GPC, staff exclusions and production-only
collection remain in force. No contact fields, addresses, keystroke values, URLs or
payment details are collected. Changing checkout steps only publishes a fixed enum.
The read API requires the existing admin role, returns no identity, caps its query at
100 sessions with an explicit partial-list indicator, and filters revoked/expired consent.
No Firebase rules, indexes, order data, payment behavior, prices or commercial rules change.
Existing funnel counts remain monotonic and deduplicated; repeated activity updates only
lastSeenAt/current step. Server payment events never refresh browser activity.

The form inbox explicitly says that store purchases are under Pedidos. Navigation from
activity and the inbox clears existing order filters using the existing order-list seed.
Submitted orders and customer identities remain in the operational order feed regardless
of optional analytics consent. No historic activity is reconstructed.

Local verification:
- Typecheck, lint and production build passed before final presentation refinements.
- Full suite: 2080 unit/component tests and 16 tooling tests passed; emulator tests
  skipped in that command are not counted as passing integration.
- Firestore funnel suite: 15 passed in the demo emulator, including activity expiry,
  backward navigation without double counting, revoked consent, admin authorization,
  invalid step rejection and webhook/activity separation.
- Additional tracker tests cover real input vs. idle tabs, hidden tabs, checkout steps,
  cleared carts at payment, staff, consent denial and confirmation-page exclusion.
- UI tests cover refresh, failure/retry, expiry and navigation callbacks.

Preview and final commit checks must be recorded in the PR. Browser verification of the
admin view requires a signed-in admin session; no production credentials are copied to
local development and no real orders/payments/messages are generated for this change.
