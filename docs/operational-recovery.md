# Order mail and operational recovery

Payment confirmation and automatic unpaid expiry enqueue an order email event
inside the same Firestore transaction as the state change. Stripe webhooks,
browser reconciliation, invoice reconciliation and confirmed manual payments
share the same event and email delivery key. The customer does not need to
return to the site after paying. Existing paid orders are not mass-emailed.

The durable worker dispatches immediately; daily order cleanup also retries
pending events. Concurrent sends share a lease and a Resend idempotency key.
Unknown provider results older than the provider deduplication window, bounces,
and exhausted retries require review in the email history. Disabled templates
remain disabled. A pending event is suppressed if its order was cancelled,
refunded, or its payment status changed before dispatch.

## Daily backups

- Existing Firestore documents: `/api/cron/cleanup-orders`, 04:00 UTC.
- Account identities and uploaded files: `/api/cron/recovery-backup`, 06:00 UTC.
- Both endpoints require the existing `CRON_SECRET`; previews cannot run the
  new recovery copy. The new job also flags a stale database copy.
- The admin's **Copias de seguridad y avisos** section shows independent dates,
  counts and failures, and offers an authenticated manual copy and alert test.

The new recovery backup uses the existing private bucket (or the configured
`FIREBASE_BACKUP_BUCKET`). It verifies bucket access, refuses public principals,
pins source object generations and removes download tokens/public ACLs from the
archived copies. Original metadata needed for recovery is stored only in the
private manifest. Every copied generation is read and checksum-checked before
the manifest and health result are marked successful. It includes uploaded
receipts and photos; it excludes `backups/` to avoid recursive copies.

Unchanged object generations are reused. Snapshots are retained for 30 days;
old archived objects are removed only when no retained manifest references them.
Pruning runs only after a complete verified copy. A malformed inventory stops
pruning and leaves a visible warning. Bounds: 25,000 accounts, 5,000 files,
50 MiB per file, 2 GiB total and a runtime deadline. Exceeding them fails visibly
and preserves the previous successful copy.

## Account recovery model

The account snapshot preserves UIDs, verified email, profile fields, disabled
state, custom claims, identity providers and account metadata. Password hashes,
refresh tokens, OAuth credentials and MFA secrets are intentionally excluded.
After a disaster restore, password users reset their password through the normal
verified-email process. Accounts that had MFA remain disabled until their owner
has been verified and the second factor has been recovered. Provider configuration
(Google/Apple), rules, IAM and project configuration are not part of this snapshot.

`.github/workflows/verify-recovery.yml` is restricted to this repository's main
branch and an explicit reviewed request marker. It uses the existing Firebase
service account only in export/finalization steps, then imports the saved account
identities into an empty local Auth emulator with no production credential.
The receipt compares account identities and counts. Raw data and emulator logs
are private temporary files and are always removed; no dataset artifact is uploaded.
Only counts, checksums and timestamps are printed. Production is never restored.

For a real recovery, an owner first reviews the selected manifest/date and target,
then restores Firestore, identities and the archived file bytes to their original
paths. Review claims, disabled/MFA accounts and provider configuration before
allowing sign-in. Preserve original file metadata only on restored originals,
never on backup objects. This workflow provides no automatic production restore.

## Operational alerts

Critical error sends are awaited and their acceptance is recorded. Admins can
send an explicitly labelled test only to the already-configured internal recipients.
The panel distinguishes accepted sends from provider-confirmed delivery. A
send-only Resend key cannot confirm delivery; it must remain shown as accepted.
The alert channel still depends on Firestore and Resend; it is not an independent
external uptime monitor. Test it after changing recipients or email settings.
