import { literalSearch } from '../../middleware/validate';
import { Router } from 'express';
import { authenticate, requirePasswordChanged } from '../../middleware/auth';
import { requireAdmin } from '../../middleware/authorize';
import { asyncHandler } from '../../middleware/errorHandler';
import { AuditLog } from '../../models/AuditLog';
import { Department } from '../../models/Department';
import { Project } from '../../models/Project';
import { ResearchExperiment } from '../../models/ResearchExperiment';
import { ScoreLedger } from '../../models/ScoreLedger';
import { Task } from '../../models/Task';
import { Team } from '../../models/Team';
import { TrainingRun } from '../../models/TrainingRun';
import { User } from '../../models/User';
import { buildCsv } from '../../utils/csv';
import { paginatedResponse, parsePagination } from '../../utils/pagination';
import { getPeriodBounds } from '../../utils/periods';

const router = Router();
router.use(authenticate, requirePasswordChanged);

// Admin Dashboard KPIs + Charts + Recent Activity
router.get(
  '/admin-dashboard',
  requireAdmin,
  asyncHandler(async (_req, res) => {
    const now = new Date();
    const month = getPeriodBounds('MONTHLY');

    const [
      totalEmployees,
      activeEmployees,
      totalDepartments,
      totalTeams,
      activeProjects,
      tasksTotal,
      tasksCompleted,
      tasksAwaitingApproval,
      overdueTasks,
      teamPoints,
      recentActivity,
      statusBreakdown,
    ] = await Promise.all([
      User.countDocuments({}),
      User.countDocuments({ status: 'ACTIVE' }),
      Department.countDocuments({ active: true }),
      Team.countDocuments({ active: true }),
      Project.countDocuments({ status: 'ACTIVE' }),
      Task.countDocuments({ status: { $ne: 'CANCELLED' } }),
      Task.countDocuments({ status: 'COMPLETED' }),
      Task.countDocuments({ status: 'SUBMITTED_FOR_REVIEW' }),
      Task.countDocuments({
        deadline: { $lt: now },
        status: { $nin: ['COMPLETED', 'CANCELLED', 'BLOCKED', 'ON_HOLD'] },
        isApprovedLeaveProtected: { $ne: true },
      }),
      ScoreLedger.aggregate([
        { $match: { teamId: { $ne: null }, awardedAt: { $gte: month.start, $lte: month.end } } },
        { $group: { _id: '$teamId', points: { $sum: '$earnedPoints' }, count: { $sum: 1 } } },
        { $sort: { points: -1 } },
        { $limit: 8 },
      ]),
      AuditLog.find({})
        .populate('actorId', 'empId fullName role')
        .sort({ createdAt: -1 })
        .limit(15)
        .lean(),
      Task.aggregate([
        { $group: { _id: '$status', count: { $sum: 1 } } },
      ]),
    ]);

    const teams = await Team.find({ _id: { $in: teamPoints.map((t) => t._id) } })
      .select('code name')
      .lean();
    const tMap = new Map(teams.map((t) => [String(t._id), t]));

    res.json({
      success: true,
      data: {
        kpis: {
          totalEmployees,
          activeEmployees,
          totalDepartments,
          totalTeams,
          activeProjects,
          tasksAssigned: tasksTotal,
          tasksCompleted,
          tasksAwaitingApproval,
          overdueTasks,
        },
        teamPerformance: teamPoints.map((t) => ({
          teamId: String(t._id),
          teamName: tMap.get(String(t._id))?.name || 'Team',
          teamCode: tMap.get(String(t._id))?.code || '',
          points: Math.round(t.points * 100) / 100,
          tasksScored: t.count,
        })),
        taskStatusBreakdown: Object.fromEntries(statusBreakdown.map((s) => [s._id, s.count])),
        recentActivity: recentActivity.map((a) => ({
          id: String(a._id),
          action: a.action,
          summary: a.summary,
          entityType: a.entityType,
          actor: a.actorId || null,
          createdAt: a.createdAt,
        })),
      },
    });
  })
);

