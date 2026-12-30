# WellDropp WorkOS release handoff

30 December 2026 · branch `feature/cloudflare-production-migration` · implementation through 6207ca1. Work is local. Do not push, merge, activate billing, replace the signing key or modify employee data.

**No production API or WSS endpoint exists. No release APK exists.** The intended Worker name is `welldropp-workos-api`. The candidate origin in `mobile/endpoints.js` is unverified. Public routes and previews are off. Keep production mobile variables unset until ownership, routing and TLS are verified.

## Infrastructure boundary

Cloudflare is the selected implementation. The Worker forwards HTTPS to Express on two WorkOS Durable Object shards. The Budget class enforces IP limits. WSS at `/realtime` authenticates in the first frame and rechecks sessions and audience on delivery. MongoDB pools are local to shards. The 15-minute Cron Trigger runs through the first shard. MongoDB leases prevent overlapping claims and skip completed time windows. A later tick can recover missed hourly work. Keep Node cron and Socket.IO inactive while running this architecture.

The new Render workspace ending 44e0 is empty. [Regional egress](https://render.com/docs/outbound-ip-addresses) is shared. [Free web services](https://render.com/docs/free) support WebSockets but sleep after 15 idle minutes and can be suspended at quota. Billing and remaining allowances are unverified. [Render Cron](https://render.com/docs/cronjobs) costs at least USD 1 per job per month. Do not launch the old Blueprint as a workaround.

The owner has no always-on gateway and requires zero cost. [Cloudflare dedicated Gateway egress](https://developers.cloudflare.com/workers-vpc/configuration/vpc-networks/) requires an Enterprise add-on. [Atlas Free](https://www.mongodb.com/docs/atlas/reference/free-shared-limitations/) lacks private endpoints and peering. No trusted exclusive free route was verified. An empty Render account does not change this. Keep the Node/Caddy alternative in `deploy/fixed-egress` inactive. Compose validation passed earlier, container execution is unverified.

**Owner dependencies before deployment**

1. Provide a supported restricted egress path with an exclusive address or an eligible private connection. In Atlas Security > Database Access, use a separate account limited to the intended cluster and only `readWrite` on `varunvj151_db_user`. Preserve current users. The existing administrative account fails the runtime check.
2. Under Atlas Security > Network Access, inventory every consumer and rehearse restricted connectivity and recovery on isolated data. The global IPv4 entry is unchanged. Never deploy through it or remove it without tested replacement and owner-reviewed cutover. Verify transactions, required indexes and a recoverable backup.
3. In Cloudflare Billing > Subscriptions and Workers & Pages > Overview confirm Free eligibility, quota and no metered exposure. Billing APIs previously denied access. Follow [deployment gates](CLOUDFLARE_DEPLOYMENT.md) before routing traffic. A flag cannot establish network isolation.

## Configuration

- Worker secret names are `MONGODB_URI`, `JWT_ACCESS_SECRET`, `JWT_REFRESH_SECRET`, `FIREBASE_PROJECT_ID`, `FIREBASE_CLIENT_EMAIL`, `FIREBASE_PRIVATE_KEY`, `S3_ACCESS_KEY_ID`, `S3_SECRET_ACCESS_KEY`. Store only in the provider secret manager. Independently generate the JWT keys. Set `ATLAS_NETWORK_VERIFIED` to `restricted-egress-v1` only after actual verification. The production bundle fixes `NODE_ENV`.
- `backend/edge/wrangler.jsonc` contains `MONGODB_DB_NAME`, `STORAGE_PROVIDER`, `S3_ENDPOINT`, `S3_REGION`, `S3_BUCKET`, `ENABLE_SCHEDULER`, `TRUST_PROXY_HOPS`, `BCRYPT_ROUNDS`, `CORS_ORIGINS` and the `WORKOS` and `BUDGET` bindings. Supabase private bucket `welldropp-workos-files` in `ap-northeast-1` passed direct live checks previously. Preserve those settings.
- Public mobile variables are `EXPO_PUBLIC_API_URL` (verified HTTPS origin plus `/api/v1`), `EXPO_PUBLIC_SOCKET_URL` (same HTTPS origin without path), and optional `EXPO_PUBLIC_EAS_PROJECT_ID`. Native Firebase requires matching `mobile/google-services.json`. Never put signing, S3, Atlas or Firebase Admin secrets in Expo.

## Evidence and commands

106 local tests passed across backend Vitest (58), Worker/Miniflare (12) and Expo Jest (36). Backend compilation, Worker typecheck and dry run, and mobile typecheck passed. New checks cover Atlas URI constraints, delayed logout after device reassignment, queued credential writes, stale FCM OAuth recovery, scheduled recovery and two-account pilot sessions. FCM accepted live validation only. Device delivery remains unverified. No physical Android device was tested. See [results](PRODUCTION_TEST_REPORT.md).

From the repository root with Node 24, installed lockfile dependencies and the cached test binary, rerun only affected suites.

```powershell
git status -sb
$env:MONGOMS_SYSTEM_BINARY = (Resolve-Path 'backend/node_modules/.cache/mongodb-memory-server/mongod-x64-win32-8.3.16.exe').Path
$env:MONGOMS_RUNTIME_DOWNLOAD = 'false'
npm.cmd run typecheck
npm.cmd run backend:build
npm.cmd run backend:test
npm.cmd --prefix backend run edge:check
npm.cmd --prefix backend run edge:build
npm.cmd --prefix backend run edge:test
npm.cmd --prefix mobile test -- --runInBand
```

After the host is verified, supply `PILOT_ADMIN_ID`, `PILOT_ADMIN_PASSWORD`, `PILOT_WORKER_ID`, `PILOT_WORKER_PASSWORD`, `PILOT_TASK_ID` and `PILOT_RESTRICTED_TASK_ID` privately to Node only. Use two dedicated synthetic users and two distinct synthetic task ObjectIds. The shared task should reference a dependency visible only to the administrator. Run `node backend/edge/pilot.mjs` with the two public endpoint variables. This creates sessions and audit entries, checks readiness, role denial, profile and shared task reads, refresh, WSS reconnect, logout and revocation. The same pilot logic passed against Miniflare. Hosted execution is pending.

Before release verify hosted assignment, update, concurrent submission and review, real events, deactivation, private upload/download and cross-account denial, service restart, missed jobs, network interruption and two-device FCM delivery. Use isolated fixtures. Check UI loading, offline queues, notification taps and permission prompts. Record results and the exact accepted Git revision.

## Signing and packaging

Keep `%LOCALAPPDATA%\WellDropp-WorkOS-signing` outside Git on the original Windows account. Alias `workos-release`. Verified certificate SHA-256 `1FE1B22D64437C26BBBD6A5EE570A006832BA34C27EE1553DBFA140EDBA1B63C`. JDK 21 verified a private signature and in-memory PKCS12 recovery. A real offline backup is still required per [recovery steps](ROLLBACK_PLAN.md).

```powershell
powershell.exe -NoProfile -ExecutionPolicy RemoteSigned -File deploy/android/Backup-Key.ps1 -VerifyOnly
```

Only after hosted acceptance, use a clean release checkout with the matching Firebase file and public variables. Regenerate the ignored Android project from mobile with `npm.cmd exec -- expo prebuild --platform android`. From the root run the commands below with the recorded full hash in `$AcceptedRevision`. The wrapper injects `WORKOS_RELEASE_STORE`, `WORKOS_KEY_ALIAS`, `WORKOS_STORE_PASSWORD` and `WORKOS_KEY_PASSWORD` into the Gradle process. Keep pilot credentials out of the build session.

```powershell
powershell.exe -NoProfile -ExecutionPolicy RemoteSigned -File deploy/android/Build-Release.ps1 -AcceptedRevision $AcceptedRevision
powershell.exe -NoProfile -ExecutionPolicy RemoteSigned -File deploy/android/Verify-Apk.ps1
```

Expected output is `build/output/WellDropp-WorkOS-production.apk`, package `com.welldropp.workos`, version 1.0.1 (2), with JSON and checksum sidecars. Inspect bundled URLs, permissions and secrets, then use `adb install -r build/output/WellDropp-WorkOS-production.apk` only on compatible installations. The old code-1 APKs are debug-signed. Sync pending work before any transition. No distribution until hosted and signature checks pass.
