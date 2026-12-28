# Firebase Cloud Messaging (FCM) Setup Guide

WellDropp WorkOS uses **real native Firebase Cloud Messaging (FCM HTTP v1)** for Android foreground, background, and terminated-app push notifications.

It does **not** substitute local notifications for remote push.

## Android Notification Channels Configured

| Channel ID | Name | Importance | Use |
|---|---|---|---|
| `workos_urgent` | Urgent Alerts & Blockers | `MAX` (heads-up eligible) | Blockers, overdue tasks, rejections, extension requests |
| `workos_approvals` | Approvals & Points | `HIGH` | Task approvals, revisions, score awards |
| `workos_tasks` | Task Assignments & Updates | `HIGH` | New tasks, reassignments, comments, reminders |
| `workos_announcements` | Company Announcements | `DEFAULT` | Company broadcasts |
| `workos_default` | General WorkOS Updates | `DEFAULT` | Fallback |

> Note: Android users, OEM battery savers, and system settings control whether heads-up pop-ups appear on any individual device.

## Exact Configuration Values You Must Supply

### Step 1: Create Firebase Project & Android App
1. Open the Firebase Console → **Add project** (e.g., `welldropp-workos`).
2. Add an **Android app** with exact package name:
   ```
   com.welldropp.workos
   ```
3. Download **`google-services.json`** and place it at:
   ```
   mobile/google-services.json
   ```
   (`mobile/app.config.ts` automatically detects this file and binds it into the native Android Gradle build. It is git-ignored so secrets are never committed.)

### Step 2: Configure Backend Firebase Admin SDK
1. Firebase Console → **Project Settings** → **Service accounts** → **Generate new private key**.
2. Save the JSON outside git control (e.g., `backend/firebase-service-account.json`, which is git-ignored).
3. Configure `backend/.env` using **either**:
   - **Option A (file path)**:
     ```env
     FIREBASE_SERVICE_ACCOUNT_PATH=./firebase-service-account.json
     ```
   - **Option B (inline env vars — best for cloud hosting)**:
     ```env
     FIREBASE_PROJECT_ID=your-project-id
     FIREBASE_CLIENT_EMAIL=firebase-adminsdk-xxxx@your-project-id.iam.gserviceaccount.com
     FIREBASE_PRIVATE_KEY="-----BEGIN PRIVATE KEY-----\n...\n-----END PRIVATE KEY-----\n"
     ```

### Step 3: Rebuild Native Android APK
After adding `mobile/google-services.json`, regenerate the native Android project and rebuild the APK so the `google-services` Gradle plugin compiles the Firebase resource values:
```powershell
cd mobile
npx expo prebuild --platform android --clean
cd android
.\gradlew.bat assembleRelease
```

### Step 4: Verify On a Real Android Device
1. Install the APK on a physical Android phone (Android 13+ will prompt for `POST_NOTIFICATIONS` permission).
2. Sign in as a `WORKER` — the app automatically obtains the native FCM token via `Notifications.getDevicePushTokenAsync()` and calls `POST /api/v1/notifications/device-tokens`.
3. Verify via `GET /api/v1/notifications/status` that `fcmConfigured: true` and `activeDevices >= 1`.
4. Test all 3 states from an `ADMIN` account (e.g., assign a `HIGH` priority task or broadcast an `URGENT` announcement):
   - **Foreground**: Liquid Glass banner + urgent pop-up modal + badge update.
   - **Background**: Android system tray / heads-up notification; tap opens exact task/project.
   - **Terminated (swiped closed)**: FCM wakes device notification; tap launches app and deep-links to exact task after auth restore.
