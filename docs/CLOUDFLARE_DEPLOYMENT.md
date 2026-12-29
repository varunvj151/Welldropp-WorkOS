# WorkOS deployment and Android release

**BLOCKED · no public endpoint, bindings, secrets or deployment created.** Run local checks without production environment files. Do not run a live deploy based on a passing dry run. The current Render Blueprint watches main. Keep the migration on feature/cloudflare-production-migration.

## Local build

Use Node 24 and npm with the backend and mobile lockfiles. Use a locally cached mongod executable for the disposable replica set. Set MONGOMS_SYSTEM_BINARY to its absolute path and MONGOMS_RUNTIME_DOWNLOAD to false. Tests require no personal data. Keep Cloudflare credentials out of the project. The Worker config lives in backend/edge, isolated from backend/.env.

```powershell
npm.cmd run typecheck
npm.cmd run backend:build
npm.cmd run backend:test
npm.cmd --prefix mobile test -- --runInBand
npm.cmd --prefix backend run edge:check
npm.cmd --prefix backend run edge:test
npm.cmd --prefix backend run edge:build
```

The last command bundles dist/worker.mjs under backend/edge and runs Wrangler deploy with --dry-run. Generated types, test artifacts and Wrangler state are ignored. Never publish dist/local.mjs. The config sets workers_dev and preview_urls to false and contains no custom route.

## Required gates before deployment

1. Verify the exact account, [pricing and quota controls](CLOUDFLARE_FREE_LIMITS.md), card-free status, region, data handling, backup and [restore rehearsal](ROLLBACK_PLAN.md). No paid fallback. Recheck account eligibility before each resource. If the only way to use a service is to subscribe to paid usage, stop.
2. Resolve [Atlas network isolation](PRODUCTION_SECURITY.md). Prove access from controlled egress to an isolated Free replica set first. Match the database name on that isolated cluster. No global IP rule. Confirm transaction permissions and index definitions read-only. Preserve production records.
3. In [Supabase](https://supabase.com/dashboard), select varunvj151's org and the existing project. Verify the Free plan in organization Billing. Reauthorize the Codex Supabase connection for this organization. In Storage > Buckets verify private access and review policies before using any bucket. Check that project-wide S3 credentials cannot expose unrelated data. Do not provision a duplicate in chan. Validate denial of anonymous reads, signed upload, download, expiry, digest, interrupted uploads, deletion of test objects and recovery. Confirm Firebase Spark, FCM API, restricted service account and matching Android app. Do not activate R2.
4. Review the exact revision against the conditional deployment authorization. In Cloudflare account Billing > Subscriptions and Workers & Pages > Overview verify free entitlements, usage and absence of metered charges. The connector could not verify billing. The proposed script name is welldropp-workos-api. Its SQLite migration v1 creates WorkOS and Budget with bindings WORKOS and BUDGET. Ensure no name collision or adoption. Review the 15-minute cron before activating it. Keep the original scheduler off for the same data.
5. Stage configuration privately through the Cloudflare secret workflow. No secrets are configured remotely for WorkOS. Required secret names are MONGODB_URI, JWT_ACCESS_SECRET, JWT_REFRESH_SECRET, FIREBASE_PROJECT_ID, FIREBASE_CLIENT_EMAIL, FIREBASE_PRIVATE_KEY, S3_ENDPOINT, S3_REGION, S3_BUCKET, S3_ACCESS_KEY_ID and S3_SECRET_ACCESS_KEY. Use independent high-entropy signing secrets. Do not put values in CLI arguments, source, documentation, logs or Expo. Treat every secret update as a possible deployment. Set the ATLAS_NETWORK_VERIFIED interlock only after the network gate passes. The production build fixes NODE_ENV at compile time. Keep MONGODB_DB_NAME equal to varunvj151_db_user, STORAGE_PROVIDER set to s3 and TRUST_PROXY_HOPS set to 1. Leave CORS_ORIGINS empty for native-only access unless an exact HTTPS browser origin is reviewed.
6. Stage without public traffic. Verify the bundle hash, account, bindings and quota immediately before applying the approved version. Verify /live and /health separately. Test actual database, storage, push, WebSockets, job leases and overlapping retries using synthetic records on isolated infrastructure. Verify shutdown behavior under dependency failure and quotas. No production writes or index changes without review. Obtain explicit approval before public routing or DNS changes.
7. Only after verifying ownership and TLS for the target Worker, pin the actual origin in mobile/endpoints.js. The current candidate is welldropp-workos-api.varunvj151.workers.dev. No live URL is asserted. EXPO_PUBLIC_API_URL must be the HTTPS origin plus /api/v1. EXPO_PUBLIC_SOCKET_URL must be the same HTTPS origin without a path. The app opens WSS at /realtime. Never use another account's host or a guessed endpoint.

## Android release and private distribution

1. After live acceptance, use a clean checkout with matching Android Firebase client configuration and package com.welldropp.workos. Verify the proposed version 1.0.1 and versionCode 2 exceed all installed builds. Regenerate the ignored native project in that clean workspace using npm exec -- expo prebuild --platform android from mobile. Avoid reusing the old debug-signed native tree.
2. Confirm ownership and encrypted backup of the original release identity. If no identity exists, establish an organization-controlled key and separate protected backups. In a protected build session set WORKOS_RELEASE_STORE to the absolute path of a keystore outside the checkout. Inject WORKOS_KEY_ALIAS, WORKOS_STORE_PASSWORD and WORKOS_KEY_PASSWORD from protected storage for Gradle only. Clear them after use. The plugin removes the template debug signer and intentionally blocks missing signing. Run gradlew.bat :app:assembleRelease from mobile/android only after these prerequisites pass.
3. Inspect the merged manifest, certificate and bundled URLs. Reject debug signing, backup, cleartext, unexpected permissions, development endpoints and embedded server secrets. Run apksigner verify --verbose --print-certs on the release APK and compare the SHA-256 certificate fingerprint against the trusted record. Copy only the verified file to build/output/WellDropp-WorkOS-production.apk. Record Get-Item length and Get-FileHash -Algorithm SHA256. Neither the file nor signing material belongs in Git.
4. Pilot on two authorized Android devices. Sync pending work before changing installations. Use adb install -r with the verified file only for compatible signatures. Never uninstall a debug build with pending work. Verify ADMIN and WORKER sign-in, assignments, review, submission, notifications and taps, private downloads, airplane mode and reconnect, rotation, logout, account isolation and deactivation.
5. After acceptance, upload only the verified APK and version notes to an approved private employee channel. Grant read-only access to authorized recipients. Communicate digest and certificate fingerprint separately. Users verify the digest, temporarily allow the trusted installer if required, install, revoke that permission, sign in with individually provisioned credentials and change temporary passwords. Revoke distribution access and sessions during offboarding. Keep the same signing identity for updates. No public GitHub release.
