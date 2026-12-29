import { getFirebaseMessaging } from '../../config/firebase';
import { logger } from '../../config/logger';
import { DeviceToken } from '../../models/DeviceToken';
import { INotification, Notification, NotificationType } from '../../models/Notification';
import { INotificationPreferences, User } from '../../models/User';
import { emitToUser } from '../../realtime/socket';

export const NOTIFICATION_CHANNELS = {
  URGENT: 'workos_urgent',
  TASKS: 'workos_tasks',
  APPROVALS: 'workos_approvals',
  ANNOUNCEMENTS: 'workos_announcements',
  DEFAULT: 'workos_default',
} as const;

export interface DispatchNotificationInput {
  userId: string;
  type: NotificationType;
  title: string;
  body: string;
  priority?: 'DEFAULT' | 'HIGH';
  channelId?: string;
  data?: Record<string, string>;
  dedupeKey?: string;
}

function isAllowedByPrefs(type: NotificationType, prefs?: Partial<INotificationPreferences>): {
  pushAllowed: boolean;
  soundEnabled: boolean;
} {
  if (!prefs) return { pushAllowed: true, soundEnabled: true };
  if (prefs.pushEnabled === false) return { pushAllowed: false, soundEnabled: false };

  const soundEnabled = prefs.soundEnabled !== false;
  if (
    ['TASK_ASSIGNED', 'TASK_REASSIGNED', 'TASK_SUBMITTED', 'TASK_BLOCKER', 'MENTION', 'PROJECT_UPDATE', 'MILESTONE_ALERT'].includes(type) &&
    prefs.tasks === false
  ) {
    return { pushAllowed: false, soundEnabled };
  }
  if (['DEADLINE_APPROACHING', 'TASK_OVERDUE', 'EXTENSION_REQUESTED', 'EXTENSION_DECISION'].includes(type) && prefs.deadlines === false) {
    return { pushAllowed: false, soundEnabled };
  }
  if (['TASK_APPROVED', 'TASK_REJECTED', 'TASK_REVISION_REQUIRED', 'POINTS_AWARDED'].includes(type) && prefs.approvals === false) {
    return { pushAllowed: false, soundEnabled };
  }
  if (type === 'ANNOUNCEMENT' && prefs.announcements === false) {
    return { pushAllowed: false, soundEnabled };
  }
  return { pushAllowed: true, soundEnabled };
}

function resolveChannelId(type: NotificationType, priority: 'DEFAULT' | 'HIGH', explicit?: string): string {
  if (explicit) return explicit;
  if (priority === 'HIGH' || ['TASK_BLOCKER', 'TASK_OVERDUE', 'TASK_REJECTED', 'EXTENSION_REQUESTED'].includes(type)) {
    return NOTIFICATION_CHANNELS.URGENT;
  }
  if (['TASK_APPROVED', 'TASK_REVISION_REQUIRED', 'POINTS_AWARDED'].includes(type)) {
    return NOTIFICATION_CHANNELS.APPROVALS;
  }
  if (type === 'ANNOUNCEMENT') {
    return NOTIFICATION_CHANNELS.ANNOUNCEMENTS;
  }
  return NOTIFICATION_CHANNELS.TASKS;
}

function toStringRecord(input?: Record<string, string>): Record<string, string> {
  const out: Record<string, string> = {};
  if (!input) return out;
  for (const [k, v] of Object.entries(input)) {
    if (v !== undefined && v !== null) out[k] = String(v);
  }
  return out;
}

/**
 * Persists a notification (with optional dedupeKey), emits it in real time over
 * authenticated Socket.IO, and dispatches native FCM HTTP v1 push notifications
 * to all active registered Android/iOS device tokens for the user.
 */
