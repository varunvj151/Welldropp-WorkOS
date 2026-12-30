import { literalSearch } from '../../middleware/validate';
import { disconnectUser } from '../../realtime/socket';
import { Router } from 'express';
import { z } from 'zod';
import { authenticate, requirePasswordChanged } from '../../middleware/auth';
import { requireAdmin } from '../../middleware/authorize';
import { AppError, asyncHandler } from '../../middleware/errorHandler';
import { validate } from '../../middleware/validate';
import { Department } from '../../models/Department';
import { DeviceToken } from '../../models/DeviceToken';
import { Position } from '../../models/Position';
import { ScoreLedger } from '../../models/ScoreLedger';
import { Task } from '../../models/Task';
import { Team } from '../../models/Team';
import { TeamMembership } from '../../models/TeamMembership';
import { User } from '../../models/User';
import { generateTemporaryPassword, hashPassword } from '../../utils/crypto';
import { generateSequenceId } from '../../utils/idGenerator';
import { isValidObjectId, paginatedResponse, parsePagination } from '../../utils/pagination';
import { logAudit } from '../audit/audit.service';
import { dispatchNotification } from '../notifications/notifications.service';

const router = Router();
router.use(authenticate, requirePasswordChanged);

const createEmployeeSchema = z.object({
  email: z.string().email().max(160),
  fullName: z.string().min(2).max(120),
  phone: z.string().max(32).optional().default(''),
  role: z.enum(['ADMIN', 'WORKER']).default('WORKER'),
  departmentId: z.string().nullable().optional(),
  positionId: z.string().nullable().optional(),
  designation: z.string().max(120).optional().default('Software Engineer'),
  skills: z.array(z.string().max(60)).max(30).optional().default([]),
  primaryTeamId: z.string().nullable().optional(),
  additionalTeamIds: z.array(z.string()).optional().default([]),
  joinedAt: z.string().datetime().optional(),
});

const updateEmployeeSchema = z.object({
  fullName: z.string().min(2).max(120).optional(),
  phone: z.string().max(32).optional(),
  designation: z.string().max(120).optional(),
  departmentId: z.string().nullable().optional(),
  positionId: z.string().nullable().optional(),
  skills: z.array(z.string().max(60)).max(30).optional(),
  role: z.enum(['ADMIN', 'WORKER']).optional(),
});

const transferSchema = z.object({
  departmentId: z.string().nullable().optional(),
  positionId: z.string().nullable().optional(),
  designation: z.string().max(120).optional(),
  primaryTeamId: z.string().nullable().optional(),
  reason: z.string().max(500).optional().default('Internal transfer'),
});

// Admin directory listing (workers can only fetch lightweight active colleague list for mentions/display if needed)
router.get(
  '/',
  asyncHandler(async (req, res) => {
    const params = parsePagination(req.query as Record<string, unknown>, 25, 100);
    const filter: Record<string, unknown> = {};

    if (req.user!.role !== 'ADMIN') {
      // Workers only see basic active colleague info, never deactivated accounts or sensitive fields
      filter.status = 'ACTIVE';
    } else if (req.query.status && ['ACTIVE', 'DEACTIVATED'].includes(String(req.query.status))) {
      filter.status = String(req.query.status);
    }

    if (req.query.role && ['ADMIN', 'WORKER'].includes(String(req.query.role))) {
      filter.role = String(req.query.role);
    }
    if (req.query.departmentId && isValidObjectId(String(req.query.departmentId))) {
      filter.departmentId = String(req.query.departmentId);
    }
    if (req.query.search && String(req.query.search).trim()) {
      const q = literalSearch(req.query.search);
      filter.$or = [
        { fullName: { $regex: q, $options: 'i' } },
        { empId: { $regex: q, $options: 'i' } },
        ...(req.user!.role === 'ADMIN' ? [{ email: { $regex: q, $options: 'i' } }] : []),
        { designation: { $regex: q, $options: 'i' } },
      ];
    }

    const projection =
      req.user!.role === 'ADMIN'
        ? 'empId email fullName phone avatarUrl role status departmentId positionId designation skills joinedAt deactivatedAt totalPoints lastLoginAt mustChangePassword'
        : 'empId fullName avatarUrl role departmentId designation totalPoints';

    const [users, total] = await Promise.all([
      User.find(filter)
        .select(projection)
        .populate('departmentId', 'code name')
        .populate('positionId', 'code title level')
        .sort({ fullName: 1 })
        .skip(params.skip)
        .limit(params.limit)
        .lean(),
      User.countDocuments(filter),
    ]);

    const userIds = users.map((u) => u._id);
    const memberships = await TeamMembership.find({ userId: { $in: userIds }, active: true })
      .populate('teamId', 'code name focusArea')
      .lean();
    const teamMap = new Map<string, unknown[]>();
    for (const m of memberships) {
      const key = String(m.userId);
      const list = teamMap.get(key) || [];
      list.push({ team: m.teamId, isPrimary: m.isPrimary, roleInTeam: m.roleInTeam });
      teamMap.set(key, list);
    }

    const enriched = users.map((u) => ({
      ...u,
      id: String(u._id),
      teams: teamMap.get(String(u._id)) || [],
    }));

    res.json({ success: true, data: paginatedResponse(enriched, total, params) });
  })
);

