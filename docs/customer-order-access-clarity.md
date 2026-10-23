# Private customer order access

## Lifetime and sharing

New manual-order grants remain valid while the order is active. The transaction
which delivers, cancels or fully refunds the order freezes outstanding lifecycle
grants at 30 days from closure. Reopening or closing again never extends a frozen
deadline. A new grant issued by an administrator for an already closed order is
readable for 30 days from issuance; closed-order mutation guards remain intact.

Resending creates a fresh random capability while preserving earlier valid
grants. Only SHA-256 hashes are persisted, never reusable plaintext secrets. The
primary grant and bounded previous grants share one server-only Firestore doc,
so issuance, closure, replacement and mutation authorization serialize safely.
At 50 active grants, issuance refuses rather than silently evicting a customer.
Explicit replacement revokes ALL previous grants in the same transaction.
The administrator must confirm that consequence and share the new link manually.

Legacy grants keep their original finite expiration. An expired/revoked old link
is NOT resurrected. Customers use the original message or contact the existing
support mailbox for assisted recovery; staff verifies ownership before sharing
new access. There is no unverified public email-reset endpoint.

## Browser and presentation

- Session access is isolated by order and previous sessions remain compatible.
- Invalid fragments cannot fall back to another order's access. Denial removes
  displayed private data and remembered session access.
- A copy button reconstructs the original private link after the address bar
  has been sanitized. It never places the token in query parameters or logs.
- Missing access does not assert that the order was cancelled or ask customers
  to create another order/pay again. Support links contain no customer data.
- Next-step guidance separates missing details, additional balances, receipt
  verification, failed payment, unconfirmed dates and pickup readiness. It does
  not authorize payment or invent a confirmed date; stale guidance is hidden.

## Build reliability

The same Archivo, Archivo Black and Instrument Serif families are loaded through
`next/font/local` from exact, integrity-locked Fontsource 5.3.0 packages (OFL).
This removes Google CSS/font network requests from builds and avoids the upstream
extensionless-font URL parser issue: https://github.com/vercel/next.js/issues/99114.
Local legacy Turbopack caches were preserved outside the repository before a
successful clean build; no checks or compiler errors were suppressed.

## Verification

Local checks: 1,989 unit/UI tests, 16 tooling tests, 674 Firestore emulator tests,
5 Storage emulator tests; lint, TypeScript, clean production build (113 pages),
and dependency audit (zero known vulnerabilities). Demo emulators only; no real
orders, payment transfers or customer messages are used for QA.
Publication and browser verification require separate release evidence.
