# WorkOS rollback and recovery

No Worker or mobile release was deployed in this migration. There is no deployed Cloudflare version to roll back. The local starting revision is d933605 on production-readiness. Preserve the feature branch. Use a separate checkout for comparison. Leave main untouched because the old Render Blueprint follows it automatically.

## Before an approved pilot

1. Record the exact Git revision, Worker version, bindings, schedules, routing, signing certificate and installed Android version. Store credentials and signing backups separately under organization control. Inventory all clients using the Atlas access list.
2. Assign a recovery owner. Pause writes and jobs for a consistent export. Export only varunvj151_db_user using matching MongoDB Database Tools with protected credentials. Do not expose connection strings in command arguments. Capture collection counts, index definitions and object identifiers. Copy private objects separately with size and SHA-256. Encrypt both exports, verify them and keep two restricted copies on existing storage.
3. Rehearse restore into an empty isolated replica set and private test bucket. Verify counts, indexes, sequence counters, pending reviews, immutable ledger totals, access denial and attachment digests. Record recovery time. No backup or restore was run here.

## Stop and recover

If authorization, recovery, ledger integrity or cost controls fail, stop new traffic and scheduled dispatch for WorkOS only. Preserve queued submissions, private objects, MongoDB and Durable Object state. Record the last successful leases and pending writes. Do not resume the old Render service or apply its Blueprint.

For an existing deployment, check [Worker rollback compatibility](https://developers.cloudflare.com/workers/versions-and-deployments/rollbacks/) with the current SQLite migrations and bindings. After approval restore the last verified compatible Worker version, original schedules and routing. Worker rollback does not undo database or object writes. For a first deployment with no compatible version, keep ingress closed. Reconcile in an isolated restore before a separately reviewed cutover. Never drop live collections or delete attachments to match older code.

Keep the scoped runtime identity during rollback. Never recover service by substituting atlasAdmin or widening network access. Verify access to encrypted offline keystore backups and separately protected passwords against the recorded certificate fingerprint before rollout.

For Android, preserve pending work and the signing identity. Rebuild the last compatible source with a higher version code and the same certificate. Distribute privately after server validation. Do not uninstall devices carrying unsynced work. Verify login, revocation, reconnect, task counts, single awards, downloads and pushes on both roles before reopening.

## First release identity

The private PKCS12, public certificate and Windows user-bound DPAPI password are in %LOCALAPPDATA%\WellDropp-WorkOS-signing outside Git. Alias workos-release. Certificate SHA-256 is 1FE1B22D64437C26BBBD6A5EE570A006832BA34C27EE1553DBFA140EDBA1B63C. This is the signing certificate fingerprint only.

Before changing Windows profiles or distributing any release, connect protected offline media. From the repository root run the following in Windows PowerShell, replacing E with the correct offline drive letter.

    powershell.exe -NoProfile -ExecutionPolicy RemoteSigned -File .\deploy\android\Backup-Key.ps1 -Destination E:\workos-release-backup.p12

Use a unique long password at the interactive keytool prompt. Store it separately in an organization password manager. Re-enter the backup password when asked. VerifyIdentity.java checks the workos-release private key by signing a random challenge, comparing the pinned certificate and repeating after an in-memory PKCS12 round trip. Require the expected SHA-256 output. On the original Windows account, use -VerifyOnly instead of -Destination to check the source without writing a file. On a separate offline JDK 21 machine with no WORKOS_BACKUP_SOURCE variable, run java deploy/android/VerifyIdentity.java E:\workos-release-backup.p12 to check the actual backup. Verify restoration on an isolated machine, preserve a second encrypted copy and never commit or share the key. Backup is pending. The DPAPI file alone cannot restore a lost Windows profile. Existing debug installations require a controlled transition after pending data sync. They cannot accept this new signer as an in-place update.
