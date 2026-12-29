# WellDropp WorkOS

Internal Workforce, Project, R&D, Computer Vision & Real-Time Operations Platform for **Welldropp**.

Two strictly server-enforced roles: **`ADMIN`** and **`WORKER`**. No public registration.

## Architecture

- **`mobile/`** — React Native + Expo SDK 58 + TypeScript + Expo Router Android app featuring a selective **Apple Liquid Glass-inspired design system** (light & dark themes, `#F4F6FA` / `#101522` / `#5678E8` / `#8A75E8`).
- **`backend/`** — Node.js + Express + TypeScript modular monolith, MongoDB Atlas / Mongoose (compound indexes, atomic transactions, immutable `score_ledger`), Socket.IO authenticated real-time engine, Firebase Admin SDK (FCM HTTP v1 push), S3-compatible object storage (explicit local development option), scheduled jobs.
- **`docs/`** — [API.md](docs/API.md), [FIREBASE_SETUP.md](docs/FIREBASE_SETUP.md), [DEPLOYMENT.md](docs/DEPLOYMENT.md), [TEST_REPORT.md](docs/TEST_REPORT.md).
- **`build/output/`** — Output directory for built Android APKs.

## Local development and verification

Use Node 24 and npm. Run npm ci in backend and mobile separately. Environment examples list names only. Configure a disposable local MongoDB replica set, explicitly isolated database and local development storage. Supply local development secrets privately. Never use live data or a cloud URI for seed or tests. Use the root scripts backend:dev and mobile:start with the development environment configured. Use an Android development build for native features.

From the root, run npm run typecheck, npm run backend:build and npm test. See [test evidence](docs/TEST_REPORT.md) for MongoDB binary setup and the optional local load harness. No index or seed command is needed to run tests.

## Release status

A release is gated on [deployment prerequisites](docs/DEPLOYMENT_READINESS.md). Review the [architecture](docs/FINAL_ARCHITECTURE.md), [security matrix](docs/SECURITY_TEST_REPORT.md) and [remediation log](docs/REMEDIATION_REPORT.md). Keep cloud changes, APK signing, distribution and Git pushes separate from local verification.
