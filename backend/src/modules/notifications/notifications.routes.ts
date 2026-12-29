import { Router } from 'express';
import { z } from 'zod';
import { isFirebaseReady } from '../../config/firebase';
import { authenticate, requirePasswordChanged } from '../../middleware/auth';
import { asyncHandler, AppError } from '../../middleware/errorHandler';
import { validate } from '../../middleware/validate';
import { DeviceToken } from '../../models/DeviceToken';
import { Notification } from '../../models/Notification';
import { User } from '../../models/User';
import { isValidObjectId, paginatedResponse, parsePagination } from '../../utils/pagination';
import { NOTIFICATION_CHANNELS } from './notifications.service';

const router = Router();

const registerTokenSchema = z.object({
  token: z.string().min(10).max(512),
  platform: z.enum(['android', 'ios']).default('android'),
  tokenType: z.enum(['fcm', 'expo']).default('fcm'),
  deviceId: z.string().max(128).optional().default(''),
  deviceName: z.string().max(128).optional().default(''),
  appVersion: z.string().max(32).optional().default('1.0.0'),
});

const prefsSchema = z.object({
  pushEnabled: z.boolean().optional(),
  tasks: z.boolean().optional(),
  deadlines: z.boolean().optional(),
  approvals: z.boolean().optional(),
  announcements: z.boolean().optional(),
  soundEnabled: z.boolean().optional(),
});

router.use(authenticate, requirePasswordChanged);

router.get(
  '/status',
  asyncHandler(async (req, res) => {
    const activeDevices = await DeviceToken.countDocuments({
      userId: req.user!.id,
      active: true,
    });
    res.json({
      success: true,
      data: {
        fcmConfigured: isFirebaseReady(),
        activeDevices,
        channels: NOTIFICATION_CHANNELS,
      },
    });
  })
);

router.get(
  '/',
  asyncHandler(async (req, res) => {
    const params = parsePagination(req.query as Record<string, unknown>, 25, 100);
    const filter: Record<string, unknown> = { userId: req.user!.id };
    if (req.query.unreadOnly === 'true') filter.read = false;

    const [items, total, unreadCount] = await Promise.all([
      Notification.find(filter).sort({ createdAt: -1 }).skip(params.skip).limit(params.limit).lean(),
      Notification.countDocuments(filter),
      Notification.countDocuments({ userId: req.user!.id, read: false }),
    ]);

    res.json({
      success: true,
      data: {
        ...paginatedResponse(items, total, params),
        unreadCount,
      },
    });
  })
);

router.patch(
  '/:id/read',
  asyncHandler(async (req, res) => {
    if (!isValidObjectId(req.params.id)) throw new AppError(400, 'Invalid notification ID', 'INVALID_ID');
    const updated = await Notification.findOneAndUpdate(
      { _id: req.params.id, userId: req.user!.id },
      { $set: { read: true, readAt: new Date() } },
      { new: true }
    ).lean();
    if (!updated) throw new AppError(404, 'Notification not found', 'NOT_FOUND');
    const unreadCount = await Notification.countDocuments({ userId: req.user!.id, read: false });
    res.json({ success: true, data: { notification: updated, unreadCount } });
  })
);

router.post(
  '/read-all',
  asyncHandler(async (req, res) => {
    await Notification.updateMany(
      { userId: req.user!.id, read: false },
      { $set: { read: true, readAt: new Date() } }
    );
    res.json({ success: true, data: { unreadCount: 0 } });
  })
);

router.post(
  '/device-tokens',
  validate(registerTokenSchema),
  asyncHandler(async (req, res) => {
    const { token, platform, tokenType, deviceId, deviceName, appVersion } = req.body;
    await DeviceToken.updateMany({ userId: req.user!.id, sid: req.user!.sid, token: { $ne: token } },
      { $set: { active: false } });
    const record = await DeviceToken.findOneAndUpdate(
      { token },
      {
        $set: {
          userId: req.user!.id,
          sid: req.user!.sid,
          platform,
          tokenType,
          deviceId,
          deviceName,
          appVersion,
          active: true,
          lastSeenAt: new Date(),
        },
      },
      { upsert: true, new: true }
    ).lean();

    res.status(201).json({ success: true, data: { id: String(record._id), active: record.active } });
  })
);

router.delete(
  '/device-tokens',
  validate(z.object({ token: z.string().min(1) })),
  asyncHandler(async (req, res) => {
    await DeviceToken.updateOne(
        { token: req.body.token, userId: req.user!.id, sid: req.user!.sid },
      { $set: { active: false } }
    );
    res.json({ success: true, data: { removed: true } });
  })
);

router.get(
  '/preferences',
  asyncHandler(async (req, res) => {
    const user = await User.findById(req.user!.id).select('notificationPrefs').lean();
    res.json({ success: true, data: user?.notificationPrefs || {} });
  })
);

router.patch(
  '/preferences',
  validate(prefsSchema),
  asyncHandler(async (req, res) => {
    const updates: Record<string, boolean> = {};
    for (const [k, v] of Object.entries(req.body)) {
      if (typeof v === 'boolean') updates[`notificationPrefs.${k}`] = v;
    }
    const user = await User.findByIdAndUpdate(
      req.user!.id,
      { $set: updates },
      { new: true }
    )
      .select('notificationPrefs')
      .lean();
    res.json({ success: true, data: user?.notificationPrefs || {} });
  })
);

export const notificationsRouter = router;
