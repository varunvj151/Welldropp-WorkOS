# Verification report · 29 December 2026

**76 of 76 automated tests passed locally**. No hosted or physical-device result is included. The pre-change record at 2551758 was 22 passing tests, with failures in separate concurrency and socket probes. See [original audit](PRODUCTION_AUDIT.md).

| Executed suite | Prior | Final | New cases |
|---|---:|---:|---:|
| Backend unit, unit.test.ts | 4 | 4 | 0 |
| Backend application integration, workos.test.ts | 14 | 14 | 0 |
| Replica-set and real socket regressions, readiness.test.ts | 0 | 27 | 27 |
| Storage, configuration and logging, storage.test.ts | 0 | 5 | 5 |
| Mobile formatting | 4 | 4 | 0 |
| Mobile service and release guards, isolation.test.ts | 0 | 22 | 22 |
| Total | 22 | 76 | 54 |

Backend total 50, including 41 MongoDB-backed tests. Two 48-case runs passed before the final two cases were added. The expanded suite passed. Mobile total 26. The categories below describe those tests. They do not add independent passes to the total.

## Execution and coverage

* Windows, Node 24.14.1. From the repository root run npm run backend:typecheck, npm run backend:build, npm run backend:test, npm run mobile:typecheck and npm --prefix mobile test -- --runInBand. All passed. Use an isolated test process, local storage and a cached local MongoDB executable via MONGOMS_SYSTEM_BINARY with runtime download disabled. Test environment settings are in backend/vitest.config.ts. Neither suite needs a production environment file. A real database URI is not a test prerequisite.
* Local MongoDB 8.3.16 via MongoMemoryReplSet, single member. Disposable data, synthetic identities, loopback HTTP and WebSockets. Test bcrypt cost is reduced, request limits skipped, cron manually invoked and no outgoing push. Used real Mongoose transactions. Stage A Atlas TLS, replica-set reads, read-only transaction and 113 matched definitions were prior observations. No repeat Atlas query, schema update or production write in C-E.
* Original integration coverage includes login, rotation, onboarding, mandatory password changes, directory, project and task access, revisions, approval, score calculations, leaderboard periods, token registration, notification deduplication, research, VisionLab, CSV safety and deactivation.
* New integration coverage comprises six concurrency and review cases, five API scope cases including the route sweep, eight attachment cases, six realtime and session cases including project removal, and two lease and recovery cases. See the [permission and security report](SECURITY_TEST_REPORT.md). The sweep covers anonymous denial across all 96 protected routes and worker denial across 43 admin routes. These are assertions inside one case.
* Parallel identical requests at 2, 5 and 10 produced one creation, exact replay responses and one pending row. Ten distinct keys produced one creation and nine conflicts. Rejection permitted a new submission. Concurrent review, resubmit and progress races left the expected task status, one approved award worth 55 points and no extra pending row. Checked self-review denial, changed retry payloads, disabled team access and announcement suppression, stale submission references, duplicate approval, completed task submissions and persisted score totals. No new production uniqueness index was used.
* Real socket tests cover invalid, expired and temporary-password handshakes, personal and project restrictions, unsupported events, private emission, reconnect after transport loss and refresh, expiry during a connection, project removal, logout, deactivation, replay revocation and denial after disconnect. Tested within one process.
* Storage coverage includes valid local upload/download, unauthenticated and cross-user denial, malformed or external references, type and size rejection, simulated partial write and cleanup failure followed by successful retry. The five additional tests cover production validation, no fallback, interrupted private PUT, one-minute presigning with mocked success, 403 and redirect responses, and log redaction. Signed URL expiry was simulated with a denial. No actual bucket, ACL, network interruption or timed provider expiration was tested.
* Scheduler recovery uses persisted lease expiry, two concurrent claimants, two consecutive failures then recovery, disconnected database rejection and reconnect, due recurrence and overdue reminders. Repeated sweeps left one generated task and one recipient overdue record. The failure markers and last success persisted. Invoked jobs and simulated abandoned leases stand in for platform sleep and restart. Actual process termination, long leases, wall-clock cron firing, multi-host partitions and repeated external push delivery remain unverified.
* Mobile tests use mocked storage, fetch, socket and SecureStore. Covered verified-session transitions, auth refresh and retry, server denial vs network failure, user A/B/A, account-owned cached reads, unowned legacy queue, submission replay, deduplication, interrupted request and response, switching in flight, reconnection credentials, redirect denial, malicious paths, allowed opaque download and endpoint and signing guards. Existing offline mutations are task submissions. Other edits still need connectivity. No emulator UI, uninstall, native picker/share, device storage extraction or real network transition was executed.
* Both lockfiles passed npm ci --dry-run --ignore-scripts using copied manifests. Both npm audit --omit=dev and npm audit --include=dev returned zero findings in each package. An offline Expo Android JS export with a synthetic public HTTPS origin passed. The Gradle transform matched the local generated file in memory. No prebuild, APK, signing, installation, Docker image, Actions workflow or deployment was run.