router.post(
  '/',
  requireAdmin,
  validate(createEmployeeSchema),
  asyncHandler(async (req, res) => {
    const email = req.body.email.toLowerCase().trim();
    const existing = await User.findOne({ email }).lean();
    if (existing) {
      throw new AppError(409, 'An employee with this email already exists', 'EMAIL_EXISTS');
    }

    if (req.body.departmentId) {
      if (!isValidObjectId(req.body.departmentId)) throw new AppError(400, 'Invalid departmentId', 'INVALID_ID');
      const dept = await Department.findById(req.body.departmentId).lean();
      if (!dept) throw new AppError(404, 'Department not found', 'NOT_FOUND');
    }

    if (req.body.positionId) {
      if (!isValidObjectId(req.body.positionId)) throw new AppError(400, 'Invalid positionId', 'INVALID_ID');
      const pos = await Position.findById(req.body.positionId).lean();
      if (!pos) throw new AppError(404, 'Position not found', 'NOT_FOUND');
    }

    const empId = await generateSequenceId('employee', 'WD-EMP', 4);
    const temporaryPassword = generateTemporaryPassword();
    const passwordHash = await hashPassword(temporaryPassword);

    const user = await User.create({
      empId,
      email,
      fullName: req.body.fullName.trim(),
      phone: req.body.phone || '',
      role: req.body.role,
      status: 'ACTIVE',
      departmentId: req.body.departmentId || null,
      positionId: req.body.positionId || null,
      designation: req.body.designation || 'Software Engineer',
      skills: req.body.skills || [],
      joinedAt: req.body.joinedAt ? new Date(req.body.joinedAt) : new Date(),
      passwordHash,
      mustChangePassword: true,
      createdBy: req.user!.id,
    });

    // Allocate primary & additional team memberships
    const teamAssignments: { teamId: string; isPrimary: boolean }[] = [];
    if (req.body.primaryTeamId && isValidObjectId(req.body.primaryTeamId)) {
      teamAssignments.push({ teamId: req.body.primaryTeamId, isPrimary: true });
    }
    for (const extraId of req.body.additionalTeamIds || []) {
      if (isValidObjectId(extraId) && extraId !== req.body.primaryTeamId) {
        teamAssignments.push({ teamId: extraId, isPrimary: false });
      }
    }
    for (const assignment of teamAssignments) {
      const teamExists = await Team.exists({ _id: assignment.teamId });
      if (teamExists) {
        await TeamMembership.findOneAndUpdate(
          { teamId: assignment.teamId, userId: user._id },
          { $set: { isPrimary: assignment.isPrimary, active: true, leftAt: null } },
          { upsert: true }
        );
      }
    }

    await logAudit({
      req,
      action: 'EMPLOYEE_CREATED',
      entityType: 'User',
      entityId: String(user._id),
      summary: `Created employee ${user.fullName} (${user.empId}) with role ${user.role}`,
      metadata: { role: user.role, departmentId: req.body.departmentId || null },
    });

    // Return temporary password ONCE at creation time — never stored in plaintext or exposed again.
    res.status(201).json({
      success: true,
      data: {
        employee: {
          id: String(user._id),
          empId: user.empId,
          email: user.email,
          fullName: user.fullName,
          phone: user.phone,
          role: user.role,
          status: user.status,
          designation: user.designation,
          departmentId: user.departmentId,
          positionId: user.positionId,
          mustChangePassword: true,
          joinedAt: user.joinedAt,
        },
        onboarding: {
          temporaryPassword,
          note: 'Share this one-time temporary password securely. The employee will be required to create a new password on first login.',
        },
      },
    });
  })
);

