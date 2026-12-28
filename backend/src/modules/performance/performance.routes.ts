import { Router } from 'express';
import mongoose from 'mongoose';
import { z } from 'zod';
import { withTransaction } from '../../config/database';
import { authenticate, requirePasswordChanged } from '../../middleware/auth';
import { requireAdmin } from '../../middleware/authorize';
import { AppError, asyncHandler } from '../../middleware/errorHandler';
import { validate } from '../../middleware/validate';
import { Achievement } from '../../models/Achievement';
import { EmployeeAchievement } from '../../models/EmployeeAchievement';
import { ScoreLedger } from '../../models/ScoreLedger';
import { Task } from '../../models/Task';
import { TeamMembership } from '../../models/TeamMembership';
import { User } from '../../models/User';
import { emitToUser } from '../../realtime/socket';
import { isValidObjectId, paginatedResponse, parsePagination } from '../../utils/pagination';
import { getPeriodBounds } from '../../utils/periods';
import { DEFAULT_BASE_POINTS, QUALITY_FACTORS } from '../../utils/scoring';
import { logAudit } from '../audit/audit.service';
import { dispatchNotification } from '../notifications/notifications.service';

const router = Router();
router.use(authenticate, requirePasswordChanged);

const adjustmentSchema = z.object({
  userId: z.string(),
  earnedPoints: z.number().min(-5000).max(5000).refine((v) => v !== 0, 'Points cannot be zero'),
  entryType: z.enum(['MANUAL_ADJUSTMENT', 'BONUS', 'REVERSAL']).default('MANUAL_ADJUSTMENT'),
  category: z
    .enum([
      'SOFTWARE_DEV',
      'RESEARCH',
      'COMPUTER_VISION',
      'AI_ML',
      'QA_TESTING',
      'DEVOPS',
      'DESIGN',
      'DOCUMENTATION',
      'MAINTENANCE',
      'ADJUSTMENT',
    ])
    .default('ADJUSTMENT'),
  reason: z.string().min(5, 'An explanation is mandatory for every manual score adjustment').max(1000),
  idempotencyKey: z.string().max(128).optional(),
});

router.get('/config', (_req, res) => {
  res.json({
    success: true,
    data: {
      basePoints: DEFAULT_BASE_POINTS,
      qualityFactors: QUALITY_FACTORS,
    },
  });
});

// Worker personal performance summary (or Admin inspecting any user)
router.get(
  '/summary/:userId?',
  asyncHandler(async (req, res) => {
    const targetUserId = req.params.userId || req.user!.id;
    if (!isValidObjectId(targetUserId)) throw new AppError(400, 'Invalid user ID', 'INVALID_ID');
    if (req.user!.role !== 'ADMIN' && targetUserId !== req.user!.id) {
      throw new AppError(403, 'Workers can only access their own performance details', 'FORBIDDEN');
    }

    const oid = new mongoose.Types.ObjectId(targetUserId);
    const week = getPeriodBounds('WEEKLY');
    const month = getPeriodBounds('MONTHLY');
    const year = getPeriodBounds('YEARLY');

    const [
      user,
      weeklyAgg,
      monthlyAgg,
      yearlyAgg,
      categoryAgg,
      monthlyTrend,
      badges,
      recentLedger,
      rankAgg,
    ] = await Promise.all([
      User.findById(oid).select('empId fullName designation totalPoints').lean(),
      ScoreLedger.aggregate([
        { $match: { userId: oid, awardedAt: { $gte: week.start, $lte: week.end } } },
        { $group: { _id: null, points: { $sum: '$earnedPoints' } } },
      ]),
      ScoreLedger.aggregate([
        { $match: { userId: oid, awardedAt: { $gte: month.start, $lte: month.end } } },
        { $group: { _id: null, points: { $sum: '$earnedPoints' } } },
      ]),
      ScoreLedger.aggregate([
        { $match: { userId: oid, awardedAt: { $gte: year.start, $lte: year.end } } },
        { $group: { _id: null, points: { $sum: '$earnedPoints' } } },
      ]),
      ScoreLedger.aggregate([
        { $match: { userId: oid } },
        {
          $group: {
            _id: '$category',
            points: { $sum: '$earnedPoints' },
            count: { $sum: 1 },
            avgQuality: { $avg: '$qualityFactor' },
          },
        },
        { $sort: { points: -1 } },
      ]),
      ScoreLedger.aggregate([
        { $match: { userId: oid } },
        {
          $group: {
            _id: { $dateToString: { format: '%Y-%m', date: '$awardedAt' } },
            points: { $sum: '$earnedPoints' },
            count: { $sum: 1 },
          },
        },
        { $sort: { _id: 1 } },
        { $limit: 12 },
      ]),
      EmployeeAchievement.find({ userId: oid }).populate('achievementId').sort({ earnedAt: -1 }).lean(),
      ScoreLedger.find({ userId: oid })
        .populate('taskId', 'taskId title')
        .populate('awardedBy', 'empId fullName')
        .sort({ awardedAt: -1 })
        .limit(25)
        .lean(),
      ScoreLedger.aggregate([
        { $match: { awardedAt: { $gte: month.start, $lte: month.end } } },
        { $group: { _id: '$userId', points: { $sum: '$earnedPoints' } } },
        { $sort: { points: -1 } },
      ]),
    ]);

    if (!user) throw new AppError(404, 'User not found', 'NOT_FOUND');

    const monthlyRankIdx = rankAgg.findIndex((r) => String(r._id) === targetUserId);
    const taskCounts = await Task.aggregate([
      { $match: { assigneeIds: oid } },
      { $group: { _id: '$status', count: { $sum: 1 } } },
    ]);

    res.json({
      success: true,
      data: {
        user: { ...user, id: String(user._id) },
        totals: {
          allTime: user.totalPoints || 0,
          weekly: weeklyAgg[0]?.points || 0,
          monthly: monthlyAgg[0]?.points || 0,
          yearly: yearlyAgg[0]?.points || 0,
        },
        monthlyRank: monthlyRankIdx >= 0 ? monthlyRankIdx + 1 : null,
        totalRankedParticipants: rankAgg.length,
        categoryBreakdown: categoryAgg.map((c) => ({
          category: c._id,
          points: Math.round(c.points * 100) / 100,
          count: c.count,
          avgQuality: Math.round((c.avgQuality || 0) * 100) / 100,
        })),
        monthlyTrend: monthlyTrend.map((m) => ({
          month: m._id,
          points: Math.round(m.points * 100) / 100,
          count: m.count,
        })),
        taskStatusCounts: Object.fromEntries(taskCounts.map((t) => [t._id, t.count])),
        achievements: badges.map((b) => ({
          id: String(b._id),
          earnedAt: b.earnedAt,
          achievement: b.achievementId,
        })),
        scoreHistory: recentLedger.map((l) => ({ ...l, id: String(l._id) })),
      },
    });
  })
);

