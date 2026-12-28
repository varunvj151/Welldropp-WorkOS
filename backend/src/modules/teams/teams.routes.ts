import { Router } from 'express';
import { z } from 'zod';
import { authenticate, requirePasswordChanged } from '../../middleware/auth';
import { requireAdmin } from '../../middleware/authorize';
import { AppError, asyncHandler } from '../../middleware/errorHandler';
import { validate } from '../../middleware/validate';
import { Team } from '../../models/Team';
import { TeamMembership } from '../../models/TeamMembership';
import { User } from '../../models/User';
import { isValidObjectId } from '../../utils/pagination';
import { logAudit } from '../audit/audit.service';

const router = Router();
router.use(authenticate, requirePasswordChanged);

const teamSchema = z.object({
  code: z.string().min(2).max(20),
  name: z.string().min(2).max(100),
  description: z.string().max(500).optional().default(''),
  departmentId: z.string().nullable().optional(),
  leadUserId: z.string().nullable().optional(),
  focusArea: z.string().max(100).optional().default('Software Engineering'),
});

const allocateSchema = z.object({
  userId: z.string(),
  isPrimary: z.boolean().optional().default(false),
  roleInTeam: z.string().max(60).optional().default('Member'),
});

router.get(
  '/',
  asyncHandler(async (_req, res) => {
    const [teams, memberships] = await Promise.all([
      Team.find({ active: true })
        .populate('departmentId', 'code name')
        .populate('leadUserId', 'empId fullName designation')
        .sort({ name: 1 })
        .lean(),
      TeamMembership.find({ active: true })
        .populate('userId', 'empId fullName designation avatarUrl role status')
        .lean(),
    ]);

    const membersMap = new Map<string, unknown[]>();
    for (const m of memberships) {
      const key = String(m.teamId);
      const list = membersMap.get(key) || [];
      list.push({
        user: m.userId,
        isPrimary: m.isPrimary,
        roleInTeam: m.roleInTeam,
        joinedAt: m.joinedAt,
      });
      membersMap.set(key, list);
    }

    res.json({
      success: true,
      data: teams.map((t) => ({
        ...t,
        id: String(t._id),
        members: membersMap.get(String(t._id)) || [],
        memberCount: (membersMap.get(String(t._id)) || []).length,
      })),
    });
  })
);

router.post(
  '/',
  requireAdmin,
  validate(teamSchema),
  asyncHandler(async (req, res) => {
    const team = await Team.create({
      code: req.body.code.toUpperCase().trim(),
      name: req.body.name.trim(),
      description: req.body.description || '',
      departmentId: req.body.departmentId || null,
      leadUserId: req.body.leadUserId || null,
      focusArea: req.body.focusArea || 'Software Engineering',
    });

    if (req.body.leadUserId && isValidObjectId(req.body.leadUserId)) {
      await TeamMembership.findOneAndUpdate(
        { teamId: team._id, userId: req.body.leadUserId },
        { $set: { roleInTeam: 'Team Lead', active: true, leftAt: null } },
        { upsert: true }
      );
    }

    await logAudit({
      req,
      action: 'TEAM_CREATED',
      entityType: 'Team',
      entityId: String(team._id),
      summary: `Created team ${team.name} (${team.code})`,
    });

    res.status(201).json({ success: true, data: { ...team.toObject(), id: String(team._id) } });
  })
);

router.patch(
  '/:id',
  requireAdmin,
  validate(teamSchema.partial().extend({ active: z.boolean().optional() })),
  asyncHandler(async (req, res) => {
    if (!isValidObjectId(req.params.id)) throw new AppError(400, 'Invalid team ID', 'INVALID_ID');
    const team = await Team.findByIdAndUpdate(
      req.params.id,
      { $set: req.body },
      { new: true, runValidators: true }
    ).lean();
    if (!team) throw new AppError(404, 'Team not found', 'NOT_FOUND');
    res.json({ success: true, data: { ...team, id: String(team._id) } });
  })
);

router.delete(
  '/:id',
  requireAdmin,
  asyncHandler(async (req, res) => {
    if (!isValidObjectId(req.params.id)) throw new AppError(400, 'Invalid team ID', 'INVALID_ID');
    const team = await Team.findByIdAndUpdate(
      req.params.id,
      { $set: { active: false } },
      { new: true }
    ).lean();
    if (!team) throw new AppError(404, 'Team not found', 'NOT_FOUND');

    await TeamMembership.updateMany(
      { teamId: team._id },
      { $set: { active: false, leftAt: new Date(), isPrimary: false } }
    );

    await logAudit({
      req,
      action: 'TEAM_DELETED',
      entityType: 'Team',
      entityId: String(team._id),
      summary: `Deleted team ${team.name} (${team.code})`,
    });

    res.json({ success: true, data: { deleted: true } });
  })
);

router.post(
  '/:id/members',
  requireAdmin,
  validate(allocateSchema),
  asyncHandler(async (req, res) => {
    if (!isValidObjectId(req.params.id) || !isValidObjectId(req.body.userId)) {
      throw new AppError(400, 'Invalid team or user ID', 'INVALID_ID');
    }
    const [team, user] = await Promise.all([
      Team.findById(req.params.id).lean(),
      User.findById(req.body.userId).lean(),
    ]);
    if (!team) throw new AppError(404, 'Team not found', 'NOT_FOUND');
    if (!user) throw new AppError(404, 'Employee not found', 'NOT_FOUND');

    if (req.body.isPrimary) {
      await TeamMembership.updateMany({ userId: user._id }, { $set: { isPrimary: false } });
    }

    const membership = await TeamMembership.findOneAndUpdate(
      { teamId: team._id, userId: user._id },
      {
        $set: {
          isPrimary: req.body.isPrimary,
          roleInTeam: req.body.roleInTeam,
          active: true,
          leftAt: null,
        },
      },
      { upsert: true, new: true }
    ).lean();

    await logAudit({
      req,
      action: 'TEAM_MEMBER_ALLOCATED',
      entityType: 'Team',
      entityId: String(team._id),
      summary: `Assigned ${user.empId} to team ${team.name} (${req.body.isPrimary ? 'primary' : 'additional'})`,
    });

    res.status(201).json({ success: true, data: membership });
  })
);

router.delete(
  '/:id/members/:userId',
  requireAdmin,
  asyncHandler(async (req, res) => {
    if (!isValidObjectId(req.params.id) || !isValidObjectId(req.params.userId)) {
      throw new AppError(400, 'Invalid ID', 'INVALID_ID');
    }
    await TeamMembership.findOneAndUpdate(
      { teamId: req.params.id, userId: req.params.userId },
      { $set: { active: false, leftAt: new Date(), isPrimary: false } }
    );
    res.json({ success: true, data: { removed: true } });
  })
);

export const teamsRouter = router;