// Worker Home Dashboard (strictly personal)
router.get(
  '/worker-dashboard',
  asyncHandler(async (req, res) => {
    const now = new Date();
    const endOfDay = new Date(now);
    endOfDay.setHours(23, 59, 59, 999);
    const weekLater = new Date(now.getTime() + 7 * 24 * 60 * 60 * 1000);
    const month = getPeriodBounds('MONTHLY');

    const baseFilter = {
      $or: [{ assigneeIds: req.user!.id }, { primaryAssigneeId: req.user!.id }],
    };

    const [
      user,
      myTasks,
      monthlyRanks,
    ] = await Promise.all([
      User.findById(req.user!.id).select('empId fullName designation totalPoints').lean(),
      Task.find(baseFilter)
        .populate('projectId', 'projectId name category')
        .sort({ deadline: 1, updatedAt: -1 })
        .lean(),
      ScoreLedger.aggregate([
        { $match: { awardedAt: { $gte: month.start, $lte: month.end } } },
        { $group: { _id: '$userId', points: { $sum: '$earnedPoints' } } },
        { $sort: { points: -1 } },
      ]),
    ]);

    const pending = myTasks.filter((t) => ['ASSIGNED', 'ACCEPTED', 'BACKLOG'].includes(t.status));
    const inProgress = myTasks.filter((t) => t.status === 'IN_PROGRESS');
    const awaitingReview = myTasks.filter((t) => t.status === 'SUBMITTED_FOR_REVIEW');
    const revisionRequired = myTasks.filter((t) => t.status === 'REVISION_REQUIRED');
    const blocked = myTasks.filter((t) => t.status === 'BLOCKED');
    const completed = myTasks.filter((t) => t.status === 'COMPLETED');
    const overdue = myTasks.filter(
      (t) =>
        t.deadline &&
        new Date(t.deadline) < now &&
        !['COMPLETED', 'CANCELLED', 'BLOCKED', 'ON_HOLD'].includes(t.status) &&
        !t.isApprovedLeaveProtected
    );
    const upcomingDeadlines = myTasks
      .filter(
        (t) =>
          t.deadline &&
          new Date(t.deadline) >= now &&
          new Date(t.deadline) <= weekLater &&
          !['COMPLETED', 'CANCELLED'].includes(t.status)
      )
      .slice(0, 6);
    const todaysAssignments = myTasks
      .filter(
        (t) =>
          !['COMPLETED', 'CANCELLED'].includes(t.status) &&
          ((t.deadline && new Date(t.deadline) <= endOfDay) ||
            ['IN_PROGRESS', 'ASSIGNED', 'REVISION_REQUIRED'].includes(t.status))
      )
      .slice(0, 6);

    const rankIdx = monthlyRanks.findIndex((r) => String(r._id) === req.user!.id);

    res.json({
      success: true,
      data: {
        greetingName: user?.fullName?.split(' ')[0] || 'Team Member',
        currentPoints: user?.totalPoints || 0,
        monthlyPoints: rankIdx >= 0 ? monthlyRanks[rankIdx].points : 0,
        currentRank: rankIdx >= 0 ? rankIdx + 1 : null,
        totalParticipants: monthlyRanks.length,
        counts: {
          pending: pending.length,
          inProgress: inProgress.length,
          awaitingReview: awaitingReview.length,
          revisionRequired: revisionRequired.length,
          blocked: blocked.length,
          completed: completed.length,
          overdue: overdue.length,
        },
        todaysAssignments: todaysAssignments.map((t) => ({ ...t, id: String(t._id) })),
        upcomingDeadlines: upcomingDeadlines.map((t) => ({ ...t, id: String(t._id) })),
        overdueTasks: overdue.slice(0, 5).map((t) => ({ ...t, id: String(t._id) })),
      },
    });
  })
);