// Immutable score ledger listing (Admin all, Worker own only)
router.get(
  '/ledger',
  asyncHandler(async (req, res) => {
    const params = parsePagination(req.query as Record<string, unknown>, 30, 100);
    const filter: Record<string, unknown> = {};

    if (req.user!.role !== 'ADMIN') {
      filter.userId = req.user!.id;
    } else if (req.query.userId && isValidObjectId(String(req.query.userId))) {
      filter.userId = String(req.query.userId);
    }
    if (req.query.category) filter.category = String(req.query.category);

    const [items, total] = await Promise.all([
      ScoreLedger.find(filter)
        .populate('userId', 'empId fullName designation')
        .populate('taskId', 'taskId title')
        .populate('awardedBy', 'empId fullName')
        .sort({ awardedAt: -1 })
        .skip(params.skip)
        .limit(params.limit)
        .lean(),
      ScoreLedger.countDocuments(filter),
    ]);

    res.json({
      success: true,
      data: paginatedResponse(
        items.map((i) => ({ ...i, id: String(i._id) })),
        total,
        params
      ),
    });
  })
);

// Admin manual adjustment / bonus / reversal (ALWAYS requires reason + idempotency)
router.post(
  '/adjustments',
  requireAdmin,
  validate(adjustmentSchema),
  asyncHandler(async (req, res) => {
    if (!isValidObjectId(req.body.userId)) throw new AppError(400, 'Invalid userId', 'INVALID_ID');
    const user = await User.findById(req.body.userId).lean();
    if (!user) throw new AppError(404, 'Employee not found', 'NOT_FOUND');

    const idempotencyKey =
      req.body.idempotencyKey ||
      `manual:${req.user!.id}:${req.body.userId}:${Date.now()}:${Math.random().toString(36).slice(2, 8)}`;

    const entry = await withTransaction(async (session) => {
      const teamM = await TeamMembership.findOne({ userId: req.body.userId, active: true })
        .sort({ isPrimary: -1 })
        .select('teamId')
        .session(session)
        .lean();

      const [created] = await ScoreLedger.create(
        [
          {
            userId: req.body.userId,
            teamId: teamM?.teamId || null,
            entryType: req.body.entryType,
            category: req.body.category,
            basePoints: req.body.earnedPoints,
            qualityFactor: 1,
            earnedPoints: req.body.earnedPoints,
            timely: true,
            reason: req.body.reason,
            awardedBy: req.user!.id,
            idempotencyKey,
            awardedAt: new Date(),
          },
        ],
        { session: session || undefined }
      );

      await User.findByIdAndUpdate(
        req.body.userId,
        { $inc: { totalPoints: req.body.earnedPoints } },
        { session: session || undefined }
      );
      return created;
    });

    emitToUser(req.body.userId, 'points:awarded', {
      earnedPoints: req.body.earnedPoints,
      reason: req.body.reason,
    });

    await dispatchNotification({
      userId: req.body.userId,
      type: 'POINTS_AWARDED',
      title: `Points ${req.body.earnedPoints > 0 ? 'Awarded' : 'Adjusted'}: ${req.body.earnedPoints > 0 ? '+' : ''}${req.body.earnedPoints} pts`,
      body: req.body.reason,
      data: { screen: 'performance' },
    });

    await logAudit({
      req,
      action: 'SCORE_MANUAL_ADJUSTMENT',
      entityType: 'ScoreLedger',
      entityId: String(entry._id),
      summary: `${req.user!.empId} adjusted ${user.empId} by ${req.body.earnedPoints} pts: ${req.body.reason}`,
    });

    res.status(201).json({ success: true, data: { ...entry.toObject(), id: String(entry._id) } });
  })
);

router.get(
  '/achievements',
  asyncHandler(async (_req, res) => {
    const items = await Achievement.find({ active: true }).sort({ threshold: 1 }).lean();
    res.json({ success: true, data: items.map((a) => ({ ...a, id: String(a._id) })) });
  })
);

export const performanceRouter = router;
