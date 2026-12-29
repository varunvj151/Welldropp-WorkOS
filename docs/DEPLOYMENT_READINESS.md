# Deployment readiness · 29 December 2026

**READY FOR FURTHER TESTING**. Local verification covers the [implementation](REMEDIATION_REPORT.md). Preserve the approval boundary on all infrastructure, data, credentials, releases and remote Git operations.

## Configuration inventory

Names only. Templates are commented inventories. Supply values privately in the correct environment. Never bundle server credentials into Expo.

| Area | Names |
|---|---|
| Runtime and trust | NODE_ENV, PORT, API_PREFIX, CORS_ORIGINS, TRUST_PROXY_HOPS |
| MongoDB | MONGODB_URI, MONGODB_DB_NAME |
| Authentication | JWT_ACCESS_SECRET, JWT_REFRESH_SECRET, JWT_ACCESS_EXPIRES_IN, JWT_REFRESH_EXPIRES_IN, BCRYPT_ROUNDS |
| Abuse controls | RATE_LIMIT_WINDOW_MS, RATE_LIMIT_MAX, AUTH_RATE_LIMIT_MAX |
| Storage | STORAGE_PROVIDER, S3_ENDPOINT, S3_REGION, S3_BUCKET, S3_ACCESS_KEY_ID, S3_SECRET_ACCESS_KEY, MAX_UPLOAD_SIZE_MB |
| Local or legacy, exclude from production | STORAGE_LOCAL_DIR, STORAGE_PUBLIC_BASE_URL, S3_PUBLIC_URL |
| FCM Admin | FIREBASE_PROJECT_ID, FIREBASE_CLIENT_EMAIL, FIREBASE_PRIVATE_KEY, FIREBASE_SERVICE_ACCOUNT_PATH |
| Recovery | ENABLE_SCHEDULER, DEADLINE_REMINDER_HOURS |
| Local demo only | SEED_ADMIN_EMAIL, SEED_ADMIN_PASSWORD, SEED_ADMIN_NAME, SEED_WORKER_PASSWORD |
| Hosting and build context | NODE_VERSION, NODE_ENV, EAS_BUILD_PROFILE |
| Public mobile | EXPO_PUBLIC_API_URL, EXPO_PUBLIC_SOCKET_URL, EXPO_PUBLIC_EAS_PROJECT_ID |
| Local tests only | MONGOMS_SYSTEM_BINARY, MONGOMS_RUNTIME_DOWNLOAD |

## Before requesting a hosted test

1. Verify [free allowances](FREE_INFRASTRUCTURE.md), current usage, card-free suspension, organizational permission and approved data region. No trials or billing links. Choose a synthetic, isolated environment. No Actions job is enabled. Run checks locally. Verify the build budget and forced zero spend before any CI change.
2. Confirm the actual database **varunvj151_db_user**, a TLS replica set, least-privileged user and restricted network access. Stage A confirmed the name. Its 113 matching indexes are historical evidence. Review current definitions and duplicate pending reviews read-only before any proposed change. Verify the unique submission retry, ledger and notification indexes, object registry and job lease collection permissions. No automatic production index creation. Do not run index scripts or migrations without separate authorization. Rehearse encrypted database and private object backup and isolated restore.
3. Provision independent random signing secrets only after approval. Check password cost, token lifetimes, proxy chain, explicit HTTPS origins including the native WebSocket origin if supplied, shared-office rate limits and TLS termination. Keep current API prefix. Require a production runtime. No local fallback. Ensure the backend can listen on its assigned port. Use Node 24. Review manual deploy and build settings in render.yaml. Validate container behavior separately before using Docker.
4. Require a private Supabase bucket and a server-only regional S3 identity. Check anonymous denial, restrictive policies and key scope. S3 credentials bypass row security. Test PUT, download, content length, digest, signing expiry, DELETE of disposable test objects, partial uploads and cleanup during outages. Inspect stale uploading rows, unattached ready objects, deleted task links and historical paths. Reconcile with the owner before deleting or migrating anything.
5. Check [Firebase prerequisites](FIREBASE_SETUP.md) with a matching Android app. Use either a securely mounted server identity file or inline Admin variables. Verify push on real devices. No mobile cloud storage or Firebase Admin credentials.
6. Check liveness separately from readiness. A healthy process alone is insufficient. Readiness checks database state, transaction capability and configuration. Require an independent approved storage round trip and push receipt. Exercise cold starts, reconnects, delayed jobs, quota exhaustion, failure recovery, logging and representative load within allowances. No artificial keep-alives.
7. Agree on one task-level review at a time. Reconcile legacy duplicates and unowned offline queues before rollout. Coordinate client and server upgrade. Old tokens may require login and old evidence references are denied until verified ownership can be restored. Keep a rollback plan that preserves mappings and unsent work.

## Android and employees

Use the same approved public HTTPS Render host for API and realtime, with WebSocket TLS. Other hosts require explicit validation changes. Verify actual ownership of that origin. Use the ignored Android client configuration and a newly generated native project from reviewed source in a clean, approved build workspace. The current ignored native tree is outside version control. The prebuild plugin removes the generated debug release signer and rejects an unsigned release. It does not create signing credentials.

Before an authorized local Gradle build, configure protected organization-owned release signing and backup, increment versionCode and check the merged release manifest. Confirm cleartext and backup restrictions, inspect the final bundle for development origins, verify package and certificate with Android tools and record the APK digest. Existing debug installs cannot be updated in place by a different signer. Recover pending work before any uninstall. Test upgrade and rollback with a consistent release identity. No APK generated here.

Use a separate private release channel with read-only employee access or authenticated manual delivery. Never grant source write access for distribution. Confirm an authorized administrator exists privately. If absent, obtain approval for a one-time provisioning procedure. Do not use demo seed data. An admin creates employees, sends one-time credentials through an approved private channel and verifies mandatory change, intended team and project, notification consent, review separation and revocation. Document offboarding and device-loss recovery. No employee count limit was added.
