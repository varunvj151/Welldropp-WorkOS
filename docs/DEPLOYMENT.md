# Deployment scope

No deployment was performed. [Deployment readiness](DEPLOYMENT_READINESS.md) is the current checklist. Use the [architecture](FINAL_ARCHITECTURE.md) and [provider terms](FREE_INFRASTRUCTURE.md) to review feasibility before authorizing a synthetic pilot. The application requires one Node service for HTTP, sockets and scheduled recovery, a transactional MongoDB replica set, private object storage and native Android messaging.

The Render blueprint describes a native Node service with manual deployment. The root Dockerfile offers a portable alternative for the same service. Do not run the demo seed, synchronize indexes destructively, expose uploads, link billing, enable automated releases or use a debug-signed build. A rollback must preserve current data, pending operations and object mappings. Do not restore an old client that follows external attachment destinations.
