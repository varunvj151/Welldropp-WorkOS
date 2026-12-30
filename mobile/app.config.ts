import type { ConfigContext, ExpoConfig } from 'expo/config';
import fs from 'fs';
import path from 'path';

const googleServicesPath = path.resolve(__dirname, 'google-services.json');
const hasGoogleServices = fs.existsSync(googleServicesPath);

const release = process.env.NODE_ENV === 'production' || process.env.EAS_BUILD_PROFILE === 'production';
if (release) {
  require('./endpoints').validateEndpoints(process.env.EXPO_PUBLIC_API_URL, process.env.EXPO_PUBLIC_SOCKET_URL);
  if (!hasGoogleServices || !JSON.parse(fs.readFileSync(googleServicesPath, 'utf8')).client?.some(
    (c: any) => c.client_info?.android_client_info?.package_name === 'com.welldropp.workos'
  )) throw new Error('Matching Firebase Android configuration required');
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
      projectId: process.env.EXPO_PUBLIC_EAS_PROJECT_ID || '',
    },
  },
});