// Comprehensive Admin Analytics with date range filter
router.get(
  '/analytics',
  requireAdmin,
  asyncHandler(async (req, res) => {
    const fromDate = req.query.from ? new Date(String(req.query.from)) : new Date(Date.now() - 30 * 24 * 60 * 60 * 1000);
    const toDate = req.query.to ? new Date(String(req.query.to)) : new Date();
    toDate.setHours(23, 59, 59, 999);

    const [
      employeePerf,
      teamComparison,
      projectReport,
      taskCompletionByCategory,
      overdueList,
      researchStats,
      cvRunStats,
      pointsSummary,
    ] = await Promise.all([
      ScoreLedger.aggregate([
        { $match: { awardedAt: { $gte: fromDate, $lte: toDate } } },
        {
          $group: {
            _id: '$userId',
            totalPoints: { $sum: '$earnedPoints' },
            entries: { $sum: 1 },
            avgQuality: { $avg: '$qualityFactor' },
          },
        },
        { $sort: { totalPoints: -1 } },
        { $limit: 25 },
      ]),
      ScoreLedger.aggregate([
        { $match: { teamId: { $ne: null }, awardedAt: { $gte: fromDate, $lte: toDate } } },
        { $group: { _id: '$teamId', totalPoints: { $sum: '$earnedPoints' }, entries: { $sum: 1 } } },
        { $sort: { totalPoints: -1 } },
      ]),
      Project.find({})
        .select('projectId name category status progress')
        .sort({ progress: -1 })
        .limit(30)
        .lean(),
      Task.aggregate([
        { $match: { createdAt: { $gte: fromDate, $lte: toDate } } },
        {
          $group: {
            _id: '$category',
            total: { $sum: 1 },
            completed: { $sum: { $cond: [{ $eq: ['$status', 'COMPLETED'] }, 1, 0] } },
          },
        },
      ]),
      Task.find({
        deadline: { $lt: new Date() },
        status: { $nin: ['COMPLETED', 'CANCELLED', 'BLOCKED', 'ON_HOLD'] },
        isApprovedLeaveProtected: { $ne: true },
      })
        .populate('primaryAssigneeId', 'empId fullName')
        .populate('projectId', 'projectId name')
        .select('taskId title priority deadline primaryAssigneeId projectId')
        .limit(30)
        .lean(),
      ResearchExperiment.aggregate([{ $group: { _id: '$status', count: { $sum: 1 } } }]),
      TrainingRun.aggregate([{ $group: { _id: '$status', count: { $sum: 1 } } }]),
      ScoreLedger.aggregate([
        { $match: { awardedAt: { $gte: fromDate, $lte: toDate } } },
        { $group: { _id: null, totalPointsAwarded: { $sum: '$earnedPoints' }, transactions: { $sum: 1 } } },
      ]),
    ]);

    const [users, teams] = await Promise.all([
      User.find({ _id: { $in: employeePerf.map((e) => e._id) } })
        .select('empId fullName designation')
        .lean(),
      Team.find({ _id: { $in: teamComparison.map((t) => t._id) } })
        .select('code name')
        .lean(),
    ]);
    const uMap = new Map(users.map((u) => [String(u._id), u]));
    const tMap = new Map(teams.map((t) => [String(t._id), t]));

    res.json({
      success: true,
      data: {
        range: { from: fromDate.toISOString(), to: toDate.toISOString() },
        pointsSummary: pointsSummary[0] || { totalPointsAwarded: 0, transactions: 0 },
        employeePerformance: employeePerf.map((e) => ({
          userId: String(e._id),
          empId: uMap.get(String(e._id))?.empId || '',
          fullName: uMap.get(String(e._id))?.fullName || 'Employee',
          totalPoints: Math.round(e.totalPoints * 100) / 100,
          entries: e.entries,
          avgQuality: Math.round((e.avgQuality || 0) * 100) / 100,
        })),
        teamComparison: teamComparison.map((t) => ({
          teamId: String(t._id),
          teamName: tMap.get(String(t._id))?.name || 'Team',
          totalPoints: Math.round(t.totalPoints * 100) / 100,
          entries: t.entries,
        })),
        projectReports: projectReport.map((p) => ({ ...p, id: String(p._id) })),
        taskCompletionByCategory,
        overdueTasks: overdueList.map((o) => ({ ...o, id: String(o._id) })),
        researchActivity: Object.fromEntries(researchStats.map((r) => [r._id, r.count])),
        cvTrainingRuns: Object.fromEntries(cvRunStats.map((c) => [c._id, c.count])),
      },
    });
  })
);

