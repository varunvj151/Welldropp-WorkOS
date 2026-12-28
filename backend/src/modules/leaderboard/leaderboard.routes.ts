import { Router } from 'express';
import { authenticate, requirePasswordChanged } from '../../middleware/auth';
import { asyncHandler } from '../../middleware/errorHandler';
import { ScoreLedger } from '../../models/ScoreLedger';
import { TeamMembership } from '../../models/TeamMembership';
import { User } from '../../models/User';
import { getPeriodBounds, LeaderboardPeriod } from '../../utils/periods';

const router = Router();
router.use(authenticate, requirePasswordChanged);

const validPeriods: LeaderboardPeriod[] = [
  'DAILY',
  'WEEKLY',
  'MONTHLY',
  'QUARTERLY',
  'YEARLY',
  'ALL_TIME',
];

const validCategories = [
  'OVERALL',
  'PRODUCTIVITY',
  'QUALITY',
  'TIMELINESS',
  'CONSISTENCY',
  'SOFTWARE_DEV',
  'RESEARCH',
  'COMPUTER_VISION',
] as const;

router.get(
  '/',
  asyncHandler(async (req, res) => {
    const periodParam = String(req.query.period || 'MONTHLY').toUpperCase() as LeaderboardPeriod;
    const period: LeaderboardPeriod = validPeriods.includes(periodParam) ? periodParam : 'MONTHLY';

    const categoryParam = String(req.query.category || 'OVERALL').toUpperCase();
    const category = validCategories.includes(categoryParam as (typeof validCategories)[number])
      ? categoryParam
      : 'OVERALL';

    const scope = String(req.query.scope || 'COMPANY').toUpperCase();
    const { start, end, label } = getPeriodBounds(period);

    // Strictly period-specific aggregation from score_ledger (NOT lifetime user.totalPoints!)
    const match: Record<string, unknown> = { awardedAt: { $lte: end } };
    if (start) match.awardedAt = { $gte: start, $lte: end };

    if (category === 'SOFTWARE_DEV') match.category = 'SOFTWARE_DEV';
    else if (category === 'RESEARCH') match.category = 'RESEARCH';
    else if (category === 'COMPUTER_VISION') match.category = { $in: ['COMPUTER_VISION', 'AI_ML'] };

    // Team scoping if requested
    let scopedTeamId: string | null = null;
    if (scope === 'TEAM') {
      const targetTeamId =
        req.user!.role === 'ADMIN' && req.query.teamId
          ? String(req.query.teamId)
          : null;
      if (targetTeamId) {
        scopedTeamId = targetTeamId;
      } else {
        const myMembership = await TeamMembership.findOne({ userId: req.user!.id, active: true })
          .sort({ isPrimary: -1 })
          .select('teamId')
          .lean();
        scopedTeamId = myMembership ? String(myMembership.teamId) : null;
      }
      if (scopedTeamId) {
        const members = await TeamMembership.find({ teamId: scopedTeamId, active: true })
          .select('userId')
          .lean();
        match.userId = { $in: members.map((m) => m.userId) };
      }
    }

    const agg = await ScoreLedger.aggregate([
      { $match: match },
      {
        $group: {
          _id: '$userId',
          periodPoints: { $sum: '$earnedPoints' },
          tasksScored: { $sum: { $cond: [{ $eq: ['$entryType', 'TASK_APPROVAL'] }, 1, 0] } },
          avgQuality: {
            $avg: { $cond: [{ $eq: ['$entryType', 'TASK_APPROVAL'] }, '$qualityFactor', null] },
          },
          timelyCount: {
            $sum: {
              $cond: [
                { $and: [{ $eq: ['$entryType', 'TASK_APPROVAL'] }, { $eq: ['$timely', true] }] },
                1,
                0,
              ],
            },
          },
          activeDays: {
            $addToSet: { $dateToString: { format: '%Y-%m-%d', date: '$awardedAt' } },
          },
        },
      },
      {
        $addFields: {
          timelinessRate: {
            $cond: [{ $gt: ['$tasksScored', 0] }, { $divide: ['$timelyCount', '$tasksScored'] }, 0],
          },
          consistencyScore: { $size: '$activeDays' },
        },
      },
    ]);

    const userIds = agg.map((a) => a._id);
    const users = await User.find({ _id: { $in: userIds }, status: 'ACTIVE' })
      .select('empId fullName designation avatarUrl departmentId role')
      .populate('departmentId', 'code name')
      .lean();
    const userMap = new Map(users.map((u) => [String(u._id), u]));

    const ranked = agg
      .filter((a) => userMap.has(String(a._id)))
      .map((a) => {
        const u = userMap.get(String(a._id))!;
        const periodPoints = Math.round((a.periodPoints || 0) * 100) / 100;
        const avgQuality = Math.round(((a.avgQuality ?? 0) * 100)) / 100;
        const timelinessRate = Math.round((a.timelinessRate || 0) * 1000) / 10;

        let metricValue = periodPoints;
        if (category === 'PRODUCTIVITY') metricValue = a.tasksScored;
        else if (category === 'QUALITY') metricValue = avgQuality;
        else if (category === 'TIMELINESS') metricValue = timelinessRate;
        else if (category === 'CONSISTENCY') metricValue = a.consistencyScore;

        return {
          userId: String(a._id),
          empId: u.empId,
          fullName: u.fullName,
          designation: u.designation || '',
          avatarUrl: u.avatarUrl || '',
          department: u.departmentId || null,
          periodPoints,
          tasksScored: a.tasksScored,
          avgQuality,
          timelinessRate,
          consistencyDays: a.consistencyScore,
          metricValue,
          isSelf: String(a._id) === req.user!.id,
        };
      })
      .sort((a, b) => b.metricValue - a.metricValue || b.periodPoints - a.periodPoints);

    const standings = ranked.map((entry, idx) => ({
      rank: idx + 1,
      ...entry,
    }));

    const selfEntry = standings.find((s) => s.isSelf) || null;

    res.json({
      success: true,
      data: {
        period,
        periodLabel: label,
        category,
        scope,
        teamId: scopedTeamId,
        standings: standings.slice(0, 100),
        myRank: selfEntry,
      },
    });
  })
);

export const leaderboardRouter = router;