router.get(
  '/:id',
  requireAdmin,
  asyncHandler(async (req, res) => {
    if (!isValidObjectId(req.params.id)) throw new AppError(400, 'Invalid employee ID', 'INVALID_ID');
    const user = await User.findById(req.params.id)
      .select('-passwordHash -refreshTokens')
      .populate('departmentId', 'code name')
      .populate('positionId', 'code title level')
      .lean();
    if (!user) throw new AppError(404, 'Employee not found', 'NOT_FOUND');

    const [memberships, taskStats, recentTasks, recentScores] = await Promise.all([
      TeamMembership.find({ userId: user._id, active: true })
        .populate('teamId', 'code name focusArea')
        .lean(),
      Task.aggregate([
        { $match: { assigneeIds: user._id } },
        { $group: { _id: '$status', count: { $sum: 1 } } },
      ]),
      Task.find({ assigneeIds: user._id })
        .select('taskId title status priority deadline basePoints earnedPoints projectId updatedAt')
        .populate('projectId', 'projectId name')
        .sort({ updatedAt: -1 })
        .limit(15)
        .lean(),
      ScoreLedger.find({ userId: user._id })
        .sort({ awardedAt: -1 })
        .limit(20)
        .lean(),
    ]);

    const statusCounts: Record<string, number> = {};
    for (const s of taskStats) statusCounts[s._id] = s.count;

    res.json({
      success: true,
      data: {
        employee: { ...user, id: String(user._id) },
        teams: memberships.map((m) => ({
          team: m.teamId,
          isPrimary: m.isPrimary,
          roleInTeam: m.roleInTeam,
          joinedAt: m.joinedAt,
        })),
        workHistory: {
          statusCounts,
          recentTasks,
          recentScores,
        },
      },
    });
  })
);

router.patch(
  '/:id',
  requireAdmin,
  validate(updateEmployeeSchema),
  asyncHandler(async (req, res) => {
    if (!isValidObjectId(req.params.id)) throw new AppError(400, 'Invalid employee ID', 'INVALID_ID');
    const changeRole = req.body.role && !(await User.exists({ _id: req.params.id, role: req.body.role }));
    if (changeRole && req.params.id === req.user!.id) throw new AppError(403, 'Cannot change your own role', 'FORBIDDEN');
    const updated = await User.findByIdAndUpdate(
      req.params.id,
      changeRole ? { $set: { ...req.body, refreshTokens: [] }, $inc: { tokenVersion: 1 } } : { $set: req.body },
      { new: true, runValidators: true }
    )
      .select('-passwordHash -refreshTokens')
      .populate('departmentId', 'code name')
      .populate('positionId', 'code title level')
      .lean();
    if (changeRole) {
      disconnectUser(req.params.id);
      await DeviceToken.updateMany({ userId: req.params.id }, { $set: { active: false } });
    }
    if (!updated) throw new AppError(404, 'Employee not found', 'NOT_FOUND');

    await logAudit({
      req,
      action: 'EMPLOYEE_UPDATED',
      entityType: 'User',
      entityId: req.params.id,
      summary: `Updated employee ${updated.empId}`,
      metadata: { fields: Object.keys(req.body) },
    });

    res.json({ success: true, data: { ...updated, id: String(updated._id) } });
  })
);

router.post(
  '/:id/transfer',
  requireAdmin,
  validate(transferSchema),
  asyncHandler(async (req, res) => {
    if (!isValidObjectId(req.params.id)) throw new AppError(400, 'Invalid employee ID', 'INVALID_ID');
    const user = await User.findById(req.params.id);
    if (!user) throw new AppError(404, 'Employee not found', 'NOT_FOUND');

    if (req.body.departmentId !== undefined) user.departmentId = req.body.departmentId || null;
    if (req.body.positionId !== undefined) user.positionId = req.body.positionId || null;
    if (req.body.designation !== undefined) user.designation = req.body.designation;
    await user.save();

    if (req.body.primaryTeamId) {
      if (!isValidObjectId(req.body.primaryTeamId)) {
        throw new AppError(400, 'Invalid primaryTeamId', 'INVALID_ID');
      }
      await TeamMembership.updateMany({ userId: user._id }, { $set: { isPrimary: false } });
      await TeamMembership.findOneAndUpdate(
        { teamId: req.body.primaryTeamId, userId: user._id },
        { $set: { isPrimary: true, active: true, leftAt: null } },
        { upsert: true }
      );
    }

    await logAudit({
      req,
      action: 'EMPLOYEE_TRANSFERRED',
      entityType: 'User',
      entityId: String(user._id),
      summary: `Transferred ${user.empId}: ${req.body.reason}`,
      metadata: req.body,
    });

    await dispatchNotification({
      userId: String(user._id),
      type: 'WORKFORCE_ACTIVITY',
      title: 'Profile & Team Updated',
      body: `Your assignment has been updated: ${req.body.reason}`,
      data: { screen: 'profile' },
    });

    res.json({ success: true, data: { transferred: true, empId: user.empId } });
  })
);

