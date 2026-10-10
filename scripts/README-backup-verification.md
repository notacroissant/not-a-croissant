# Backup verification and isolated restore

This workflow creates one new private Firestore backup, downloads the exact
stored object generation, and restores those downloaded bytes into an empty,
local Firestore emulator. It records a receipt only after the restored document
count and SHA-256 match. It neither prunes existing backups nor sends email.

## Reviewed production scope

- Workflow: `.github/workflows/verify-backup.yml`.
- Request marker: `.github/backup-verification-request.json`.
- Project: `not-acroissant`.
- Bucket: `not-acroissant.firebasestorage.app`.
- Existing repository secrets: `FIREBASE_SERVICE_ACCOUNT` and
  `FIREBASE_PROJECT_ID`. Their values are never printed, copied to artifacts, or
  written to a credential file.

The project and bucket were verified from the site's current public Firebase
configuration on 2026-10-10. The script compares both the request marker and the
service account's `project_id` against the fixed production project, and compares
`FIREBASE_PROJECT_ID` independently. Any mismatch aborts before SDK access.
Emulator environment variables are forbidden during export and finalization.

The credential must already permit Firestore reads, writes to the existing
`systemHealth` records, and Storage object creation/read. Publishing rules alone
does not prove these data permissions. The workflow does not grant roles or
enable billing; missing access fails with a static stage/error code.

## Trigger and idempotence

Only a change to the request marker pushed to `main` automatically runs the
exercise. Normal application pushes and workflow edits do not. The workflow is
also available through **Run workflow** on `main` after it is published.

A completed `requestId` returns its original receipt. Dispatching or re-running
that same request does not silently create a newer backup. To request another
exercise, review and merge a new unique `requestId` in the marker. A failed
request can be retried: it reuses its previously created immutable Storage
object, if present. It does not overwrite or delete that object. A changed or
corrupt object must be investigated, then a new request can be reviewed.

The shared `systemHealth/backup` lease prevents overlapping daily/admin backups.
Its 30-minute duration exceeds this job's 20-minute timeout. Every final update
checks the same run ID and an unexpired lease. A delayed runner cannot overwrite
a newer run. Failure or cancellation preserves the previous `lastSuccessAt` and
previous restore receipt. If the runner is killed before cleanup can update
health, the lease expires on its own; it cannot remain locked indefinitely.

## Isolation and data handling

1. Install the existing app lockfile, exact Firebase CLI **13.35.1**, and download
   the Firestore emulator before any step receives Firebase credentials.
2. Export through an explicitly initialized Admin SDK **outside**
   `emulators:exec`. Otherwise the emulator environment would redirect the read
   and could produce an empty, misleading backup. Empty exports are rejected.
3. Create a private `backups/backup-<date>-verification-<requestId>.json` object
   with `ifGenerationMatch: 0`. Download its inspected generation and verify its
   canonical document SHA-256, whole-file SHA-256, count, size, and timestamp.
4. Run a separate process with a reduced environment and no service credential,
   ADC file, token, proxy, or Firebase project credential. The only allowed
   target is `demo-nac-backup-check` at `127.0.0.1:8187`. The restore helper refuses
   a nonempty database. Only Firestore is emulated, so this exercise does not
   execute Functions or email/Stripe integrations.
5. Compare the restored content/count to the exported copy, then use the scoped
   credential in one final step to commit the safe receipt and backup health.
   Missing or mismatched restore results cannot mark the request successful.
6. Delete raw data, context, and emulator logs in an `always()` cleanup step.
   There are no dataset or log artifacts. Exception messages, causes and stacks
   from Google services are never printed; only allowlisted stage/error codes.

The temporary directory is private (0700), its files are 0600, and emulator
stdout/stderr remain there until deletion. The GitHub job summary contains only
request ID, UTC timestamps, document count, checksums and restore PASS. A safe
receipt is also stored under
`systemHealth/backupVerification/requests/<requestId>`; no dataset is placed in
Firestore health records or GitHub output.

`backupCreatedAt` determines the age of the latest backup; re-reading an old
object does not make its data fresh. Retrying an older exercise also preserves
the reference/count/checksum of any newer daily copy. `lastSuccessAt` /
`lastVerifiedAt` describe that selected latest backup. Separately,
`lastRestoreVerifiedAt` and `restoredBackup.{createdAt,sha256,documentCount}`
identify the exact copy that passed the restore rehearsal. A later daily backup
does not acquire the earlier copy's restore result.

## What the receipt proves and its limits

A successful receipt proves that this project's existing credential created and
read a private object in the configured bucket, that its bytes passed integrity
checks, and that the serialized Firestore document data could be restored into
an empty local emulator with identical content and document count.

This is the application's version 2 document backup. It includes existing root
and nested Firestore documents, including children of missing parents. It
excludes `rateLimits`, `adminPushTokens`, `systemHealth`, and `socioEvidence`.
Firebase Auth accounts, uploaded images/files, rules, indexes, IAM settings and
other services are outside this format. It is not a managed Firestore export or
a point-in-time snapshot: live documents are read sequentially, so related data
can change during export. Matching a restore verifies the collected content,
not cross-document consistency at one instant.

The format is bounded to 25,000 documents and 50 MiB. Restore commits use at most
eight documents, leaving space below Firestore's 10 MiB API request limit even
for documents near its 1 MiB document limit. Exceeding a limit fails visibly.
Passing this exercise does not authorize a production restore. There is no
production restore mode, alternate project input, or bypass option.

## Local checks (synthetic data only)

Unit checks cover project/bucket identity, forbidden credentials/emulator hosts,
corrupt saved bytes, mismatched receipts, and safe output. Firestore integration
checks use a demo project and fake in-memory Storage objects; they test the real
lease transactions, idempotence, nonempty-target rejection and exact restore.

Run integration checks inside a single `firebase emulators:exec` invocation.
This keeps the emulator and test process in the same network namespace. Do not
provide production credentials to local tests. The regular CI also discovers
the new `.emulator.test.ts` suite using its existing demo-only integration job.
