import { session } from './session';
import Constants from 'expo-constants';
import * as Device from 'expo-device';
import * as Notifications from 'expo-notifications';
import { Platform } from 'react-native';
import { apiRequest } from './api';
import { saveStoredPushToken } from './authStorage';

export const CHANNELS = {
  URGENT: 'workos_urgent',
  TASKS: 'workos_tasks',
  APPROVALS: 'workos_approvals',
  ANNOUNCEMENTS: 'workos_announcements',
  DEFAULT: 'workos_default',
} as const;

if (Platform.OS !== 'web') {
  // Foreground behavior: let our custom Liquid Glass banner handle presentation while permitting sound & badge updates.
  Notifications.setNotificationHandler({
    handleNotification: async (notification) => {
      const isHigh = notification.request.content.data?.priority === 'HIGH';
      return {
        shouldShowBanner: true,
        shouldShowList: true,
        shouldPlaySound: true,
        shouldSetBadge: true,
        priority: isHigh
          ? Notifications.AndroidNotificationPriority.MAX
          : Notifications.AndroidNotificationPriority.DEFAULT,
      };
    },
  });
}

export async function configureAndroidChannels(): Promise<void> {
  if (Platform.OS !== 'android') return;

  await Promise.all([
    Notifications.setNotificationChannelAsync(CHANNELS.URGENT, {
      name: 'Urgent Alerts & Blockers',
      description: 'High-importance heads-up notifications for blockers, overdue tasks, and urgent approvals.',
      importance: Notifications.AndroidImportance.MAX,
      vibrationPattern: [0, 250, 150, 250],
      lightColor: '#DF5A61',
      enableVibrate: true,
      showBadge: true,
      lockscreenVisibility: Notifications.AndroidNotificationVisibility.PUBLIC,
    }),
    Notifications.setNotificationChannelAsync(CHANNELS.APPROVALS, {
      name: 'Approvals & Points',
      description: 'Task reviews, revision requests, and score awards.',
      importance: Notifications.AndroidImportance.HIGH,
      vibrationPattern: [0, 200, 100, 200],
      lightColor: '#26A269',
      enableVibrate: true,
      showBadge: true,
    }),
    Notifications.setNotificationChannelAsync(CHANNELS.TASKS, {
      name: 'Task Assignments & Updates',
      description: 'New tasks, reassignments, comments, and deadline reminders.',
      importance: Notifications.AndroidImportance.HIGH,
      lightColor: '#5678E8',
      enableVibrate: true,
      showBadge: true,
    }),
    Notifications.setNotificationChannelAsync(CHANNELS.ANNOUNCEMENTS, {
      name: 'Company Announcements',
      description: 'Broadcast updates from Welldropp leadership.',
      importance: Notifications.AndroidImportance.DEFAULT,
      lightColor: '#8A75E8',
      showBadge: true,
    }),
    Notifications.setNotificationChannelAsync(CHANNELS.DEFAULT, {
      name: 'General WorkOS Updates',
      importance: Notifications.AndroidImportance.DEFAULT,
      lightColor: '#5678E8',
      showBadge: true,
    }),
  ]);
}

/**
 * Requests Android 13+ POST_NOTIFICATIONS permission, obtains the native FCM
 * device push token (requires google-services.json for real FCM), and registers
 * it securely on the WellDropp WorkOS backend.
 */
export async function registerForPushNotificationsAsync(updatedToken?: string): Promise<string | null> {
  const owner = session();
  if (Platform.OS === 'web') return null;
  try {
    await configureAndroidChannels();

    const { status: existingStatus } = await Notifications.getPermissionsAsync();
    let finalStatus = existingStatus;
    if (existingStatus !== 'granted') {
      const { status } = await Notifications.requestPermissionsAsync();
      finalStatus = status;
    }
    if (finalStatus !== 'granted') {
      return null;
    }

    if (!Device.isDevice && Platform.OS !== 'android') {
      return null;
    }

    // Native FCM registration token (direct Firebase Cloud Messaging HTTP v1)
    let token: string | null = null;
    let tokenType: 'fcm' | 'expo' = 'fcm';

    try {
      const deviceToken = updatedToken ? { data: updatedToken } : await Notifications.getDevicePushTokenAsync();
      if (deviceToken?.data && typeof deviceToken.data === 'string') {
        token = deviceToken.data;
        tokenType = 'fcm';
      }
    } catch {
      // If google-services.json is not yet attached, avoid crashing
      token = null;
    }

    if (token) {
      if (!owner.userId || session() !== owner) return null;
      await apiRequest('/notifications/device-tokens', {
        method: 'POST',
        body: {
          token,
          platform: Platform.OS === 'ios' ? 'ios' : 'android',
          tokenType,
          deviceName: Device.modelName || 'Android Device',
          appVersion: Constants.expoConfig?.version || '1.0.0',
        },
      });
      if (owner === session()) await saveStoredPushToken(token);
    }

    return token;
  } catch {
    return null;
  }
}

export function resolveNotificationRoute(
  data: Record<string, unknown> | undefined,
  role: 'ADMIN' | 'WORKER'
): string | null {
  if (!data) return null;
  if (data.taskId && typeof data.taskId === 'string' && /^[a-f0-9]{24}$/.test(data.taskId)) {
    return `/task/${data.taskId}`;
  }
  if (data.projectId && typeof data.projectId === 'string' && /^[a-f0-9]{24}$/.test(data.projectId)) {
    return `/project/${data.projectId}`;
  }
  if (data.screen === 'announcements') {
    return role === 'ADMIN' ? '/(admin)/announcements' : '/notifications';
  }
  if (data.screen === 'performance') {
    return role === 'ADMIN' ? '/(admin)/performance' : '/(worker)/performance';
  }
  return '/notifications';
}
