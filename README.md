# WellDropp WorkOS

Internal Workforce, Project, R&D, Computer Vision & Real-Time Operations Platform for **Welldropp**.

Two strictly server-enforced roles: **`ADMIN`** and **`WORKER`**. No public registration.

## Architecture

- **`mobile/`** — React Native + Expo SDK 58 + TypeScript + Expo Router Android app featuring a selective **Apple Liquid Glass-inspired design system** (light & dark themes, `#F4F6FA` / `#101522` / `#5678E8` / `#8A75E8`).
- **`backend/`** — Node.js + Express + TypeScript modular monolith, MongoDB Atlas / Mongoose (25 collections, compound indexes, atomic transactions, immutable `score_ledger`), Socket.IO authenticated real-time engine, Firebase Admin SDK (FCM HTTP v1 push), S3-compatible object storage (with dev local fallback), scheduled jobs.
- **`docs/`** — [API.md](docs/API.md), [FIREBASE_SETUP.md](docs/FIREBASE_SETUP.md), [DEPLOYMENT.md](docs/DEPLOYMENT.md), [TEST_REPORT.md](docs/TEST_REPORT.md).
- **`build/output/`** — Output directory for built Android APKs.

## Quick Start

### 1. Backend
```powershell
cd backend
copy .env.example .env
# Edit .env with your MongoDB Atlas MONGODB_URI and strong JWT secrets
npm install
npm run indexes
npm run seed   # Optional dev/staging seed — prints generated one-time passwords
npm run dev
```

### 2. Mobile
```powershell
cd mobile
copy .env.example .env
# Set EXPO_PUBLIC_API_URL to your backend (10.0.2.2:5000 for emulator, LAN IP or HTTPS domain for physical phone)
# Optional for real FCM push: drop google-services.json into mobile/
npm install
npx expo prebuild --platform android
npm run android
```

### 3. Tests & Typecheck
```powershell
cd backend
npm run typecheck
npm test

cd ..\mobile
npm run typecheck
npm test
```

## Required External Credentials for Production

| Service | Variable / File | Notes |
|---|---|---|
| MongoDB Atlas | `backend/.env` → `MONGODB_URI` | Replica set enables multi-doc transactions |
| JWT Secrets | `JWT_ACCESS_SECRET`, `JWT_REFRESH_SECRET` | Distinct 64-byte random values |
| Firebase FCM (Backend) | `FIREBASE_SERVICE_ACCOUNT_PATH` or inline vars | See [docs/FIREBASE_SETUP.md](docs/FIREBASE_SETUP.md) |
| Firebase FCM (Android) | `mobile/google-services.json` | Package `com.welldropp.workos` |
| Object Storage | `STORAGE_PROVIDER=s3` + `S3_*` vars | AWS S3, Cloudflare R2, or Backblaze B2 |
| Android Signing | Release keystore (never commit) | See [docs/DEPLOYMENT.md](docs/DEPLOYMENT.md) |
