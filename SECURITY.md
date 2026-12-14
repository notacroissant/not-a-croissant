# Security policy — Not a Croissant

This repository powers a real storefront. Customer information, order details,
payment receipts, API keys, production URLs and private pickup addresses must
never be included in bug reports, pull requests, examples or CI artifacts.

## Reporting a vulnerability

Please **do not** open a public issue with an exploit or any customer data.
Contact **hola@notacroissant.com** privately with a short description and
reproduction steps that do not require accessing live customer records.
Do not attempt destructive testing against the production store.

## Security controls

- Production credentials belong in Vercel/GitHub secrets, never in Git.
- Only the server writes orders and handles payment confirmation.
- Raw Firebase product/config documents are restricted to authorized staff;
  public endpoints return explicit filtered projections.
- Security-rule changes require emulator checks before release.
- Never disable the order-link verification requirement to fix a checkout bug.

Security testing of the production site must be prearranged with its owners.
