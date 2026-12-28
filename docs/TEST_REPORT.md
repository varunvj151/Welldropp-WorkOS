# WellDropp WorkOS — Test & Verification Report

Date: 2026-12-27

## Verified Automated Results

| Check | Command | Result | Evidence |
|---|---|---|---|
| Backend TypeScript build | `npx tsc -p tsconfig.json` | **PASS** (0 errors) | Emitted `backend/dist/` across all 25 typed Mongoose models & 16 modules |
| Backend Core Unit Tests | `npx vitest run tests/unit.test.ts` | **PASS** (4/4) | Quality factor math (`1.10/1.00/0.80/0.00`), 6 leaderboard period windows, CSV formula-injection escaping, bcrypt hashing & JWT access/refresh isolation |
| Mobile TypeScript check | `npx tsc --noEmit` | **PASS** (0 errors) | Verified against exact Expo SDK 58 bundled versions (`react-native@0.88.2`, `reanimated@4.7.1`, `worklets@0.13.3`) |
| Mobile Unit Tests | `npx jest --passWithNoTests` | **PASS** (4/4) | `src/__tests__/format.test.ts` passed (`humanize`, tones, overdue leave/blocked guard, date safety) |
| Android Native Prebuild | `npx expo prebuild --platform android --no-install` | **PASS** | Package `com.welldropp.workos`, `POST_NOTIFICATIONS`, FCM channel/color/icon metadata, adaptive icons |
| Android Release APK Build | `.\gradlew.bat assembleRelease --no-daemon` | **PASS** (670 tasks) | R8 minify + Hermes bytecode + native libs (`arm64-v8a`, `armeabi-v7a`, `x86_64`) |
| APK Manifest Verification | `aapt2.exe dump badging WellDropp-WorkOS-v1.0.0.apk` | **PASS** | `com.welldropp.workos` v1.0.0, `minSdk=24`, `targetSdk=36`, `POST_NOTIFICATIONS`, `MainActivity` |
| APK Signature Verification | `apksigner.bat verify --print-certs` | **PASS** (Debug keystore) | Valid APK signature (`Android Debug` — replace with production release keystore prior to public/MDM rollout) |

### APK Artifact Details
- **Path**: `C:\projects\WellDropp WorkOS\build\output\WellDropp-WorkOS-v1.0.0.apk`
- **Size**: `75.5 MB` (`79,171,133` bytes)
- **SHA-256**: `6C954DD50C6BB89CC2F76BCF5691814F661E36E86D30D1BC5D8D846DE77A92EF`

## Not Yet Verified (Pending Credentials / Hardware)

1. **Backend MongoDB Integration Suite** (`backend/tests/workos.test.ts`):
   - Covers Admin/Worker login, invalid credentials, no public registration, refresh rotation, employee creation & no password leak, mandatory first-login password gate, RBAC blocking Worker from Admin endpoints, IDOR protection between workers, worker blocked from `COMPLETED` / self-approval, submission idempotency replay, revision workflow, atomic approval scoring, duplicate score prevention, immutable `score_ledger` guard, period-specific vs lifetime leaderboard math, FCM token registration & notification deduplication, Research Lab/VisionLab CRUD, CSV export, and employee deactivation instant revocation.
   - **Status**: Written and typechecked, **not yet executed** because `mongodb-memory-server` attempted to download a 628 MB Windows binary over a slow connection, Docker Desktop daemon was not running, and no `TEST_MONGODB_URI` / `MONGODB_URI` was supplied.
   - **How to run**: Set `TEST_MONGODB_URI` to a dedicated MongoDB Atlas test database (or allow `mongodb-memory-server` download to complete) and execute `cd backend && npm test`.

2. **Real-Device Android APK Launch & FCM Push Verification**:
   - No physical Android device or emulator was attached (`adb devices` returned empty).
   - `mobile/google-services.json` and backend Firebase Admin credentials (`FIREBASE_SERVICE_ACCOUNT_PATH` or inline vars) are not yet supplied.
   - **Do not treat FCM push notifications as verified** until tested on a physical Android device with `google-services.json` bundled and backend Firebase Admin credentials configured (foreground banner/pop-up, background system/heads-up tray notification, and terminated-app tap deep-linking).

3. **Known Limitations**:
   - Local APK is **debug-signed** (not production-keystore-signed) until a private signing keystore is configured.
   - File uploads default to local disk (`backend/uploads/`) when S3/R2 env vars are unset.
   - VisionLab records external GPU training run metadata only (does not orchestrate GPU training workloads).
   - Android OEM battery savers and user notification settings can suppress heads-up pop-up display even on `MAX`/`HIGH` importance channels.
   - On Windows, CMake requires short `buildStagingDirectory` (`C:/wdcxx/${proj.name}`) and `-DCMAKE_OBJECT_PATH_MAX=120` (configured in `mobile/android/`) due to Windows' 260-char path limit.
