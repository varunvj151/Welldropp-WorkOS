# Remediation record · 29 December 2026

**READY FOR FURTHER TESTING**. The audit at 2551758 was the clean starting point. Source inspection confirmed the unsafe code paths in that snapshot. The previously observed duplicate pending reviews and stale sockets were documented separately from the original passing suite. No production reproduction, destructive exploit, old APK rebuild or live credential test was attempted. The local regressions exercise the changed implementation. [Architecture and diagrams](FINAL_ARCHITECTURE.md) · [Security matrix](SECURITY_TEST_REPORT.md) · [Test runs](TEST_REPORT.md) · [Remaining gates](DEPLOYMENT_READINESS.md).

## Changes and evidence

Paths below refer to backend/src and mobile/src unless otherwise indicated. Each row identifies the primary implementation files. A complete manifest follows.

| Issue and cause | Implementation | Verification and residual risk |
|---|---|---|
| D1. Attachment viewer used a supplied URL with a bearer. Storage keys did not establish ownership | modules/files, modules/tasks, middleware/upload, mobile/app/task/[id].tsx, services/api. Opaque references, owner and task checks, private bytes, size and digest, no redirect following. Screened file signatures and HTTPS metadata links | Local upload, download, isolation, spoofed metadata, traversal, unauthorized binding, oversize and redirect mocks passed. Old URLs blocked. Native redirect and share behavior needs device testing |
| D2. Authenticated users could reach unrelated experiments, comparisons, nested resources or recipients | middleware/authorize and validate. Research, VisionLab, projects, workforce, reports, announcements and tasks enforce scopes, project participants, restricted mentions, role checks and literal search. Project changes retire stale mirrored grants. Disabled teams no longer confer access or receive targeted announcements | Route sweep, cross-project reads and writes, unauthorized decisions, task scope and stale membership passed. Reconcile legacy grants and confirm intended roster visibility. No claim of exhaustive field-level verification |
| D3. Socket handshakes outlived access, logout and membership changes | realtime/socket, modules/auth, workforce, notifications and mobile services/socket. Verify current session, expire connections, reject unknown events, register immediately, scope delivery again and refresh credentials on recovery | Real local handshake, expiry, rotation, logout, deactivation, revoked rooms and reconnect tests passed. No distributed disconnect adapter. Target one process |
| D4. Shared persistent names and unbound retries could expose A's data under B | services/session, authStorage, offlineQueue, api, store contexts, worker screens and export viewers. Scope by origin and verified ID. Serialize queue changes. Check identity across awaits. Checkpoint only complete acknowledgements. Clear visible notifications and remove temporary export files after viewing | A/B/A, interrupted synchronization, simultaneous flush, transient auth failure, incomplete acknowledgement and legacy isolation passed. Pending work remains. Local cache is sandboxed plaintext. Review old unowned records privately. A permanent failure can hold later queued items |
| D5. A lookup before insertion did not serialize concurrent submitters | models/Task, modules/tasks and mobile task screen. Transaction writes the shared task before inserting history and submission. Reuse existing unique retry-key index, check payload equality and optimistic task version. Require one current pending review and block self-review | Concurrent 2/5/10, distinct keys, progress races, approval collision, revision, rejection and score checks passed. Some older callers omit submissionId and lack stale-review protection across a resubmission. Pre-existing duplicates fail closed |
| D6. Missing S3 settings selected ephemeral local storage | config/env, config/storage, models/StoredObject and modules/files. Require private Supabase S3 configuration in production. Reserve a record, private PUT, link inside task transaction, signed server-only GET, recover unlinked failed writes | Local and simulated S3 checks passed. Live provider blocked. No automatic deletion of abandoned ready uploads or ambiguous crash leftovers. Reconcile those with the owner |
| D7. Cron relied on uptime and separate writes could duplicate effects | jobs/scheduler, server and notifications.service. MongoDB leases, owner-checked release, durable next occurrence, unique notification keys, startup and reconnect scans | Overlap, expired lease, failure counters, missed work, reconnect, duplicate suppression and cleanup retry passed. Timing, external delivery and process-kill recovery unverified |
| D8. Locked multipart parser affected despite registry scan. Seven mobile package findings | Both package manifests and locks. Multer and typings updated. Targeted parser and tooling overrides retain Expo 58 | Four final npm scans returned zero findings. See [dependency-by-dependency analysis](SECURITY_TEST_REPORT.md#dependency-review). Native rendering and future upstream changes require review |
| D9. Access validity was detached from refresh state and concurrent rotation could reuse a session | utils/crypto, middleware/auth, models/User, modules/auth, workforce, DeviceToken, mobile auth and socket services. Validate claims, atomic consume, hashed refresh storage, version revocation, per-session device registrations and generic push previews | Auth integration, replay, deactivation, temporary credential restrictions and account switching passed. Offline logout cannot promise immediate server revocation. External push remains unverified |
| D10. Development defaults, raw error details and one health signal obscured failure | app, server, config, middleware, scripts. Production validation, restricted proxy and origin settings, bounded requests and pool, generic errors, filtered logs, separate liveness and readiness, DB retry and controlled shutdown. Index helper now additive. Seed restricted to explicit local development | Invalid config, isolated DB outage and log canary passed. Readiness reports storage and FCM configuration. It cannot verify provider availability. Verify actual proxy and shared-IP limits |
| D11. Local endpoints and generated debug signing could enter a release | render.yaml, Dockerfile, ignore files, environment templates, mobile/app.config.ts, endpoints.js and plugins/secureAndroid.js. Manual deploy, strict HTTPS origin pairing, matched Firebase package, disabled cleartext and backup in generated manifest, signing gate | JS export, endpoint checks, Gradle transform and drift test passed. Generated local Android files and existing APKs unchanged. No tracked Actions workflow existed. No hosted automation enabled |

## Data and operational decisions

* Task-level uniqueness follows the existing completion and scoring model. A task can have many historical submissions, with one pending decision across assignees. A new key is needed after rejection. The task write is the serialization point. This protects writers using the transaction path. Direct database writers must be prohibited. No new unique constraint was imposed on historical rows.
* Keep the actual database varunvj151_db_user. New storage and lease records use stored_objects and job_leases. Session IDs extend embedded refresh records and device registrations. No destructive migrations, database writes or index commands ran against production. Plan coordinated reauthentication and device registration. Review old task references, duplicate reviews, unowned caches and outstanding work before changing a client installation.
* Deadlines, overdue alerts, milestone alerts and cleanup run every 15 minutes while awake. Each sweep takes at most 100 approaching tasks, 100 overdue tasks, 50 milestones and 25 failed uploads. Recurrence runs hourly for up to 50 due templates and advances one occurrence per template per pass. Both trigger on startup and database recovery. Batch limits delay large backlogs. Failed jobs record attempts when the database permits and retry at the next trigger.
* Each job has a five-minute lease. Expiration permits takeover after process loss. A run exceeding that window can overlap a successor. Conditional occurrence updates, unique inbox keys and repeatable cleanup limit duplicate effects. No guaranteed execution time, external exactly-once push, or delivery retry outbox. The inbox remains authoritative.
* Changes deliberately preserve privately held data. Old unverified URLs and unowned queues are quarantined by refusing automatic use. Preserve and reconcile them before migration or uninstall. New clients and server should be validated together. Review self-submission workflows where only one administrator exists.

## Git record

Branch production-readiness. Base 2551758. Architecture 77f16c6. Backend and packaging 90714ae. Mobile d102876. Inactive-team follow-up and review tests 6f4f344. The evidence commit follows these changes. Its hash is available from git log -1 -- docs/REMEDIATION_REPORT.md. No push, main branch change, cloud provisioning, billing action or APK release.

### Changed paths since 2551758

- `.dockerignore`
- `.gitignore`
- `Dockerfile`
- `README.md`
- `backend/.env.example`
- `backend/package-lock.json`
- `backend/package.json`
- `backend/src/app.ts`
- `backend/src/config/database.ts`
- `backend/src/config/env.ts`
- `backend/src/config/logger.ts`
- `backend/src/config/storage.ts`
- `backend/src/jobs/scheduler.ts`
- `backend/src/middleware/auth.ts`
- `backend/src/middleware/authorize.ts`
- `backend/src/middleware/errorHandler.ts`
- `backend/src/middleware/rateLimit.ts`
- `backend/src/middleware/upload.ts`
- `backend/src/middleware/validate.ts`
- `backend/src/models/DeviceToken.ts`
- `backend/src/models/StoredObject.ts`
- `backend/src/models/Task.ts`
- `backend/src/models/TaskComment.ts`
- `backend/src/models/User.ts`
- `backend/src/models/index.ts`
- `backend/src/modules/announcements/announcements.routes.ts`
- `backend/src/modules/auth/auth.routes.ts`
- `backend/src/modules/files/files.routes.ts`
- `backend/src/modules/notifications/notifications.routes.ts`
- `backend/src/modules/notifications/notifications.service.ts`
- `backend/src/modules/projects/projects.routes.ts`
- `backend/src/modules/reports/reports.routes.ts`
- `backend/src/modules/research/research.routes.ts`
- `backend/src/modules/tasks/tasks.routes.ts`
- `backend/src/modules/visionlab/visionlab.routes.ts`
- `backend/src/modules/workforce/workforce.routes.ts`
- `backend/src/realtime/socket.ts`
- `backend/src/scripts/ensureIndexes.ts`
- `backend/src/scripts/seed.ts`
- `backend/src/server.ts`
- `backend/src/utils/crypto.ts`
- `backend/tests/fixture.ts`
- `backend/tests/load.ts`
- `backend/tests/readiness.test.ts`
- `backend/tests/storage.test.ts`
- `backend/tests/unit.test.ts`
- `backend/tests/workos.test.ts`
- `backend/vitest.config.ts`
- `docs/API.md`
- `docs/DEPLOYMENT.md`
- `docs/DEPLOYMENT_READINESS.md`
- `docs/FINAL_ARCHITECTURE.md`
- `docs/FIREBASE_SETUP.md`
- `docs/FREE_INFRASTRUCTURE.md`
- `docs/PRODUCTION_AUDIT.md`
- `docs/REMEDIATION_REPORT.md`
- `docs/SECURITY_TEST_REPORT.md`
- `docs/TEST_REPORT.md`
- `mobile/.env.example`
- `mobile/app.config.ts`
- `mobile/app/(admin)/analytics.tsx`
- `mobile/app/(worker)/home.tsx`
- `mobile/app/(worker)/tasks.tsx`
- `mobile/app/_layout.tsx`
- `mobile/app/task/[id].tsx`
- `mobile/endpoints.js`
- `mobile/package-lock.json`
- `mobile/package.json`
- `mobile/plugins/secureAndroid.js`
- `mobile/src/__tests__/isolation.test.ts`
- `mobile/src/services/api.ts`
- `mobile/src/services/authStorage.ts`
- `mobile/src/services/notifications.ts`
- `mobile/src/services/offlineQueue.ts`
- `mobile/src/services/session.ts`
- `mobile/src/services/socket.ts`
- `mobile/src/store/AuthContext.tsx`
- `mobile/src/store/NetworkContext.tsx`
- `mobile/src/store/ToastContext.tsx`
- `render.yaml`