## Controlled local load

Run backend/tests/load.ts with node --import tsx from backend using the isolated test settings above. The fixture requires test mode and local storage. A single Node process drives HTTP and serves the API. MongoDB is a separate local process. Each wave creates fresh tasks for synthetic workers, opens a socket per worker, sends a private probe per socket, then runs batches of task reads, worker submissions and approvals under one admin. Data accumulates between waves. The totals below use the second load run only, taken before the follow-up disabled-team check. Synthetic workers have no team memberships.

Times are mean / p50 / p95 in milliseconds. Percentiles use nearest ranks. DB is the peak number of checked-out pool connections, not total server connections. RSS samples the combined Node process at 50 ms intervals. CPU is combined user and system time divided by elapsed wall time, relative to one logical core.

| Workers | Read | Submit | Approve | HTTP errors | Sockets connected / probes delivered | DB | RSS MiB | CPU | Wave ms |
|---:|---|---|---|---:|---|---:|---:|---:|---:|
| 10 | 136 / 135 / 140 | 283 / 283 / 287 | 288 / 288 / 293 | 0/30 | 10 / 10 | 20 | 198 | 160% | 867 |
| 25 | 223 / 223 / 237 | 381 / 385 / 392 | 607 / 606 / 630 | 0/75 | 25 / 25 | 20 | 256 | 137% | 1433 |
| 50 | 402 / 400 / 441 | 601 / 603 / 621 | 990 / 988 / 1048 | 0/150 | 50 / 50 | 20 | 281 | 131% | 2346 |
| 100 | 726 / 723 / 816 | 1124 / 1128 / 1174 | 1996 / 2005 / 2109 | 0/300 | 100 / 100 | 20 | 364 | 123% | 4566 |

At every size the stored counts of completed tasks, approved submissions and 55-point ledger entries each equaled the number of workers. Across four waves, 0/555 HTTP errors and 185/185 socket probes. An earlier run also completed all waves with zero errors, with 100-worker approval p95 of 2366 ms and RSS of 363 MiB. Treat small timing differences as run-to-run variation.

**Capacity is unproven.** The pool reached 20 in every wave. Laptop CPU, reduced hashing, loopback traffic, small documents, one MongoDB member, bypassed rate limits and absence of cloud limits make these results unsuitable for estimating headcount on Render Free or Atlas Free. No file load, sustained soak, cold start, mobile latency, external FCM or hosted database throughput test.

## Failures and remaining checks

The Stage A duplicate pending review and stale socket probes now pass as local regressions. During implementation, TypeScript rejected nullable session options and other type mismatches. An initial deactivation assertion expected the wrong status. A later run passed 46/48 backend tests. Immediate subscription timed out because listeners were registered after database work, leaving membership in place for the following test. Listeners now register synchronously and the subsequent identity test has independent data. Repeated full runs passed. Windows sandbox restrictions on tsx and registry access required authorized local execution and registry retries. The offline mobile clean-install dry run missed a peer metadata cache entry. A registry-backed dry run passed. Vite warns about future native config loading and Jest watch tooling reports a peer range mismatch.

**Blocked or unverified**. Live Supabase and bucket privacy, Firebase delivery, native UI and permission flows, Android release signing and upgrade, real proxy and rate-limit settings, recovery after actual host sleep or crash, hosted quotas and latency, production data reconciliation and restore drill. See [readiness gates](DEPLOYMENT_READINESS.md).