export async function dispatchNotification(input: DispatchNotificationInput): Promise<INotification | null> {
  const priority = input.priority || 'DEFAULT';
  const channelId = resolveChannelId(input.type, priority, input.channelId);
  const dataPayload = {
    type: input.type,
    channelId,
    priority,
    ...toStringRecord(input.data),
  };

  // Create notification record (dedupe via unique sparse index if dedupeKey supplied)
  let notification: INotification;
  try {
    notification = await Notification.create({
      userId: input.userId,
      type: input.type,
      title: input.title,
      body: input.body,
      priority,
      channelId,
      data: dataPayload,
      dedupeKey: input.dedupeKey || null,
    });
  } catch (err: unknown) {
    const anyErr = err as { code?: number };
    if (anyErr?.code === 11000 && input.dedupeKey) {
      logger.debug('Skipped duplicate notification', {
        userId: input.userId,
        dedupeKey: input.dedupeKey,
      });
      return null;
    }
    throw err;
  }

  // Real-time Socket.IO event for foreground screens
  const unreadCount = await Notification.countDocuments({ userId: input.userId, read: false });
  emitToUser(input.userId, 'notification:new', {
    notification: {
      id: String(notification._id),
      type: notification.type,
      title: notification.title,
      body: notification.body,
      priority: notification.priority,
      channelId: notification.channelId,
      data: notification.data,
      read: false,
      createdAt: notification.createdAt,
    },
    unreadCount,
  });

  // Check user notification preferences before dispatching FCM
  const user = await User.findById(input.userId).select('status notificationPrefs +refreshTokens').lean();
  if (!user || user.status !== 'ACTIVE') {
    return notification;
  }

  const { pushAllowed, soundEnabled } = isAllowedByPrefs(input.type, user.notificationPrefs);
  if (!pushAllowed) {
    return notification;
  }

  const sessions = user.refreshTokens.filter(t => t.sid && t.expiresAt > new Date()).map(t => t.sid!);
  const tokens = await DeviceToken.find({ userId: input.userId, active: true, sid: { $in: sessions } }).lean();
  if (!tokens.length) {
    return notification;
  }

  const fcmTokens = tokens.filter((t) => t.tokenType === 'fcm').map((t) => t.token);
  const messaging = getFirebaseMessaging();

  if (fcmTokens.length && messaging) {
    try {
      const response = await messaging.sendEachForMulticast({
        tokens: fcmTokens,
        notification: {
          title: 'WellDropp WorkOS',
          body: 'Open the app to view your update.',
        },
        data: {
          ...dataPayload,
          recipientId: input.userId,
          notificationId: String(notification._id),
          title: 'WellDropp WorkOS',
          body: 'Open the app to view your update.',
        },
        android: {
          priority: priority === 'HIGH' ? 'high' : 'normal',
          ttl: 60 * 60 * 24 * 1000,
          notification: {
            channelId,
            sound: soundEnabled ? 'default' : undefined,
            priority: priority === 'HIGH' ? 'high' : 'default',
            defaultVibrateTimings: true,
            color: '#5678E8',
            tag: input.dedupeKey || String(notification._id),
          },
        },
      });

      const invalidTokens: string[] = [];
      response.responses.forEach((resp: { success: boolean; error?: { code?: string; message?: string } }, idx: number) => {
        if (!resp.success) {
          const code = resp.error?.code || '';
          if (
            code === 'messaging/registration-token-not-registered' ||
            code === 'messaging/invalid-registration-token'
          ) {
            invalidTokens.push(fcmTokens[idx]);
          }
        }
      });

      if (invalidTokens.length) {
        await DeviceToken.updateMany(
          { userId: input.userId, sid: { $in: sessions }, token: { $in: invalidTokens } },
          { $set: { active: false } }
        );
        logger.info('Deactivated invalid FCM tokens', { count: invalidTokens.length });
      }

      if (response.successCount > 0) {
        await Notification.findByIdAndUpdate(notification._id, {
          $set: { pushSent: true, pushSentAt: new Date(), pushError: null },
        });
        notification.pushSent = true;
      } else if (response.failureCount > 0) {
        const firstErr = 'Push delivery failed';
        await Notification.findByIdAndUpdate(notification._id, {
          $set: { pushError: firstErr },
        });
      }
    } catch (err) {
      const msg = 'Push delivery failed';
      logger.error('FCM multicast error', { userId: input.userId, error: msg });
      await Notification.findByIdAndUpdate(notification._id, {
        $set: { pushError: msg },
      });
    }
  } else if (fcmTokens.length && !messaging) {
    logger.debug('FCM not configured; stored notification without remote push', {
      userId: input.userId,
      type: input.type,
    });
  }

  return notification;
}

export async function dispatchToUsers(
  userIds: string[],
  input: Omit<DispatchNotificationInput, 'userId'>
): Promise<void> {
  const uniqueIds = Array.from(new Set(userIds.map(String).filter(Boolean)));
  const results = await Promise.allSettled(
    uniqueIds.map((userId) =>
      dispatchNotification({
        ...input,
        userId,
        dedupeKey: input.dedupeKey ? `${input.dedupeKey}:${userId}` : undefined,
      })
    )
  );
  if (input.dedupeKey && results.some(r => r.status === 'rejected')) throw new Error('Inbox persistence failed');
}

export async function dispatchToAdmins(
  input: Omit<DispatchNotificationInput, 'userId'>,
  excludeUserId?: string
): Promise<void> {
  const admins = await User.find({ role: 'ADMIN', status: 'ACTIVE' }).select('_id').lean();
  const ids = admins
    .map((a) => String(a._id))
    .filter((id) => !excludeUserId || id !== String(excludeUserId));
  await dispatchToUsers(ids, input);
}