router.post(
  '/:id/deactivate',
  requireAdmin,
  validate(z.object({ reason: z.string().max(500).optional().default('Deactivated by admin') })),
  asyncHandler(async (req, res) => {
    if (!isValidObjectId(req.params.id)) throw new AppError(400, 'Invalid employee ID', 'INVALID_ID');
    if (req.params.id === req.user!.id) {
      throw new AppError(400, 'You cannot deactivate your own admin account', 'SELF_DEACTIVATE');
    }

    const user = await User.findByIdAndUpdate(
      req.params.id,
      {
        $set: {
          status: 'DEACTIVATED',
          deactivatedAt: new Date(),
          deactivationReason: req.body.reason,
          refreshTokens: [],
        },
        $inc: { tokenVersion: 1 },
      },
      { new: true }
    )
      .select('-passwordHash -refreshTokens')
      .lean();

    if (!user) throw new AppError(404, 'Employee not found', 'NOT_FOUND');

    // Immediately revoke push tokens too
    disconnectUser(String(user._id));
    await DeviceToken.updateMany({ userId: user._id }, { $set: { active: false } });

    await logAudit({
      req,
      action: 'EMPLOYEE_DEACTIVATED',
      entityType: 'User',
      entityId: String(user._id),
      summary: `Deactivated employee ${user.empId}: ${req.body.reason}`,
    });

    res.json({ success: true, data: { employee: { ...user, id: String(user._id) } } });
  })
);

router.post(
  '/:id/reactivate',
  requireAdmin,
  asyncHandler(async (req, res) => {
    if (!isValidObjectId(req.params.id)) throw new AppError(400, 'Invalid employee ID', 'INVALID_ID');
    const user = await User.findByIdAndUpdate(
      req.params.id,
      { $set: { status: 'ACTIVE', deactivatedAt: null, deactivationReason: null } },
      { new: true }
    )
      .select('-passwordHash -refreshTokens')
      .lean();
    if (!user) throw new AppError(404, 'Employee not found', 'NOT_FOUND');

    await logAudit({
      req,
      action: 'EMPLOYEE_REACTIVATED',
      entityType: 'User',
      entityId: String(user._id),
      summary: `Reactivated employee ${user.empId}`,
    });

    res.json({ success: true, data: { employee: { ...user, id: String(user._id) } } });
  })
);

router.post(
  '/:id/reset-credentials',
  requireAdmin,
  asyncHandler(async (req, res) => {
    if (!isValidObjectId(req.params.id)) throw new AppError(400, 'Invalid employee ID', 'INVALID_ID');
    const user = await User.findById(req.params.id);
    if (!user) throw new AppError(404, 'Employee not found', 'NOT_FOUND');

    const temporaryPassword = generateTemporaryPassword();
    await User.updateOne({ _id: user._id }, {
      $inc: { tokenVersion: 1 }, $set: {
        passwordHash: await hashPassword(temporaryPassword), mustChangePassword: true, refreshTokens: [],
      },
    });

    disconnectUser(String(user._id));
    await DeviceToken.updateMany({ userId: user._id }, { $set: { active: false } });

    await logAudit({
      req,
      action: 'EMPLOYEE_CREDENTIALS_RESET',
      entityType: 'User',
      entityId: String(user._id),
      summary: `Reset credentials for ${user.empId} and revoked active sessions`,
    });

    res.json({
      success: true,
      data: {
        empId: user.empId,
        temporaryPassword,
        mustChangePassword: true,
        note: 'All active sessions were revoked. Deliver this temporary password securely.',
      },
    });
  })
);

router.delete(
  '/:id',
  requireAdmin,
  asyncHandler(async (req, res) => {
    if (!isValidObjectId(req.params.id)) throw new AppError(400, 'Invalid employee ID', 'INVALID_ID');
    if (req.params.id === req.user!.id) {
      throw new AppError(400, 'You cannot delete your own admin account', 'SELF_DELETE');
    }

    const user = await User.findByIdAndDelete(req.params.id).lean();
    if (!user) throw new AppError(404, 'Employee not found', 'NOT_FOUND');

    disconnectUser(String(user._id));
    await Promise.all([
      TeamMembership.deleteMany({ userId: user._id }),
      DeviceToken.deleteMany({ userId: user._id }),
    ]);

    await logAudit({
      req,
      action: 'EMPLOYEE_DELETED',
      entityType: 'User',
      entityId: String(user._id),
      summary: `Deleted employee ${user.fullName} (${user.empId})`,
    });

    res.json({ success: true, data: { deleted: true, empId: user.empId } });
  })
);

export const workforceRouter = router;
