import type { ConfigContext, ExpoConfig } from 'expo/config';
import fs from 'fs';
import path from 'path';

const googleServicesPath = path.resolve(__dirname, 'google-services.json');
const hasGoogleServices = fs.existsSync(googleServicesPath);

export default ({ config }: ConfigContext): ExpoConfig => ({
  ...config,
  name: 'WellDropp WorkOS',
  slug: 'welldropp-workos',
  version: '1.0.0',
  orientation: 'portrait',
  scheme: 'welldroppworkos',
  userInterfaceStyle: 'automatic',
  icon: './assets/icon.png',
  android: {
    package: 'com.welldropp.workos',
    versionCode: 1,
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
        cameraPermission: 'WellDropp WorkOS accesses the camera to capture work evidence.',
      },
    ],
  ],
  experiments: {
    typedRoutes: false,
  },
  extra: {
    apiUrl: process.env.EXPO_PUBLIC_API_URL || 'http://10.0.2.2:5000/api/v1',
    socketUrl: process.env.EXPO_PUBLIC_SOCKET_URL || 'http://10.0.2.2:5000',
    fcmConfigured: hasGoogleServices,
    eas: {
      projectId: process.env.EXPO_PUBLIC_EAS_PROJECT_ID || '',
    },
  },
});
