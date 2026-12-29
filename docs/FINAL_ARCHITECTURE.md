# WorkOS architecture decision · 29 December 2026

**Target for a controlled pilot only.** Keep the existing modular Node service. Do not provision until billing safeguards, security checks, device tests and owner approvals are in place. See the [provider comparison](FREE_INFRASTRUCTURE.md) and [deployment gates](DEPLOYMENT_READINESS.md).

```mermaid
flowchart LR
  A[Expo Android] -->|HTTPS bearer| B[Render Free · Express]
  A <-->|WSS| C[Socket.IO]
  B --- C
  B -->|TLS| D[(Atlas Free)]
  B -->|private PUT and signed GET| E[Supabase Storage]
  B -->|Admin SDK| F[FCM Spark]
  F -->|wake and notify| A
  J[node-cron in same process] <-->|claim and recover| D
  J --> B
  G[Local Gradle signing] --> H[Private release repository]
  H -->|authenticated manual install| A
```

### Contracts

1. The client authenticates against a single origin. Store rotating credentials in Android SecureStore. Validate JWT signature, algorithm, expiry, issuer, audience, type and session state. A temporary password restricts the account until changed. Revoke invalid sessions, retain credentials across transient network errors and serialize refresh.
2. Load the current role and active state from MongoDB. Check membership or assignment at the resource on reads and writes. Do not use screen visibility as a permission. Scope pending work and caches to the authenticated account and API. Replay with stable request IDs after reauthentication.
3. Keep the database **varunvj151_db_user**. Use the existing bounded Mongoose pool with 2 minimum and 20 maximum per server. Use transactions for submission, review, scoring and recurrence. The task is the unit of review because the existing review decides the task and awards all assignees. Permit one pending submission per task and allow resubmission after rejection or revision. Preserve historical records. Flag pre-existing duplicate pending submissions for manual resolution.
4. Accept bounded multipart uploads through Express. Validate content, assign an opaque reference, bind uploader and stored metadata, and link only after authorization. Recheck access for downloads. Use a short-lived private capability with no application bearer on object requests. Never fetch a user-selected URL. Keep failed cleanup discoverable for reconciliation.
5. Authenticate Socket.IO with the current access token. Join server-selected rooms, restrict task and announcement fan-out, invalidate stale sessions and reload missed state on reconnect. A single process avoids a distributed room adapter. Add shared revocation and room coordination before scaling out.
6. Persist inbox notifications with unique deduplication keys. Register native device tokens, handle rotation and revoke stale tokens. Firebase Admin sends Android notifications using a server identity. Delivery and taps require device proof. Database deduplication cannot guarantee exactly-once delivery by an external network.
7. Treat cron as a trigger while awake. Recover due work on startup and database recovery. Bound batches, coordinate with MongoDB leases and commit occurrence creation with cursor advancement. Late reminders are possible. Never ping to prevent sleep.
8. Separate liveness from readiness. Back off connection failures, bound retries, redact diagnostics, reject invalid production settings and avoid writing to ephemeral disk. Retain unsynchronized work when dependencies fail. No automatic paid failover.

### Capacity and failure boundaries

| Service | Selection, limits and controls |
|---|---|
| [Render Free](https://render.com/docs/free) | Single HTTPS and [WSS](https://render.com/docs/websocket) process, [512 MB and 0.1 CPU](https://render.com/docs/compute-plans). 750 workspace hours/month, [5 GB outbound](https://render.com/docs/outbound-bandwidth), [500 build minutes](https://render.com/docs/build-pipeline). After 15 idle minutes allow about one minute to wake. WebSockets can disconnect. No disk or continuous cron. Use [host secrets](https://render.com/docs/configure-environment-variables), [health checks](https://render.com/docs/health-checks) and a card-free workspace. Excess traffic can suspend it. Provider discourages production use. |
| [Atlas Free](https://www.mongodb.com/docs/atlas/reference/free-shared-limitations/) | Three nodes, 0.5 GB including indexes, 500 connections, 100 ops/s, rolling seven-day 10 GB in and 10 GB out. No rolling index builds. Backups in private preview only. Restrict Atlas network access to approved egress ranges. Rehearse separate encrypted export and restore. A small workforce can still exceed throughput during mass refresh. |
| [Supabase Free](https://supabase.com/pricing) | Private [S3 API](https://supabase.com/docs/guides/storage/s3/compatibility), [server-only credentials](https://supabase.com/docs/guides/storage/s3/authentication), 1 GB storage, 5 GB egress and separate 5 GB cached per cycle, [50 MB object upload ceiling](https://supabase.com/docs/guides/storage/uploads/file-limits). Downloads consume egress. Quota restrictions and [pause after low activity](https://supabase.com/docs/guides/platform/free-project-pausing) can make evidence unavailable. Do not enable billing. |
| [FCM](https://firebase.google.com/docs/projects/billing/firebase-pricing-plans) | Spark messaging needs no billing. HTTP v1 [default quota](https://firebase.google.com/docs/cloud-messaging/throttling-and-quotas) is 600,000 messages/minute/project. No dependency on billable Firebase Storage or Functions. |
| [GitHub](https://docs.github.com/en/billing/concepts/product-billing/github-actions) | Free standard public runners. Private Free includes $12 compute equivalent to 2,000 standard Linux x64 minutes, 500 MB artifact storage, 10 GB cache. [20 concurrent standard jobs including up to 5 macOS, six hours per hosted job](https://docs.github.com/en/actions/reference/limits). Prefer local checks and signing, allow only zero-overage CI. No public artifacts. Use an organization-private [release](https://docs.github.com/en/repositories/releasing-projects-on-github/about-releases) with read access, under 2 GiB per asset, or approved authenticated manual delivery. Firebase App Distribution is a temporary testing option. |

No verified permanently available free alternative satisfies the full server requirement. [Koyeb](https://www.koyeb.com/docs/reference/instances) sleeps and lacks free persistent volumes, [Northflank](https://northflank.com/pricing) requires payment details, and [Workers](https://developers.cloudflare.com/workers/platform/limits/) has no persistent Node process and only 10 ms free CPU. Keep the Docker image portable. Before changing hosts recheck outbound IPs, database latency, TLS and socket reconnect. Copy private objects with digest verification before switching S3 endpoints. Monitor pool waits, p95 latency, memory, object bytes, fan-out and backlog. Pause intake before capacity exhaustion. No employee cap, uptime promise or automatic upgrade.

### Evidence and recovery sequence

```mermaid
sequenceDiagram
  participant App
  participant API
  participant DB as Atlas
  participant Store as Private bucket
  App->>API: Authorized multipart upload
  API->>DB: Reserve object and owner
  API->>Store: PUT by generated key
  alt Stored
    API->>DB: Mark ready
    API-->>App: Opaque download path
    App->>API: Submit with stable key
    API->>DB: Transaction checks assignment, binds files and records review
  else Failure
    API->>DB: Flag incomplete writes
    API->>Store: Retry cleanup of unlinked objects
  end
  App->>API: Request opaque path
  API->>DB: Recheck owner or task access and reference
  API->>Store: Server-only signed GET
  Store-->>API: Bytes
  API-->>App: Verify size and digest then send private response
```

The bucket must reject anonymous access. Configuration validation cannot establish its ACL. The application accepts a private file reference only through the upload registry. A failed write or interruption may require operator reconciliation if MongoDB also goes down. Never infer authority from a legacy URL. New regular metadata links have no authenticated downloader. A signed capability lasts 60 seconds and never goes to the mobile client.
