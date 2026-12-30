# Migration verification · 30 December 2026

**106 passed, zero failed in the final local suites. Production acceptance is BLOCKED.** All three suites were rerun after the startup and transport changes. The count is by test case. Checks within one test are not counted separately.

| Check | Before editing | Migration branch |
|---|---|---|
| Backend and mobile TypeScript | Passed | Passed |
| Backend production TypeScript build | Passed | Passed |
| Backend Vitest | 50 passed | 58 passed |
| Expo Jest | 26 passed | 36 passed |
| Local Worker with Durable Objects | Absent | 12 passed |
| Wrangler types, edge TypeScript, production bundling and deploy dry run | Absent | Passed. Bundle measured 3,979,279 bytes and 1,138,581 gzip bytes |
| npm audit | Runtime dependencies reported zero known advisories | Backend including development tools and mobile runtime reported zero known advisories |
| Android production build, signature and installation | Unavailable | BLOCKED by live backend and release signing requirements. No physical device tested |

Offline UI only — `build/output/WellDropp-WorkOS-OFFLINE-UI-PREVIEW.apk` (62,715,362 bytes, SHA-256 `B04AEBA357126FECE11A9647C0AD7A4EB9C95417CE78000E2DD0D15780DA35BB`). Isolated preview package `com.welldropp.workos.preview` 1.0.1-preview (2), ARM64 and x86_64. Android Debug v2 signature verified. Internet permission absent. This snapshot retains legacy storage declarations through API 32. Android 35 emulator installation succeeded. System UI timed out initially. After recovery both inputs were disabled, theme switching worked and a cold restart displayed the preview in 4.38 s according to Activity Manager. No account, backend or push access. Do not distribute.

Added tests cover revocation during reconnect, restricted task dependencies, overdue assignment scope, Android permissions and Windows native build settings. The production JS export passed the origin and credential marker checks locally. The latest local run also tested two independent pilot accounts, signed-in task reads after token rotation, WSS reconnect, late device logout, OAuth recovery after 401, missed hourly work and skipped successful windows. The mobile suite covers queued refresh writes crossing account changes. The signing key passed a challenge and encrypted in-memory restore. No offline backup file was created.

The earlier rerun at the source changes in 88bcdb5 and 13f322e covers missing, excessive and wrong-database roles, Worker response headers and upload limits, and generated signing configuration. Signing checks exercised the plugin output only. The Firebase service account obtained a messaging token and a read-only Android app lookup returned HTTP 200 with matching identifiers. No push was sent. No hosted workflow or two-device test ran. Load measurements below are from the earlier migration run.

In the earlier storage run after reconnecting to varun, the Worker typecheck, dry run and all 10 Worker tests passed again with the dedicated storage settings. Read-only metadata showed one private bucket with no bucket-specific size or MIME restrictions, object RLS enabled and no object or bucket policies. No objects or pending multipart uploads were present. The direct Node S3 check used random synthetic bytes. A ten-second test link expired early with storage about 12 seconds ahead of the host. The verifier now uses the API lifetime of 60 seconds. The provider also omitted Content-Length, prompting a bounded streaming fix shared by the verifier and API.

The live rerun passed. Upload succeeded. Anonymous S3 and public object requests returned 403 and 400. Signed GET returned 200 and exactly matched the test content. Reusing that URL after 63 seconds returned 400. DELETE followed by HEAD returned absence (404). A separate metadata query confirmed zero objects and zero unfinished multipart uploads. Only the direct storage path was tested live. Hosted ownership checks, interrupted transfers, quota exhaustion and recovery remain pending.

Production fallback checks covered the network interlock and Compose configuration with synthetic values. The Docker engine was offline, so no image or container was tested. The APK verifier rejected an old debug APK. The release command rejected missing endpoints before opening the signing key. All three old APKs are code 1, version 1.0.0, signed with Android Debug. No release lint, signed APK verification, hosted integration or device acceptance ran.

See [reproduction commands](CLOUDFLARE_DEPLOYMENT.md). Windows, Node 24.14.1, Wrangler 4.177.0, Miniflare 5.20261217.1, workerd 1.20261217.1, local single-member MongoDB 8.3.16 replica sets. The local Worker simulator used compatibility date 2026-12-17, the installed runtime date. Deployment config targets 2026-12-29. Local runtimes cannot certify the hosted date, resource limits, Atlas 8.0, TLS or actual provider behavior.

