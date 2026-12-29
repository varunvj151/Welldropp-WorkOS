# WorkOS release security

**BLOCKED.** No production data operations, access list edits, cloud configuration changes or credentials uploads were performed. Production data, existing indexes and passwords remain in place.

## Network and identity

The Atlas control plane confirms the matching Free cluster in AWS AP_SOUTH_1. The project has four /32 entries and one IPv4 /0 rule. That rule allows connection attempts from any IPv4 address. Do not rely on it. [Worker TCP egress](https://developers.cloudflare.com/workers/runtime-apis/tcp-sockets/) does not use the published Cloudflare proxy IP ranges. No dedicated, restricted, free egress identity was verified. A Durable Object retains connections but cannot supply such an identity. No live Worker-to-Atlas test was attempted.

The only visible Atlas user has atlasAdmin without a cluster restriction. Preserve it for existing clients. Under Atlas Security > Database Access, provision a separate runtime user restricted to the intended cluster with only readWrite on varunvj151_db_user before cutover. Both production runtimes inspect [connectionStatus](https://www.mongodb.com/docs/manual/reference/command/connectionStatus/) at connection setup and reject missing, extra or mismatched roles. Verify this on a representative isolated deployment.

[Atlas Free limitations](https://www.mongodb.com/docs/atlas/reference/free-shared-limitations/) exclude private endpoints and network peering. No exclusive free egress path was verified. Atlas Security > Network Access must remain unchanged until a restricted path and recovery procedure are proven. Inventory every existing client before proposing changes. Prove a restricted path with a separate representative cluster, least-privilege credentials, validated TLS, authentication and an independent recovery connection. Review the exact [Atlas access-list change](https://www.mongodb.com/docs/atlas/security/ip-access-list/) and possible restart or lockout with the owner before modifying it. Confirm global reachability has been removed and affected clients still work. The ATLAS_NETWORK_VERIFIED switch is only a release interlock. Setting a string cannot provide network security.

Access and refresh JWTs have distinct signing keys, HS256 verification, issuer, audience, expiry and token type checks. Each authenticated request rechecks a live session and token version. The atomic refresh update detects replay and invalidates the family. New passwords are limited to 72 UTF-8 bytes for bcrypt. Production deployment uses cost 12. No public self-registration endpoint is added. ADMIN provisions employees. Verify onboarding, password change, employee separation and revocation on physical clients.

## Protected data

- Research, VisionLab and task access use current project, team and task membership checks. Uploaded references resolve through stored_objects ownership and linked task evidence. Unverified legacy references remain inaccessible pending owner reconciliation. Never redirect a bearer token to an arbitrary external link.
- Accept only a private bucket with anonymous access denied. [Supabase S3 credentials](https://supabase.com/docs/guides/storage/s3/authentication) bypass RLS and must stay on the server. Downloads validate origin, status, length and SHA-256. Cleanup retries only marked unlinked objects. Do not bulk delete stale uploads or replace historical objects without recovery proof.
- Keep FCM credentials, database URI, JWT and S3 secrets outside source, mobile builds and logs. Firebase client configuration is distinct from Admin credentials. Review service-account permissions, log retention, trace redaction and private object policies before enabling any production traffic.
- Android uses SecureStore for credentials. Caches and pending work are scoped by API origin and verified account. AsyncStorage is not encrypted storage. Sync pending work on the original host before switching origin. Never transfer queues between users.
- Rate limits, aggregate file bounds, no-store responses and structured logging reduce exposure. Requests under one public IP share limits. A denial test is not proof of production resistance. See [test evidence](PRODUCTION_TEST_REPORT.md) and [rollback](ROLLBACK_PLAN.md).

Validate existing retry-key, ledger, deduplication and ownership indexes read-only before rollout. Do not run seeds or index scripts against real data. Restore rehearsal and separate approval precede any change affecting records.