// CSV Export (injection-safe)
router.get(
  '/export/:type',
  requireAdmin,
  asyncHandler(async (req, res) => {
    const type = req.params.type;
    let csv = '';
    if (type === 'points') {
      const rows = await ScoreLedger.find({})
        .populate('userId', 'empId fullName')
        .populate('taskId', 'taskId title')
        .populate('awardedBy', 'empId fullName')
        .sort({ awardedAt: -1 })
        .limit(5000)
        .lean();
      csv = buildCsv(
        ['Date', 'EmployeeID', 'EmployeeName', 'Type', 'Category', 'TaskID', 'BasePoints', 'QualityFactor', 'EarnedPoints', 'AwardedBy', 'Reason'],
        rows.map((r) => {
          const u = r.userId as unknown as { empId?: string; fullName?: string } | null;
          const t = r.taskId as unknown as { taskId?: string } | null;
          const a = r.awardedBy as unknown as { empId?: string } | null;
          return [
            r.awardedAt,
            u?.empId || '',
            u?.fullName || '',
            r.entryType,
            r.category,
            t?.taskId || '',
            r.basePoints,
            r.qualityFactor,
            r.earnedPoints,
            a?.empId || '',
            r.reason,
          ];
        })
      );
    } else if (type === 'tasks') {
      const rows = await Task.find({})
        .populate('projectId', 'projectId name')
        .populate('primaryAssigneeId', 'empId fullName')
        .sort({ createdAt: -1 })
        .limit(5000)
        .lean();
      csv = buildCsv(
        ['TaskID', 'Title', 'Project', 'Category', 'Priority', 'Status', 'Assignee', 'Deadline', 'Progress', 'BasePoints', 'EarnedPoints'],
        rows.map((t) => {
          const p = t.projectId as unknown as { projectId?: string; name?: string } | null;
          const a = t.primaryAssigneeId as unknown as { empId?: string; fullName?: string } | null;
          return [
            t.taskId,
            t.title,
            p?.name || '',
            t.category,
            t.priority,
            t.status,
            a?.fullName || '',
            t.deadline || '',
            t.progress,
            t.basePoints,
            t.earnedPoints ?? '',
          ];
        })
      );
    } else {
      const rows = await Project.find({}).populate('ownerId', 'empId fullName').sort({ createdAt: -1 }).lean();
      csv = buildCsv(
        ['ProjectID', 'Name', 'Category', 'Status', 'Owner', 'Progress', 'StartDate', 'EndDate'],
        rows.map((p) => {
          const o = p.ownerId as unknown as { fullName?: string } | null;
          return [p.projectId, p.name, p.category, p.status, o?.fullName || '', p.progress, p.startDate || '', p.endDate || ''];
        })
      );
    }

    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="welldropp-${type}-report.csv"`);
    res.send(csv);
  })
);

// Audit Logs (Admin only)
router.get(
  '/audit-logs',
  requireAdmin,
  asyncHandler(async (req, res) => {
    const params = parsePagination(req.query as Record<string, unknown>, 40, 100);
    const filter: Record<string, unknown> = {};
    if (req.query.entityType) filter.entityType = String(req.query.entityType);
    if (req.query.action) filter.action = { $regex: literalSearch(req.query.action), $options: 'i' };

    const [items, total] = await Promise.all([
      AuditLog.find(filter)
        .populate('actorId', 'empId fullName role')
        .sort({ createdAt: -1 })
        .skip(params.skip)
        .limit(params.limit)
        .lean(),
      AuditLog.countDocuments(filter),
    ]);

    res.json({
      success: true,
      data: paginatedResponse(
        items.map((a) => ({ ...a, id: String(a._id) })),
        total,
        params
      ),
    });
  })
);

export const reportsRouter = router;