## What ran

- Backend regression cases cover authentication, password policy, refresh rotation and replay, deactivation, authorization, task concurrency and scoring, Research and VisionLab, private evidence, role changes, leases and recovery. The [earlier verification report](TEST_REPORT.md) describes those cases. Node Socket.IO tests exercise the original transport.
- The separate Worker harness starts a disposable loopback replica set named edge_runtime_test, uses generated identities and lowers bcrypt cost to 4 for test accounts. The test artifact and production artifact are distinct. No real connection string, device token or service account is required. The production bundle separately booted with synthetic settings, returned 200 for /live and refused readiness and API access without verified egress.
- The Worker harness tested TLS scheme rejection, CORS, credential-free socket URLs, login and profile reads for each role. All 96 protected routes returned 401 without authentication. All 43 ADMIN-only routes returned 403 for a WORKER. ADMIN created an assignment, a worker received the protected event, three simultaneous submissions produced one creation and two replays, and concurrent approvals produced one success, one conflict and one 55-point award.
- Native WebSocket tests covered forged authentication, private events, single-session logout and deactivation of two concurrent simulated sockets with denied reconnect and refresh. Tests also checked rate limiting and simulated quarter-hour and hourly scheduled dispatch. Shard failover, long idle hibernation and real cross-network delivery remain unverified.
- Workerd generated an OAuth assertion using an ephemeral RSA key. The simulated provider verified its signature, audience and scope and checked the FCM v1 payload. An UNREGISTERED response disabled the matching test token. Signed S3 requests used a simulated endpoint. Upload, owner download, cross-account denial and tamper rejection passed. The simulated tests made no live provider requests. Hosted quota behavior and physical push delivery remain unverified.
- Mobile tests covered API refresh, cross-account caches and pending submissions, credential-safe downloads, exact host checks and the native WebSocket client with mocked network events. New notification cases cover permission denial, token rotation, account changes during registration and tap routing. No physical device or production APK test was performed.
- During development the local harness required Miniflare 5 option conversion, a longer replica-set startup allowance and explicit multipart serialization. The runtime exposed an unsupported redirect mode. Worker fetches now use manual redirects and reject non-success responses. The final suites passed after these corrections. Vitest emitted a future loader warning and Mongoose emitted deprecation warnings for the new option.

## Controlled Node load run

The existing backend/tests/load.ts used isolated synthetic records, one local API process, 100 synthetic workers plus an admin and loopback Socket.IO. Set NODE_ENV to test, ENABLE_SCHEDULER to false, STORAGE_PROVIDER to local, BCRYPT_ROUNDS to 4 and the local MongoDB binary as in the deployment guide. From backend use the installed tsx executable with tests/load.ts. No Atlas traffic was generated.

Each client connected, received a probe and issued a task list read and a submission. The admin approved each task. The three batches ran sequentially with concurrency within each batch. Throughput is three times clients divided by measured elapsed seconds, including socket setup and verification. Latencies are p50 / p95 in milliseconds. Peak RSS and CPU belong to the Node process. CPU is relative to one core.

| Clients | Duration s | HTTP/s | Errors | Read ms | Submit ms | Approve ms | Peak RSS MiB | CPU |
|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| 10 | 1.241 | 24.2 | 0 | 225 / 229 | 288 / 297 | 439 / 466 | 208 | 88% |
| 25 | 1.856 | 40.4 | 0 | 310 / 319 | 486 / 500 | 804 / 838 | 267 | 91% |
| 50 | 3.117 | 48.1 | 0 | 538 / 604 | 872 / 934 | 1281 / 1362 | 295 | 98% |
| 100 | 5.717 | 52.5 | 0 | 827 / 991 | 1359 / 1399 | 2606 / 2757 | 326 | 101% |

All 185 socket probes arrived across four bursts. Completed task, approved submission and award counts matched each batch. Peak checked-out connections reached 20. The run exited successfully with a warning that the disposable child needed forced termination after disconnect. These are short local bursts. They establish no hosted throughput, sustained capacity or safe user count. A representative pilot with actual Free quotas and production password cost is still required.
