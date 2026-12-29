# WorkOS on Cloudflare

**Local implementation only.** The migration branch keeps the existing Express 4.22.3 API, Mongoose 9.13.7 models, MongoDB driver 7.9.1, role checks, transaction logic and Expo screens. The Node server remains usable independently. No Render service is needed by the Worker bundle.

## Data path

1. Android requires one pinned HTTPS Worker origin. REST uses /api/v1 and native WSS uses /realtime. The hostname is reserved in code as a candidate. Ownership and reachability must be verified before release. Development retains the original Socket.IO client for a local Node server.
2. The Worker rejects HTTP, disallowed origins, unsupported paths, unexpected WebSocket query parameters and oversized bodies. An IP-derived Budget Durable Object counts API, login, refresh and realtime requests separately. HMAC names avoid storing raw IPs. SQLite counters persist across requests and expire by alarm. Office networks share these limits. The application trusts only forwarding headers reconstructed at ingress.
3. One of two WorkOS Durable Objects receives the request. The [Node HTTP adapter](https://developers.cloudflare.com/workers/runtime-apis/nodejs/http/) dispatches to createApp on a virtual port. The edge build substitutes database, Mongoose model binding, realtime, rate-limit and push modules. The Express route tree is shared. Node timers, Socket.IO server and Firebase Admin SDK are excluded from the edge bundle.
4. Each shard opens one lazy Mongoose connection with a pool cap of three, zero minimum, TLS in production, bounded waits and no auto-index or collection creation. The cap is per server and excludes driver monitoring sockets. Model proxies resolve the current connection via AsyncLocalStorage. The replica-set hello check precedes routing. Failed initial connections clear the pending promise. A disconnected pool is discarded and the next request can reconnect. Transactions run on the same connection. The existing database remains varunvj151_db_user. There is no data copy or schema migration.
5. Cloudflare [documents MongoDB and Mongoose support](https://developers.cloudflare.com/workers/databases/third-party-integrations/mongodb/) and recommends keeping reusable connections inside a Durable Object. The two shards bound connection growth and share no I/O handles. Local replica-set operation passed. Atlas TLS, SRV resolution, failover, sockets under load and a restricted egress route remain unverified. See [security gates](PRODUCTION_SECURITY.md).

## Realtime and recovery

The first WSS frame carries a short-lived access token. Handshake state expires after ten seconds. A server-derived attachment holds only identity, role, session, token version and expiry for [hibernation](https://developers.cloudflare.com/durable-objects/best-practices/websockets/). The server accepts no room selection. It rechecks the account, session, role and applicable resource access before delivery. Private events use server-selected recipient IDs. Revocation fans out to both shards. An alarm closes expired sessions.

An event envelope carries event, payload and nonce. Delivery to the other shard uses private RPC under waitUntil. The mobile transport deduplicates recent nonces, retries with backoff, refreshes on authentication expiry and emits sync:required to reload the current account's authoritative data. Realtime delivery is best effort. Missed frames during disconnect are not replayed. Durable inbox and task state remain in MongoDB. This protocol is distinct from Socket.IO.

## Scheduled work and files

One UTC trigger calls WorkOS.jobs every 15 minutes. Due-soon, overdue, milestone and failed upload cleanup sweeps run each tick. At minute zero recurrence also runs. The Node scheduler uses the same functions. MongoDB job_leases claims expire after five minutes. Success, failures and retry state are recorded. Recurrence advances in a transaction and reminders use recipient-specific deduplication keys. Failures are retried on subsequent due ticks. A missed hourly occurrence catches up from nextRunAt in bounded batches. No artificial keepalive or paid queue is needed. Long-running sweeps exceeding the lease and large fan-outs still need hosted tests.

Storage retains the existing private Supabase S3 implementation. Worker production validation excludes local storage. A single request is capped at 9 MiB for multipart including overhead and 1 MiB otherwise. Each file remains limited to 8 MiB. Send larger batches as individual uploads. R2 was not enabled. File bytes never enter Durable Object persistence.

FCM HTTP v1 uses Web Crypto for a short-lived service-account assertion and exchanges it for an OAuth bearer token. The server checks active sessions and preferences, uses generic push copy and sends navigation data. Explicit UNREGISTERED responses deactivate only matching recipient sessions. Other failures preserve the inbox record. Provider acceptance, taps and physical delivery require a live test.
