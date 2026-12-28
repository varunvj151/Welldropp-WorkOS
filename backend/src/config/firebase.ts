import { cert, getApps, initializeApp } from 'firebase-admin/app';
import { getMessaging, Messaging } from 'firebase-admin/messaging';
import fs from 'fs';
import path from 'path';
import { env } from './env';
import { logger } from './logger';

let initialized = false;
let fcmEnabled = false;

export function initFirebaseAdmin(): boolean {
  if (initialized) return fcmEnabled;
  initialized = true;

  try {
    if (getApps().length > 0) {
      fcmEnabled = true;
      return true;
    }

    if (env.FIREBASE_SERVICE_ACCOUNT_PATH) {
      const resolved = path.resolve(env.FIREBASE_SERVICE_ACCOUNT_PATH);
      if (fs.existsSync(resolved)) {
        const raw = JSON.parse(fs.readFileSync(resolved, 'utf8'));
        initializeApp({
          credential: cert(raw),
        });
        fcmEnabled = true;
        logger.info('Firebase Admin initialized from service account file');
        return true;
      }
      logger.warn('FIREBASE_SERVICE_ACCOUNT_PATH does not exist', { path: resolved });
    }

    if (env.FIREBASE_PROJECT_ID && env.FIREBASE_CLIENT_EMAIL && env.FIREBASE_PRIVATE_KEY) {
      initializeApp({
        credential: cert({
          projectId: env.FIREBASE_PROJECT_ID,
          clientEmail: env.FIREBASE_CLIENT_EMAIL,
          privateKey: env.FIREBASE_PRIVATE_KEY.replace(/\\n/g, '\n'),
        }),
      });
      fcmEnabled = true;
      logger.info('Firebase Admin initialized from environment variables', {
        projectId: env.FIREBASE_PROJECT_ID,
      });
      return true;
    }

    logger.warn('Firebase Cloud Messaging credentials not configured; push dispatch is in dry-run mode until supplied');
    fcmEnabled = false;
    return false;
  } catch (err) {
    logger.error('Failed to initialize Firebase Admin SDK', {
      error: err instanceof Error ? err.message : String(err),
    });
    fcmEnabled = false;
    return false;
  }
}

export function isFirebaseReady(): boolean {
  return fcmEnabled && getApps().length > 0;
}

export function getFirebaseMessaging(): Messaging | null {
  if (!isFirebaseReady()) return null;
  return getMessaging();
}
