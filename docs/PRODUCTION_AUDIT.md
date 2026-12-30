# WellDropp WorkOS production audit

29 December 2026 • Stage A • **Hold employee rollout** • [Free infrastructure assessment](FREE_INFRASTRUCTURE.md)

Baseline [d2db489](https://github.com/varunvj151/Welldropp-WorkOS/tree/d2db489693778d7d9964edeb027256f6ea6ec33d) matched remote main. Work is local on `production-readiness`. Treat this report as internal until the permissions and credential-handling issues are resolved. No remote changes were made.

## Decision

The basic task workflow, scoring and database connection work in the tests below. An employee build would currently depend on a private network, trust unsafe attachment URLs and leave some sessions connected after revocation. Two simultaneous submissions can create two pending reviews. No production APK, cloud evidence store or end-to-end push delivery has been verified.

**First fixes in order** — secure attachments, close project and realtime authorization gaps, isolate offline data, make task and session transitions atomic, then validate production settings and schedule recovery. Retest with synthetic data before any employee data enters a new service.

## Scope and evidence

I enumerated 144 tracked files, parsed 118 TypeScript, TSX and JavaScript files (about 20,274 lines), mapped API calls and route guards, and reviewed the deployment-sensitive paths in detail. The scope included the three package manifests and locks, TypeScript, Jest and Vitest settings, four PNG assets, Docker and Render files, ignore rules, README, development status and all four original documents under docs. Generated Android files, local settings and APKs are separate from the Git checkout. This is a static review with selected runtime checks. UI coverage does not include a visual walkthrough of every screen.

GitHub reported a public repository owned by a personal account. No tracked Actions workflows. A limited scan of both reachable commits for sensitive filenames, private-key headers, credentialed Atlas URIs and Google API key patterns found a Firebase setup example. No actual service account, env file, APK or signing key was identified in tracked files. This does not prove absence of secrets from every ref, log, fork or historical release. Keep local values private, review GitHub secret alerts and rotate any previously exposed material. Prefer private source for an internal application, subject to owner approval. Changing visibility cannot recall prior copies.

### Independent database checks

- The ignored backend environment selects **varunvj151_db_user**. The Atlas SRV URI has no database in its path. Keep an explicit database name on every connection, including scripts. The checked-in fallback in `backend/src/config/env.ts`, `backend/.env.example` and `docs/DEPLOYMENT.md` says `welldropp_workos`. Correct those before deployment. Never rename, drop or automatically migrate either database.
- A restricted network lookup timed out. The authorized retry with the existing credentials used the MongoDB driver directly with TLS, a pool capped at two and explicit database selection. Ping returned 1. The server reported replica-set membership and session support. A snapshot transaction performed an ID-only lookup for a fresh random ID and aborted cleanly. No production writes, seed, index operations or destructive tests ran.
- Compared the 25 model exports plus the Counter in `utils/idGenerator.ts` with live collection and index metadata. All 26 collections were present. **113/113 declared index definitions matched**, including 21 unique declarations. Compared key order, uniqueness and partial filters, using field names for text indexes. This does not verify collation, text weights, query plans, backups, the Atlas billing tier or connectivity from a future host. No employee records were exported.
- `config/database.ts` sets a pool of 2–20 per server, 10 s selection and 45 s socket timeout. Keep the pool bounded and measure wait time before increasing it. Production disables automatic indexes. `scripts/ensureIndexes.ts` uses [Mongoose index synchronization](https://mongoosejs.com/docs/production/indexes.html), which can remove unrecognized indexes. Use a read-only diff and reviewed additive creation for missing definitions. Verify a transaction in staging before enabling scoring. A failed hello currently permits a nontransactional fallback.

### Executed baseline

Node 24.14.1, Windows, existing installed dependencies. Builds and test caches are ignored. The mobile native project was not regenerated.

| Check | Observed result |
|---|---|
| `npm.cmd run typecheck` and `npm.cmd run backend:build` | Both TypeScript projects passed. Backend compilation passed. |
| `npm.cmd run backend:test` | 4 unit and 14 integration tests passed. Initial attempt with downloads disabled skipped integration because the cache was undiscovered. Reran with `MONGOMS_SYSTEM_BINARY` pointing to the cached MongoDB 8.3.16 executable. |
| `npm.cmd --prefix mobile test -- --runInBand` | 4/4 Jest tests passed, all formatting helpers. |
| `npm audit --omit=dev` in each project | Backend reported 0. Mobile reported 7 (2 high, 5 moderate), including high findings in css-select and domutils. Resolve compatible transitive versions and rerun on a clean install. |
| Independent advisory review | The backend lock pins Multer 1.4.5-lts.2. The registry result conflicts with [the affected range below 2.3.0](https://github.com/advisories/GHSA-wc9g-mqfw-jrwm) and [another upstream advisory](https://github.com/expressjs/multer/security/advisories/GHSA-5528-5vmv-3xc2). Upgrade to a currently patched compatible release and regression-test multipart handling. |

The ordinary suite used a fresh single-member MongoMemoryReplSet and `welldropp_workos_test`. No external test URI was set. Set test variables **before** Vitest imports env, including NODE_ENV=test, BCRYPT_ROUNDS=4 and ENABLE_SCHEDULER=false. The current external-URI branch calls dropDatabase on a fixed test namespace. Remove that path or require an explicitly isolated, unique disposable namespace and credentials. Do not point the suite at the application cluster. Vite flagged ESM config loading and Mongoose warned that the new option is deprecated.

### Additional local checks

A separate one-off smoke run used compiled backend code, loopback HTTP and WebSocket, a temporary upload directory, disposable `workos_audit_test`, initialized indexes, random test secrets and 25 synthetic identities. No Firebase initialization. Results describe one run with test rate limits disabled. They are not capacity guarantees or committed regression tests.

| Scenario | Observation and implication |
|---|---|
| Concurrent task lists | 25/25 returned 200 in 235 ms total on this machine, with an empty initial list. Measure real payloads on a constrained host. |
| Assignment and reconnect | Received the expected task ID. Closing the client transport triggered a successful reconnect with a valid token. No expired-token or physical network handoff test. |
| Concurrent progress writes | All three returned 200. Final progress was 60. No stale-write conflict was reported. |
| Same submission key twice concurrently | 201 and 409, one persisted row. Sequential retry in the ordinary suite returns 200 with deduplication. Make the concurrent replay consistent. |
| Different keys on one task concurrently | Both returned 201 and two pending submissions remained. Decide whether parallel submissions are allowed per assignee. A single worker should not accidentally create two pending reviews. |
| Two simultaneous approvals | 200 and 409. One ledger row, 55 points for a 50-point EXCELLENT task. Preserve this result. |
| In-memory service with local file storage | Synthetic text upload returned 201 and authorized download 200. Cloud durability, cross-account access denial and expiry still need tests. |
| Employee deactivation | Admin request 200, subsequent REST read 403. Existing Socket.IO client still connected after 150 ms. No server revocation path found. |
| Database disconnect | Health returned 503. Explicit reconnect restored 200 and the ledger row remained. Automatic network recovery, process restart, backup restore and cloud cold starts remain untested. |

## Release blockers and corrections

All backend paths below are relative to `backend/src`. Findings are from the baseline. The proposed controls are acceptance criteria.

### 1. Evidence access and persistence

- **Critical.** `modules/tasks/tasks.routes.ts` accepts client attachment URLs. `mobile/app/task/[id].tsx` around lines 328–363 attaches the viewer's bearer token to web and native downloads even for other origins. Never send the API token beyond the trusted API. Prefer an authenticated, task-scoped endpoint that returns a fresh short-lived private object link, followed by a separate credential-free download. Reject unexpected schemes, cross-origin redirects with credentials and unknown object references.
- `modules/files/files.routes.ts` checks login and password change but the local download route only checks path containment. Authorize the owner, an authorized viewer of the linked task, or an admin on each read. Uploads must be associated with the correct user and task before the backend accepts evidence. Apply equivalent checks to comments. Keep original filenames as metadata only.
- `config/storage.ts` silently writes to disk on incomplete S3 configuration. The local environment actually selects local storage and has three upload files. Inventory and back them up before migration. Do not discard them. S3 currently returns either a public link or a one-hour signed GET. The mobile submit path retains the URL without the stable storage key and provider. Existing records will need a reviewed migration or reattachment path. Store verified key, provider, size, MIME and digest. Never persist expiring signatures as canonical links. No direct presigned upload flow exists.
- `middleware/upload.ts` permits five 20 MiB memory buffers per multi-upload by default. Five such requests alone can approach 500 MiB before overhead. Extension and reported MIME checks allow generic octet streams and do not verify content. Bound total request size, fields, rate and concurrency. Match file signatures and safe types, validate final object size, quarantine unknown files and clean up orphaned writes under a reviewed retention rule. Follow [OWASP upload guidance](https://cheatsheetseries.owasp.org/cheatsheets/File_Upload_Cheat_Sheet.html).

### 2. Identity, project scope and realtime delivery

- `utils/crypto.ts`, `middleware/auth.ts` and `modules/auth` use bcrypt, separate JWT secrets, issuer, audience, token type, expiry and database status/version checks. Refresh records contain hashes and a random token ID. Login retains up to ten device sessions per account. There is no 20-employee cap. Require independent high-entropy secrets, explicit algorithm selection and production bcrypt cost validation. Review bcrypt input byte limits. Refresh uses read-modify-save. Test simultaneous rotations across devices and make consumption atomic. Logout pulls the refresh hash but an issued access token may remain valid until expiry.
- `modules/research` allows a project query to replace the worker's allowed set. Detail lacks project authorization. Edit must check both original and destination projects. `modules/visionlab` repeats the filter issue. Dataset versions, annotations, model and run creation, related IDs and comparison need consistent project checks. Intersect every filter with authorized IDs. Test both roles, missing membership, revoked membership and cross-project references.
- `realtime/socket.ts` verifies active users and token version at handshake but ignores the fetched password-change flag. Room membership and JWT expiry are not revalidated continuously. Disconnect on deactivation, reset, session revocation, role or membership changes, and token expiry. Reconnect with current credentials and fetch missed state.
- `modules/announcements` scopes REST and push but emits titles and priority company-wide even for restricted announcements. `modules/tasks/tasks.routes.ts` around lines 823–849 broadcasts the full populated comment, including attachments, to the project room. REST task access is narrower. Mention recipients are checked for valid ID syntax without checking task access before sending a comment excerpt. Use the same task authorization policy for events, mentions and downloads.
- `mobile/src/services/offlineQueue.ts`, worker home/tasks and `NetworkContext.tsx` use device-wide keys. Another account can load a prior user's cached work or submit a pending action under a different session. Namespace by verified identity and backend, protect sensitive content, lock replay until authentication is restored, serialize queue writes and preserve unsynced drafts safely across logout. Quarantine ambiguous legacy data for the original owner.
- `app.ts`, `middleware/rateLimit.ts` and `render.yaml` combine reflected origins and credentials with a wildcard. Restrict browser origins for HTTP and Socket.IO and allow legitimate originless native traffic. Verify the proxy hop count. The process-local defaults of 300 API and 20 authentication requests per 15 minutes per IP can penalize shared office networks. Login and refresh share the auth limit. Test shared NAT, separate refresh from login, and combine user and IP controls. Production logs include original URLs, error strings and stacks. Redact secrets, signed query strings and personal data.

### 3. Work integrity and availability

- `modules/tasks` around lines 857–1119 uses separate submission, task and history writes, and a read-before-insert dedupe check. Use one transaction, a conditional status/version update, a stable operation ID tied to user and task, and an explicit pending-review invariant. Bind decisions to the current pending submission. The current review path can proceed without a matching submission and the self-review comment has no corresponding check. Preserve scoring and verify intended admin-only exceptions first. Test stale review, revision after approval and concurrent edits.
- `modules/performance` and task approvals use transactions when available. ScoreLedger has a unique idempotency key and selected query hooks. These hooks do not make all possible database writes immutable. Ensure corrections remain append-only. `modules/audit` logs failures without retry. Plan durable delivery for audit and notifications after commit.
- `jobs/scheduler.ts` runs deadline scans every 15 minutes and recurrence hourly only while awake. Batch sizes are 100 approaching, 100 overdue, 50 milestones and 50 templates. Creating a task before advancing the template risks duplicates. Persist a unique template and occurrence pair, advance it transactionally, catch up bounded missed intervals at startup, and lease jobs to prevent overlap. Keep the existing dedupe indexes and record per-recipient retry state. A passed reminder window cannot be delivered on time after sleep.
- `server.ts` binds the supplied port on all interfaces, waits for MongoDB and handles termination. Initial connection failure exits. Separate liveness from dependency readiness, back off transient startup failures, bound buffering, drain jobs and close Socket.IO before the 10-second forced exit. Health currently reports configuration flags, not a storage or push round trip. Avoid restart loops when Atlas is temporarily unavailable.
- `mobile/src/services/api.ts`, `socket.ts` and `store/AuthContext.tsx` lack a cold-start timeout and safe retry policy. A transient restore exception or failed refresh response can clear credentials. The refresh promise can stay resolved to null when the refresh token is absent. Socket reconnect uses the original JWT. Distinguish definitive revocation from 429, 5xx, timeout and offline conditions. Keep credentials on transient failure, show a waking/retry state, retry safe reads with bounded jitter and honor Retry-After. Reconcile writes by idempotency key.

### 4. Firebase, build and distribution

- Local Android Google services metadata matches `com.welldropp.workos` and the backend Firebase project identifiers. The ignored service-account file exists. `config/firebase.ts` prefers that file and falls back to inline credentials or dry run. Project matching proves neither signing authority nor delivery. Never copy a workstation path to the host. Use managed environment secrets and separate Android configuration from Admin credentials.
- `modules/notifications` persists notifications and emits events, handles preferences, registers devices and cleans invalid tokens. Generic invalid-argument errors can be payload errors. Follow [Firebase token guidance](https://firebase.google.com/docs/cloud-messaging/manage-tokens). Add retry for transient delivery failures, bound fan-out and avoid sending confidential details to lock screens. The app configures channels, permissions and tap routing. Add token-change registration, handle silent registration failures and clear consumed tap responses. Foreground banners rely on sockets. Test push with sockets disconnected. No physical device appeared in ADB. No push was sent.
- `Dockerfile` is multi-stage, non-root, Node 22, port 7860, with an HTTP health check. `.dockerignore` excludes backend env, uploads and mobile. Use lockfile installs, a supported pinned runtime and a minimal build context. Root Node >=20 is too broad for locked Expo dependencies. `render.yaml` separately runs native npm install with auto-deploy enabled. Gate deployments, pin the runtime, replace wildcard CORS, remove public object URL requirements and explicitly set database, S3 region and endpoint. Docker image build and clean native rebuild remain unverified.
- `mobile/app.config.ts` and the API service both fall back to emulator HTTP. The ignored mobile env also uses HTTP. Local generated Android XML permits local cleartext exceptions, and release Gradle selects the debug key. The Android directory is ignored and clean prebuild regenerates it. Enforce HTTPS, same API/socket origin, matching Firebase metadata, release-only signing and no debug signing fallback through repeatable build configuration. Review microphone, overlay, storage and backup permissions. `eas.json` requests APK output but does not guarantee endpoints or signing.

### Existing APK evidence — do not distribute

All three local files under `build/output` passed signature parsing with Android build-tools 37.0.0. All report Android Debug, package `com.welldropp.workos`, version 1.0.0 and code 1. All three embedded JavaScript bundles contain a private HTTP API string. No conventional public HTTPS /api/v1 string was found. This is a string scan, not device execution.

| File | Bytes | SHA-256 of existing file |
|---|---:|---|
| WellDropp-WorkOS-v1.0.0.apk | 79,171,133 | `6C954DD50C6BB89CC2F76BCF5691814F661E36E86D30D1BC5D8D846DE77A92EF` |
| WellDropp-WorkOS-v1.0.0-fcm.apk | 79,174,229 | `BBCD6DE23A577015B01E6206E603F72575B5A53E0BE28D3F7E00A43BFA4E287F` |
| WellDropp-WorkOS-v1.0.0-final.apk | 104,353,184 | `B99DAD091FA48F181DD89E80748F00845B02F57A9F74C157D0F4C724CB7C9995` |

Generated Gradle app-release.apk matches the final file hash. Shared debug signer certificate SHA-256 is `FAC61745DC0903786FB9EDE62A962B399F7348F0BB6F899B8332667591033B9C`. Reject this certificate in release checks. None of these values is a production checksum.

## Module coverage and growth review

| Surface and models | Additional observations |
|---|---|
| Auth, workforce, departments and teams — User, Department, Position, Team, TeamMembership, Counter | Worker projections omit sensitive fields. Team lists load all active memberships. Transfers, primary-team edits and department retirement span several writes. Preserve a last active admin and make partial changes recoverable. Avoid hard deletion during rollout. |
| Projects and sprints — Project, ProjectMembership, Milestone, Sprint | Project list and detail check membership. Project detail limits task results to 50. Project deletion and sprint unlinking span collections. Check references and paginate. |
| Tasks — Task, Subtask, TaskComment, TaskSubmission, TaskStatusHistory | Worker task reads include reviewers. Confirm reviewer rights to mutate or submit. Detail loads all comments and submissions, with only history capped at 40. Use bounded pages and add query-plan tests for reviewer and primary assignee filters. |
| Performance, leaderboard and reports — ScoreLedger, Achievement, EmployeeAchievement, AuditLog | Period scoring uses UTC. Worker dashboard reads all personal tasks and global monthly ranks. Multiple aggregations per refresh, user regex searches and in-memory CSV generation need profiling. Two exports cap at 5,000 and project export can load all. Escape and bound search, stream large exports and make truncation visible. |
| Research and VisionLab — ResearchExperiment, Dataset, ModelRegistry, TrainingRun | Unpaged lists and growing embedded version and annotation arrays. Bound responses, validate linked projects and monitor document growth. |
| Announcements and notifications — Announcement, Notification, DeviceToken | Audience checks, unique notification dedupe and user/read indexes exist. Define retention, retry and stale-device behavior. Measure fan-out and per-event unread count queries. |
| Mobile auth, admin, worker, task/project detail, notifications, leaderboard and shared components | Reviewed route and service usage, layouts, forms, charts, theme, types, formatting, stores and connectivity. Several screens only request the first 50, 100 or 200 records. Add paging or server search before records disappear from selection lists. Socket events can trigger multiple full reloads. Coalesce refreshes. |

The existing README and deployment, test, API, Firebase and status documents are historical guidance. Use the measured results above for this revision. Never use the demo seed for production. It creates sample records and logs passwords. The next phase needs an admin-only bootstrap, a restore rehearsal, repeatable CI, permission regressions, object-storage round trips and physical-device verification.

## Remediation update on 29 December 2026, stages C through E

The preceding audit is historical. Its source baseline remains available at 2551758. The selected target is documented in [Final architecture](FINAL_ARCHITECTURE.md). The [remediation report](REMEDIATION_REPORT.md), [security report and route inventory](SECURITY_TEST_REPORT.md) and [local verification](TEST_REPORT.md) supersede the earlier implementation and test status. Caller-supplied attachment destinations, unsynchronized submissions, stale realtime access and unowned queue replay now have local regression coverage. The old APKs remain unsuitable. No existing artifact was rebuilt or re-signed.

The actual database name remains varunvj151_db_user. The older example name was inconsistent with the prior read-only Atlas verification. No Atlas operation or production migration was performed during these stages. Actual provider readiness, legacy data handling, physical-device push, signing and hosted performance remain open. Follow the [readiness checklist](DEPLOYMENT_READINESS.md) before any new approval.
