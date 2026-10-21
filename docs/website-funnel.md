# Store conversion funnel

## Live checkout activity (administrators only)

Hoy and Ventas show a bounded estimate of checkout activity updated every
30 seconds while the admin tab is visible. It is not an order count. Only
visitors who explicitly accepted analytics are eligible; blocked analytics,
DNT/GPC, staff, and refused consent are excluded. A short anonymous heartbeat
is emitted while the visitor interacts with the checkout/order form and is
considered active for two minutes. No contact details, cart items, payment
credentials, paths or IP addresses are stored by this signal. Expired and
withdrawn consent cannot renew activity. A capped query is labeled as a minimum.
Existing order and payment idempotency are unchanged. A quiet customer who
does not interact for two minutes can appear inactive.



The admin **Ventas** section reports measured sessions reaching visit, cart,
checkout (checkout/order page with products), order created, and confirmed payment.
These are sessions, not unique people or order counts. There is no historical
visitor backfill. Income totals below the funnel remain based on payment dates.

Only production collects events. Auth must resolve before tracking; authenticated
admin/editor/driver visits, admin pages, known bots, DNT, GPC and absent/rejected consent
are excluded. Staff logout remains excluded for the lifetime of that tab. Anonymous
staff on another tab/device cannot be distinguished from customers. Blockers,
storage restrictions, unavailable analytics and untracked purchases cause undercounting.

A random UUID in sessionStorage expires after 30 idle minutes or 24 hours. Only
fixed source/device categories go to the API, never full URLs, query strings,
referrers or personal contact fields. Recognized `utm_source` values: instagram/ig,
google, facebook/fb, tiktok, email/newsletter, qr, partner/socio. Direct/unknown
references do not identify people. Device is an approximate touch/desktop category.

The order POST passes `X-NAC-Visit`, separate from the idempotent order body.
Only customer profiles may attach it. Analytics failure does not fail the order.
Order and payment stages are server-owned; the public API rejects them. A confirmed
payment requires the persisted paid state, a positive total, no cancellation or
invoice review, and a customer profile. The shared payment notification entry
point records it even when push is disabled. Browser redirects never prove payment.

Transactions deduplicate each stage per session and atomically increment the daily,
source and device totals. A later stage implies earlier stages. Payments arriving
within 90 days are attributed to the initial NY visit date, including delivery and
Zelle payments confirmed later. Repeated orders within one session count once.
Refunds do not reverse a reached conversion; this is not a net revenue report.

Server-only Firestore collections `websiteFunnelSessions` and `websiteFunnelDays`
have no client rules granting access. Reporting requires verifyAdmin. Raw sessions
are pruned after 120 days by the existing secured daily cleanup cron (up to 4,000
per run); daily aggregates remain. Expired/missing sessions are never recreated by
late order/payment events. Optional measurement starts only after an explicit
analytics choice in the bilingual cookie banner. The versioned localStorage
choice lasts 180 days; legacy opt-out=0 does not count as consent. The footer and
Privacy page reopen the same controls. Essential auth/cart/payments and SMS consent
are independent. Vercel Analytics uses the same gate and a per-event beforeSend
check (SDK unmount does not remove its script); private paths are excluded and
page URLs lose query/fragment fields.

Every funnel session links to a browser consent UUID. Server-only
`websiteAnalyticsConsents` receipts/tombstones are checked in the same transaction
as stage increments. Withdrawal blocks later browsing/order/payment attribution,
including concurrent in-flight visits and other sessions under the same choice.
An offline withdrawal queue retries on reconnection/reload. Privacy operations
remain allowed with DNT/GPC; a separate rate limit bounds them. Old sessions without
explicit consent cannot advance. Re-consenting generates a fresh consent UUID.
Receipts/tombstones are pruned after up to 300 days from choice/withdrawal. Existing
aggregates and necessary order records are unchanged. No new service or secrets.

Verification: Vitest client/privacy regressions; Firestore emulator concurrent
deduplication, source/device reconciliation, NYC/DST attribution, expiry, real
payment checks, forged public events, staff/privacy exclusions and admin-only reads.
Use previews/emulators for testing; do not create production orders for analytics QA.

## Analytics workspace

Today / 7 / 30 / 90 days use New York calendar dates, including the current
incomplete day. The adjacent equally sized previous window is fetched in the same
bounded query (at most 180 days). Comparisons activate only when measurement started
at or before that previous window. Dates before the first measurement are missing,
not zero traffic. Later empty dates represent zero measured sessions, not proof
that no one visited. Delayed conversions can update past visit cohorts.

The admin panel adds daily session/checkout/payment series, a daily data table,
KPI changes, percentage-point conversion changes, funnel progression, channel
shares, device results and aggregate CSV export. Rule-based suggestions flag
small samples (<30 measured sessions) and the largest absolute stage gap; they
are prompts to investigate, not causal diagnoses or statistically significant
findings. Banner acceptance/rejection rates are not collected. CSV labels escape
spreadsheet formula prefixes. Revenue and refunds stay in the sales report below.

Admins create up to 100 campaign links, with a transaction-protected registry in
`systemHealth/websiteCampaigns` and a 10/hour/admin rate limit. Only fixed source
categories and canonical home/store destinations are supported. Human labels live
in private `websiteCampaigns` documents; the URL contains only fixed `utm_source`
and a random UUID `utm_campaign`. No additional client Firestore permissions.

Campaign IDs are read only after consent and remain attached to the first session
attribution. The server accepts only registered IDs and takes their source from
its own metadata. Unknown/free-text IDs do not create campaigns. The same atomic
stage increments update a bounded per-campaign map inside daily aggregates;
withdrawal blocks later campaign attribution too. Campaigns count measured
sessions with reached stages, not raw link clicks, unique customers, ad spend,
revenue or return on investment. There is no historical campaign backfill.

Additional verification covers DST windows, incomplete history, zero baselines,
campaign registration/source spoofing, concurrent deduplication, consent withdrawal,
admin permissions, concurrent link limits, CSV escaping and unavailable-report UI.
