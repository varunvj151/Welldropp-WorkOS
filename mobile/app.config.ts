import type { ConfigContext, ExpoConfig } from 'expo/config';
import fs from 'fs';
import path from 'path';

const googleServicesPath = path.resolve(__dirname, 'google-services.json');
const hasGoogleServices = fs.existsSync(googleServicesPath);

const easProjectId = (process.env.EXPO_PUBLIC_EAS_PROJECT_ID || '').trim();
if (
  easProjectId &&
  !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(easProjectId)
) {
  throw new Error('EXPO_PUBLIC_EAS_PROJECT_ID must be a valid EAS project UUID');
}

const release = process.env.NODE_ENV === 'production' || process.env.EAS_BUILD_PROFILE === 'production';
const otaExport = process.env.WORKOS_OTA_EXPORT === 'true';
if (release) {
  require('./endpoints').validateEndpoints(process.env.EXPO_PUBLIC_API_URL, process.env.EXPO_PUBLIC_SOCKET_URL);
  if (
    !otaExport &&
    (!hasGoogleServices || !JSON.parse(fs.readFileSync(googleServicesPath, 'utf8')).client?.some(
      (c: any) => c.client_info?.android_client_info?.package_name === 'com.welldropp.workos'
    ))
  ) throw new Error('Matching Firebase Android configuration required');
}

export default ({ config }: ConfigContext): ExpoConfig => ({
  ...config,
  name: 'WellDropp WorkOS',
  slug: 'welldropp-workos',
  version: '1.0.1',
  orientation: 'portrait',
  scheme: 'welldroppworkos',
  userInterfaceStyle: 'automatic',
  icon: './assets/icon.png',
  // Fingerprint hashes native code, plugins, SDK version and native deps so
  // incompatible native changes are never delivered over OTA to an existing APK.
  runtimeVersion: {
    policy: 'fingerprint',
  },
  updates: {
    enabled: Boolean(easProjectId),
    checkAutomatically: 'ON_LOAD',
    fallbackToCacheTimeout: 0,
    ...(easProjectId ? { url: `https://u.expo.dev/${easProjectId}` } : {}),
  },
  android: {
    package: 'com.welldropp.workos',
    versionCode: 2,
    blockedPermissions: [
      'android.permission.SYSTEM_ALERT_WINDOW',
      'android.permission.READ_EXTERNAL_STORAGE',
      'android.permission.WRITE_EXTERNAL_STORAGE',
    ],
    allowBackup: false,
    adaptiveIcon: {
      foregroundImage: './assets/adaptive-icon.png',
      backgroundColor: '#1B264F',
    },
    ...(hasGoogleServices ? { googleServicesFile: './google-services.json' } : {}),
    permissions: [
      'INTERNET',
      'ACCESS_NETWORK_STATE',
      'VIBRATE',
      'RECEIVE_BOOT_COMPLETED',
      'POST_NOTIFICATIONS',
      'WAKE_LOCK',
    ],
    softwareKeyboardLayoutMode: 'resize',
  },
  ios: {
    supportsTablet: false,
    bundleIdentifier: 'com.welldropp.workos',
  },
  plugins: [
    'expo-router',
    './plugins/secureAndroid',
    'expo-secure-store',
    [
      'expo-notifications',
      {
        icon: './assets/notification-icon.png',
        color: '#5678E8',
        defaultChannel: 'workos_default',
        enableBackgroundRemoteNotifications: true,
      },
    ],
    [
      'expo-splash-screen',
      {
        image: './assets/splash-icon.png',
        imageWidth: 180,
        resizeMode: 'contain',
        backgroundColor: '#101522',
      },
    ],
    [
      'expo-image-picker',
      {
        photosPermission: 'WellDropp WorkOS accesses photos so you can attach work evidence to tasks.',
        cameraPermission: false,
        microphonePermission: false,
      },
    ],
  ],
  experiments: {
    typedRoutes: false,
  },
  extra: {
    apiUrl: process.env.EXPO_PUBLIC_API_URL,
    socketUrl: process.env.EXPO_PUBLIC_SOCKET_URL,
    fcmConfigured: hasGoogleServices,
    eas: {
      projectId: easProjectId,
    },
  },
});
