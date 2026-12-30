import { Router } from 'express';
import { z } from 'zod';
import { authenticate, requirePasswordChanged } from '../../middleware/auth';
import { getUserTeamIds, requireAdmin } from '../../middleware/authorize';
import { asyncHandler } from '../../middleware/errorHandler';
import { validate } from '../../middleware/validate';
import { Announcement } from '../../models/Announcement';
import { Team } from '../../models/Team';
import { TeamMembership } from '../../models/TeamMembership';
import { User } from '../../models/User';
import { emitToUser } from '../../realtime/socket';
import { isValidObjectId } from '../../utils/pagination';
import { dispatchToUsers } from '../notifications/notifications.service';

const router = Router();
router.use(authenticate, requirePasswordChanged);

const announcementSchema = z.object({
  title: z.string().min(2).max(180),
  body: z.string().min(5).max(5000),
  priority: z.enum(['NORMAL', 'IMPORTANT', 'URGENT']).default('NORMAL'),
  audience: z.enum(['ALL', 'TEAMS', 'DEPARTMENTS']).default('ALL'),
  targetTeamIds: z.array(z.string()).optional().default([]),
  targetDepartmentIds: z.array(z.string()).optional().default([]),
  pinned: z.boolean().optional().default(false),
});

router.get(
  '/',
  asyncHandler(async (req, res) => {
    const filter: Record<string, unknown> = {};
    if (req.user!.role !== 'ADMIN') {
      const teamIds = await getUserTeamIds(req.user!.id);
      const orConds: Record<string, unknown>[] = [{ audience: 'ALL' }];
      if (teamIds.length) orConds.push({ audience: 'TEAMS', targetTeamIds: { $in: teamIds } });
      if (req.user!.departmentId) {
        orConds.push({ audience: 'DEPARTMENTS', targetDepartmentIds: req.user!.departmentId });
      }
      filter.$or = orConds;
    }

    const items = await Announcement.find(filter)
      .populate('publishedBy', 'empId fullName designation')
      .sort({ pinned: -1, createdAt: -1 })
      .limit(50)
      .lean();

    res.json({ success: true, data: items.map((a) => ({ ...a, id: String(a._id) })) });
  })
);

router.post(
  '/',
  requireAdmin,
  validate(announcementSchema),
  asyncHandler(async (req, res) => {
    const announcement = await Announcement.create({
      ...req.body,
      targetTeamIds: (req.body.targetTeamIds || []).filter(isValidObjectId),
      targetDepartmentIds: (req.body.targetDepartmentIds || []).filter(isValidObjectId),
      publishedBy: req.user!.id,
    });

    // Resolve recipient list for FCM push
    let recipientIds: string[] = [];
    if (announcement.audience === 'ALL') {
      const users = await User.find({ status: 'ACTIVE' }).select('_id').lean();
      recipientIds = users.map((u) => String(u._id));
    } else if (announcement.audience === 'TEAMS' && announcement.targetTeamIds.length) {
      const teams = await Team.find({ active: true, _id: { $in: announcement.targetTeamIds } }).select('_id').lean();
      const members = await TeamMembership.find({
        teamId: { $in: teams.map(team => team._id) },
        active: true,
      })
        .select('userId')
        .lean();
      recipientIds = members.map((m) => String(m.userId));
    } else if (announcement.audience === 'DEPARTMENTS' && announcement.targetDepartmentIds.length) {
      const users = await User.find({
        departmentId: { $in: announcement.targetDepartmentIds },
        status: 'ACTIVE',
      })
        .select('_id')
        .lean();
      recipientIds = users.map((u) => String(u._id));
    }

    for (const uid of new Set(recipientIds)) {
      emitToUser(uid, 'announcement:new', {
        id: String(announcement._id), title: announcement.title, priority: announcement.priority,
      });
    }
    await dispatchToUsers(
      recipientIds.filter((id) => id !== req.user!.id),
      {
        type: 'ANNOUNCEMENT',
        title: announcement.priority === 'URGENT' ? `URGENT: ${announcement.title}` : announcement.title,
        body: announcement.body.slice(0, 180),
        priority: announcement.priority === 'URGENT' ? 'HIGH' : 'DEFAULT',
        channelId: 'workos_announcements',
        data: { screen: 'announcements', announcementId: String(announcement._id) },
      }
    );

    res.status(201).json({
      success: true,
      data: { ...announcement.toObject(), id: String(announcement._id) },
    });
  })
);

export const announcementsRouter = router;
