# Deployment & Android APK Build Guide

## 1. MongoDB Atlas Setup
1. Create a MongoDB Atlas cluster (M0 free tier for staging, M10+ replica set for production).
2. Create a database user with `readWrite` on `welldropp_workos`.
3. Configure Network Access allowlist (or VPC peering for production backend).
4. Set `MONGODB_URI` and `MONGODB_DB_NAME=welldropp_workos` in `backend/.env`.
5. Run index synchronization:
   ```bash
   cd backend && npm run indexes
   ```
   MongoDB Atlas replica sets automatically enable multi-document transactions for atomic task approval & immutable score ledger writes.

## 2. External Object Storage (S3 / Cloudflare R2 / Backblaze B2)
Set in `backend/.env`:
```env
STORAGE_PROVIDER=s3
S3_ENDPOINT=https://<account-id>.r2.cloudflarestorage.com   # Leave empty for AWS S3
S3_REGION=auto
S3_BUCKET=welldropp-workos-files
S3_ACCESS_KEY_ID=<your-key>
S3_SECRET_ACCESS_KEY=<your-secret>
S3_PUBLIC_URL=https://files.welldropp.com
```
When `STORAGE_PROVIDER=local` (dev/test only), files write safely to `backend/uploads/`.

## 3. Backend Deployment
- Target Node.js 20+ behind HTTPS reverse proxy (Render, Railway, Fly.io, AWS ECS, or VPS + Nginx + Let's Encrypt).
- Build & start:
  ```bash
  cd backend
  npm ci
  npm run build
  npm start
  ```
- Probe `GET /health` for database, FCM, and storage readiness.
- Never commit `.env` or Firebase service account JSON.

## 4. Android APK Build (Local Gradle — Windows)
Prerequisites: JDK 21 (Temurin), Android SDK (`ANDROID_HOME`).
```powershell
$env:JAVA_HOME = "C:\Program Files\Eclipse Adoptium\jdk-21.0.11.10-hotspot"
$env:ANDROID_HOME = "$env:LOCALAPPDATA\Android\Sdk"

cd mobile
npm install
npx expo prebuild --platform android --clean
cd android
.\gradlew.bat assembleRelease   # Or assembleDebug for local testing without release keystore
```

### Signed Release Keystore (Never Commit)
Generate once outside the repo:
```powershell
keytool -genkeypair -v -storetype PKCS12 -keystore welldropp-release.keystore -alias welldropp -keyalg RSA -keysize 2048 -validity 10000
```
Configure `MYAPP_UPLOAD_STORE_FILE`, `MYAPP_UPLOAD_KEY_ALIAS`, `MYAPP_UPLOAD_STORE_PASSWORD`, and `MYAPP_UPLOAD_KEY_PASSWORD` via CI secrets or local `~/.gradle/gradle.properties`.

### EAS Build Alternative
```powershell
npx eas build --platform android --profile production
```
