import { publicWebLink, literalSearch } from '../../middleware/validate';
import { bindAttachments } from '../files/files.routes';
import { Router } from 'express';
import { z } from 'zod';
import { withTransaction } from '../../config/database';
import { authenticate, requirePasswordChanged } from '../../middleware/auth';
import { canUserAccessProject, canUserAccessTask, getUserProjectIds, requireAdmin } from '../../middleware/authorize';
import { AppError, asyncHandler } from '../../middleware/errorHandler';
import { validate } from '../../middleware/validate';
import { Achievement } from '../../models/Achievement';
import { EmployeeAchievement } from '../../models/EmployeeAchievement';
import { Project } from '../../models/Project';
import { ScoreCategory, ScoreLedger } from '../../models/ScoreLedger';
import { Subtask } from '../../models/Subtask';
import { Task, TaskStatus } from '../../models/Task';
import { TaskComment } from '../../models/TaskComment';
import { TaskStatusHistory } from '../../models/TaskStatusHistory';
import { TaskSubmission } from '../../models/TaskSubmission';
import { TeamMembership } from '../../models/TeamMembership';
import { User } from '../../models/User';
import { emitToAdmins, emitTask, taskAudience, emitToUser } from '../../realtime/socket';
import { generateSequenceId } from '../../utils/idGenerator';
import { isValidObjectId, paginatedResponse, parsePagination } from '../../utils/pagination';
import { calculateEarnedPoints, getBasePointsForComplexity } from '../../utils/scoring';
import { logAudit } from '../audit/audit.service';
import { dispatchNotification, dispatchToAdmins, dispatchToUsers } from '../notifications/notifications.service';
import { recalculateProjectProgress } from '../projects/projects.routes';

function assertEditable(status: TaskStatus) {
  if (['COMPLETED', 'CANCELLED', 'SUBMITTED_FOR_REVIEW'].includes(status))
    throw new AppError(409, 'Task is closed or awaiting review', 'INVALID_STATE');
}

const router = Router();
router.use(authenticate, requirePasswordChanged);

const taskStatuses = [
  'BACKLOG',
  'ASSIGNED',
  'ACCEPTED',
  'IN_PROGRESS',
  'BLOCKED',
  'ON_HOLD',
  'SUBMITTED_FOR_REVIEW',
  'REVISION_REQUIRED',
  'COMPLETED',
  'CANCELLED',
] as const;

const normalizeCategory = (val: string) =>
  val
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 40) || 'SOFTWARE_DEV';

const createTaskSchema = z.object({
  title: z.string().min(2).max(200),
  description: z.string().max(8000).optional().default(''),
  projectId: z.string(),
  sprintId: z.string().nullable().optional(),
  milestoneId: z.string().nullable().optional(),
  category: z.string().min(2).max(40).transform(normalizeCategory).optional().default('SOFTWARE_DEV'),
  priority: z.enum(['LOW', 'MEDIUM', 'HIGH', 'CRITICAL']).optional().default('MEDIUM'),
  status: z.enum(taskStatuses).optional(),
  assigneeIds: z.array(z.string()).optional().default([]),
  primaryAssigneeId: z.string().nullable().optional(),
  reviewerId: z.string().nullable().optional(),
  startDate: z.string().nullable().optional(),
  deadline: z.string().nullable().optional(),
  complexity: z.enum(['VERY_LOW', 'LOW', 'MEDIUM', 'HIGH', 'VERY_HIGH']).optional().default('MEDIUM'),
  estimatedHours: z.number().min(0).max(1000).optional().default(4),
  basePoints: z.number().min(0).max(10000).optional(),
  checklist: z.array(z.object({ text: z.string().min(1).max(300), completed: z.boolean().optional() })).optional().default([]),
  dependencyIds: z.array(z.string()).optional().default([]),
  isApprovedLeaveProtected: z.boolean().optional().default(false),
  recurrence: z
    .object({
      enabled: z.boolean(),
      frequency: z.enum(['DAILY', 'WEEKLY', 'MONTHLY']).default('WEEKLY'),
      interval: z.number().int().min(1).max(30).default(1),
      nextRunAt: z.string().nullable().optional(),
      endDate: z.string().nullable().optional(),
    })
    .optional(),
});

const workerAllowedStatuses = new Set<TaskStatus>([
  'ACCEPTED',
  'IN_PROGRESS',
  'BLOCKED',
]);

async function checkAndGrantAchievements(userId: string) {
  try {
    const [user, completedCount, existingAwards, allAchievements] = await Promise.all([
      User.findById(userId).select('totalPoints').lean(),
      Task.countDocuments({ assigneeIds: userId, status: 'COMPLETED' }),
      EmployeeAchievement.find({ userId }).select('achievementId').lean(),
      Achievement.find({ active: true }).lean(),
    ]);
    if (!user) return;
    const owned = new Set(existingAwards.map((a) => String(a.achievementId)));

    for (const ach of allAchievements) {
      if (owned.has(String(ach._id))) continue;
      let qualified = false;
      if (ach.criteriaType === 'TASKS_COMPLETED' && completedCount >= ach.threshold) qualified = true;
      if (ach.criteriaType === 'TOTAL_POINTS' && (user.totalPoints || 0) >= ach.threshold) qualified = true;
      if (qualified) {
        await EmployeeAchievement.create({
          userId,
          achievementId: ach._id,
          earnedAt: new Date(),
          note: `Automatically unlocked (${ach.criteriaType} >= ${ach.threshold})`,
        }).catch(() => {});
        await dispatchNotification({
          userId,
          type: 'POINTS_AWARDED',
          title: `Badge Unlocked: ${ach.title}`,
          body: ach.description || 'Keep up the great work at Welldropp!',
          data: { screen: 'performance' },
          dedupeKey: `achievement:${String(ach._id)}:${userId}`,
        });
      }
    }
  } catch {
    // Non-blocking achievement unlock
  }
}

router.get(
  '/',
  asyncHandler(async (req, res) => {
    const params = parsePagination(req.query as Record<string, unknown>, 30, 200);
    const filter: Record<string, unknown> = {};

    // Strict server-side isolation: Workers ONLY see tasks assigned to them or reviewed by them
    if (req.user!.role !== 'ADMIN') {
      filter.$or = [
        { assigneeIds: req.user!.id },
        { primaryAssigneeId: req.user!.id },
        ...(req.query.assignedOnly === 'true' ? [] : [{ reviewerId: req.user!.id }]),
      ];
    }

    if (req.query.projectId && isValidObjectId(String(req.query.projectId))) {
      filter.projectId = String(req.query.projectId);
    }
    if (req.query.sprintId && isValidObjectId(String(req.query.sprintId))) {
      filter.sprintId = String(req.query.sprintId);
    }
    if (req.query.status) {
      const statuses = String(req.query.status)
        .split(',')
        .map((s) => s.trim())
        .filter((s) => taskStatuses.includes(s as TaskStatus));
      if (statuses.length === 1) filter.status = statuses[0];
      else if (statuses.length > 1) filter.status = { $in: statuses };
    }
    if (req.query.priority) filter.priority = String(req.query.priority);
    if (req.query.category) filter.category = String(req.query.category);
    if (req.query.assigneeId && req.user!.role === 'ADMIN' && isValidObjectId(String(req.query.assigneeId))) {
      filter.assigneeIds = String(req.query.assigneeId);
    }
    if (req.query.overdue === 'true') {
      filter.deadline = { $lt: new Date() };
      filter.status = { $nin: ['COMPLETED', 'CANCELLED', 'BLOCKED', 'ON_HOLD'] };
      filter.isApprovedLeaveProtected = { $ne: true };
    }
    if (req.query.search && String(req.query.search).trim()) {
      const q = literalSearch(req.query.search);
      const searchCond = [
        { title: { $regex: q, $options: 'i' } },
        { taskId: { $regex: q, $options: 'i' } },
        { description: { $regex: q, $options: 'i' } },
      ];
      if (filter.$or) {
        filter.$and = [{ $or: filter.$or }, { $or: searchCond }];
        delete filter.$or;
      } else {
        filter.$or = searchCond;
      }
    }

    const [tasks, total] = await Promise.all([
      Task.find(filter)
        .select(req.user!.role === 'ADMIN' ? '' : '-dependencyIds')
        .populate('projectId', 'projectId name category status')
        .populate('primaryAssigneeId', 'empId fullName designation avatarUrl')
        .populate('assigneeIds', 'empId fullName designation avatarUrl')
        .populate('reviewerId', 'empId fullName designation')
        .populate('sprintId', 'name status')
        .sort({ updatedAt: -1 })
        .skip(params.skip)
        .limit(params.limit)
        .lean(),
      Task.countDocuments(filter),
    ]);

    res.json({
      success: true,
      data: paginatedResponse(
        tasks.map((t) => ({ ...t, id: String(t._id) })),
        total,
        params
      ),
    });
  })
);

router.post(
  '/',
  requireAdmin,
  validate(createTaskSchema),
  asyncHandler(async (req, res) => {
    if (!isValidObjectId(req.body.projectId)) throw new AppError(400, 'Invalid projectId', 'INVALID_ID');
    const project = await Project.findById(req.body.projectId).lean();
    if (!project) throw new AppError(404, 'Project not found', 'NOT_FOUND');

    const assigneeIds: string[] = Array.from(
      new Set(((req.body.assigneeIds || []) as string[]).filter(isValidObjectId))
    );
    const primaryAssigneeId =
      req.body.primaryAssigneeId && isValidObjectId(req.body.primaryAssigneeId)
        ? req.body.primaryAssigneeId
        : assigneeIds[0] || null;
    if (primaryAssigneeId && !assigneeIds.includes(primaryAssigneeId)) {
      assigneeIds.unshift(primaryAssigneeId);
    }

    const basePoints = getBasePointsForComplexity(req.body.complexity, req.body.basePoints);
    const initialStatus: TaskStatus =
      req.body.status || (assigneeIds.length > 0 ? 'ASSIGNED' : 'BACKLOG');
    if (['COMPLETED', 'SUBMITTED_FOR_REVIEW'].includes(initialStatus))
      throw new AppError(409, 'Use submit and review', 'INVALID_STATE');
    const taskId = await generateSequenceId('task', 'WD-TSK', 4);

    const task = await Task.create({
      taskId,
      title: req.body.title.trim(),
      description: req.body.description || '',
      projectId: project._id,
      sprintId: req.body.sprintId && isValidObjectId(req.body.sprintId) ? req.body.sprintId : null,
      milestoneId: req.body.milestoneId && isValidObjectId(req.body.milestoneId) ? req.body.milestoneId : null,
      category: req.body.category,
      priority: req.body.priority,
      status: initialStatus,
      assigneeIds,
      primaryAssigneeId,
      reviewerId: req.body.reviewerId && isValidObjectId(req.body.reviewerId) ? req.body.reviewerId : req.user!.id,
      startDate: req.body.startDate ? new Date(req.body.startDate) : null,
      deadline: req.body.deadline ? new Date(req.body.deadline) : null,
      complexity: req.body.complexity,
      estimatedHours: req.body.estimatedHours,
      basePoints,
      checklist: (req.body.checklist || []).map((c: { text: string; completed?: boolean }) => ({
        text: c.text,
        completed: Boolean(c.completed),
      })),
      dependencyIds: (req.body.dependencyIds || []).filter(isValidObjectId),
      isApprovedLeaveProtected: req.body.isApprovedLeaveProtected || false,
      recurrence: req.body.recurrence
        ? {
            enabled: req.body.recurrence.enabled,
            frequency: req.body.recurrence.frequency,
            interval: req.body.recurrence.interval,
            nextRunAt: req.body.recurrence.nextRunAt ? new Date(req.body.recurrence.nextRunAt) : null,
            endDate: req.body.recurrence.endDate ? new Date(req.body.recurrence.endDate) : null,
          }
        : { enabled: false },
      createdBy: req.user!.id,
    });

    await TaskStatusHistory.create({
      taskId: task._id,
      fromStatus: null,
      toStatus: initialStatus,
      changedBy: req.user!.id,
      note: 'Task created',
    });

    await recalculateProjectProgress(String(project._id));

    emitTask(task, 'task:created', {
      taskId: String(task._id),
      code: task.taskId,
      projectId: String(project._id),
      status: task.status,
    });

    if (assigneeIds.length > 0) {
      for (const uid of assigneeIds) {
        emitToUser(uid, 'task:assigned', { taskId: String(task._id), title: task.title });
      }
      await dispatchToUsers(assigneeIds, {
        type: 'TASK_ASSIGNED',
        title: `New Task: ${task.title}`,
        body: `${project.name} • ${task.priority} priority • ${task.basePoints} pts`,
        priority: task.priority === 'CRITICAL' || task.priority === 'HIGH' ? 'HIGH' : 'DEFAULT',
        data: { screen: 'task', taskId: String(task._id), projectId: String(project._id) },
        dedupeKey: `task_assigned:${String(task._id)}`,
      });
    }

    await logAudit({
      req,
      action: 'TASK_CREATED',
      entityType: 'Task',
      entityId: String(task._id),
      summary: `Created task ${task.taskId}: ${task.title} (${basePoints} pts)`,
    });

    const populated = await Task.findById(task._id)
      .populate('projectId', 'projectId name category')
      .populate('primaryAssigneeId', 'empId fullName designation')
      .populate('assigneeIds', 'empId fullName designation')
      .lean();

    res.status(201).json({ success: true, data: { ...populated, id: String(task._id) } });
  })
);

router.get(
  '/:id',
  asyncHandler(async (req, res) => {
    if (!isValidObjectId(req.params.id)) throw new AppError(400, 'Invalid task ID', 'INVALID_ID');
    const { allowed, task } = await canUserAccessTask(req.user!.id, req.user!.role, req.params.id);
    if (!task) throw new AppError(404, 'Task not found', 'NOT_FOUND');
    if (!allowed) throw new AppError(403, 'You are not authorized to view this task', 'FORBIDDEN');

    const [fullTask, subtasks, comments, submissions, history] = await Promise.all([
      Task.findById(req.params.id)
        .populate('projectId', 'projectId name category status')
        .populate('sprintId', 'name status startDate endDate')
        .populate('primaryAssigneeId', 'empId fullName designation avatarUrl')
        .populate('assigneeIds', 'empId fullName designation avatarUrl')
        .populate('reviewerId', 'empId fullName designation avatarUrl')
        .populate({
          path: 'dependencyIds', select: 'taskId title status',
          match: req.user!.role === 'ADMIN' ? {} : { $or: [
            { assigneeIds: req.user!.id }, { primaryAssigneeId: req.user!.id }, { reviewerId: req.user!.id },
          ] },
        })
        .lean(),
      Subtask.find({ taskId: req.params.id })
        .populate('assigneeId', 'empId fullName')
        .sort({ order: 1, createdAt: 1 })
        .lean(),
      TaskComment.find({ taskId: req.params.id })
        .populate('authorId', 'empId fullName role avatarUrl designation')
        .sort({ createdAt: 1 })
        .lean(),
      TaskSubmission.find({ taskId: req.params.id })
        .populate('submittedBy', 'empId fullName avatarUrl')
        .populate('reviewedBy', 'empId fullName')
        .sort({ createdAt: -1 })
        .lean(),
      TaskStatusHistory.find({ taskId: req.params.id })
        .populate('changedBy', 'empId fullName role')
        .sort({ createdAt: -1 })
        .limit(40)
        .lean(),
    ]);

    res.json({
      success: true,
      data: {
        task: { ...fullTask, id: String(fullTask!._id) },
        subtasks: subtasks.map((s) => ({ ...s, id: String(s._id) })),
        comments: comments.map((c) => ({ ...c, id: String(c._id) })),
        submissions: submissions.map((s) => ({ ...s, id: String(s._id) })),
        history: history.map((h) => ({ ...h, id: String(h._id) })),
      },
    });
  })
);

// Admin update / edit / status / points / checklist
router.patch(
  '/:id',
  requireAdmin,
  validate(createTaskSchema.partial().extend({ progress: z.number().min(0).max(100).optional() })),
  asyncHandler(async (req, res) => {
    if (!isValidObjectId(req.params.id)) throw new AppError(400, 'Invalid task ID', 'INVALID_ID');
    const existing = await Task.findById(req.params.id);
    if (!existing) throw new AppError(404, 'Task not found', 'NOT_FOUND');

    if ((req.body.status && req.body.status !== existing.status) || req.body.assigneeIds || req.body.primaryAssigneeId) {
      assertEditable(existing.status);
      if (req.body.status === 'SUBMITTED_FOR_REVIEW') throw new AppError(409, 'Use submit', 'INVALID_STATE');
    }
    const prevStatus = existing.status;
    const prevAssignees = new Set((existing.assigneeIds || []).map(String));

    const update: Record<string, unknown> = { ...req.body };
    if (req.body.startDate !== undefined) update.startDate = req.body.startDate ? new Date(req.body.startDate) : null;
    if (req.body.deadline !== undefined) {
      update.deadline = req.body.deadline ? new Date(req.body.deadline) : null;
      update.deadlineReminderSent = false;
      update.overdueAlertSent = false;
    }
    if (req.body.complexity && req.body.basePoints === undefined) {
      update.basePoints = getBasePointsForComplexity(req.body.complexity);
    }

    // Prevent bypassing the approval ledger when transitioning to COMPLETED via generic PATCH
    if (req.body.status === 'COMPLETED' && existing.status !== 'COMPLETED') {
      throw new AppError(
        400,
        'Use the /review endpoint to approve and complete a task with an auditable quality rating.',
        'USE_REVIEW_ENDPOINT'
      );
    }

    Object.assign(existing, update);
    await existing.save();

    if (req.body.status && req.body.status !== prevStatus) {
      await TaskStatusHistory.create({
        taskId: existing._id,
        fromStatus: prevStatus,
        toStatus: req.body.status,
        changedBy: req.user!.id,
        note: 'Updated by administrator',
      });
    }

    await recalculateProjectProgress(String(existing.projectId));

    emitTask(existing, 'task:updated', {
      taskId: String(existing._id),
      status: existing.status,
      progress: existing.progress,
    });

    // Notify newly added assignees
    const newAssignees = (existing.assigneeIds || [])
      .map(String)
      .filter((id) => !prevAssignees.has(id));
    if (newAssignees.length) {
      await dispatchToUsers(newAssignees, {
        type: 'TASK_REASSIGNED',
        title: `Assigned: ${existing.title}`,
        body: `Task ${existing.taskId} has been assigned to you (${existing.basePoints} pts).`,
        priority: existing.priority === 'CRITICAL' ? 'HIGH' : 'DEFAULT',
        data: { screen: 'task', taskId: String(existing._id) },
      });
    }

    res.json({ success: true, data: { ...existing.toObject(), id: String(existing._id) } });
  })
);

// Dedicated reassignment endpoint
router.post(
  '/:id/reassign',
  requireAdmin,
  validate(
    z.object({
      assigneeIds: z.array(z.string()).min(1),
      primaryAssigneeId: z.string().optional(),
      note: z.string().max(500).optional().default('Reassigned by admin'),
    })
  ),
  asyncHandler(async (req, res) => {
    if (!isValidObjectId(req.params.id)) throw new AppError(400, 'Invalid task ID', 'INVALID_ID');
    const task = await Task.findById(req.params.id);
    if (!task) throw new AppError(404, 'Task not found', 'NOT_FOUND');

    const assigneeIds: string[] = Array.from(
      new Set((req.body.assigneeIds as string[]).filter(isValidObjectId))
    );
    if (!assigneeIds.length) throw new AppError(400, 'At least one valid assigneeId is required', 'VALIDATION_ERROR');
    const primaryAssigneeId =
      req.body.primaryAssigneeId && isValidObjectId(req.body.primaryAssigneeId)
        ? req.body.primaryAssigneeId
        : assigneeIds[0];

    assertEditable(task.status);
    task.assigneeIds = assigneeIds as unknown as typeof task.assigneeIds;
    task.primaryAssigneeId = primaryAssigneeId as unknown as typeof task.primaryAssigneeId;
    if (task.status === 'BACKLOG') task.status = 'ASSIGNED';
    await task.save();

    await TaskStatusHistory.create({
      taskId: task._id,
      fromStatus: task.status,
      toStatus: task.status,
      changedBy: req.user!.id,
      note: `Reassigned: ${req.body.note}`,
    });

    await dispatchToUsers(assigneeIds, {
      type: 'TASK_REASSIGNED',
      title: `Task Reassigned: ${task.title}`,
      body: `${task.taskId} • ${req.body.note}`,
      priority: 'HIGH',
      data: { screen: 'task', taskId: String(task._id) },
    });

    await logAudit({
      req,
      action: 'TASK_REASSIGNED',
      entityType: 'Task',
      entityId: String(task._id),
      summary: `Reassigned ${task.taskId}: ${req.body.note}`,
    });

    res.json({ success: true, data: { ...task.toObject(), id: String(task._id) } });
  })
);

// Duplicate task
router.post(
  '/:id/duplicate',
  requireAdmin,
  asyncHandler(async (req, res) => {
    if (!isValidObjectId(req.params.id)) throw new AppError(400, 'Invalid task ID', 'INVALID_ID');
    const src = await Task.findById(req.params.id).lean();
    if (!src) throw new AppError(404, 'Task not found', 'NOT_FOUND');
    const taskId = await generateSequenceId('task', 'WD-TSK', 4);
    const copy = await Task.create({
      taskId,
      title: `${src.title} (Copy)`,
      description: src.description,
      projectId: src.projectId,
      sprintId: src.sprintId,
      category: src.category,
      priority: src.priority,
      status: 'BACKLOG',
      complexity: src.complexity,
      estimatedHours: src.estimatedHours,
      basePoints: src.basePoints,
      checklist: (src.checklist || []).map((c: { text: string }) => ({ text: c.text, completed: false })),
      createdBy: req.user!.id,
    });
    res.status(201).json({ success: true, data: { ...copy.toObject(), id: String(copy._id) } });
  })
);

// Worker / authorized status & progress update (NEVER permits COMPLETED or point editing!)
router.patch(
  '/:id/progress',
  validate(
    z.object({
      status: z.enum(taskStatuses).optional(),
      progress: z.number().min(0).max(100).optional(),
      checklist: z
        .array(z.object({ _id: z.string().optional(), text: z.string().min(1), completed: z.boolean() }))
        .optional(),
      note: z.string().max(500).optional().default(''),
    })
  ),
  asyncHandler(async (req, res) => {
    if (!isValidObjectId(req.params.id)) throw new AppError(400, 'Invalid task ID', 'INVALID_ID');
    const { allowed } = await canUserAccessTask(req.user!.id, req.user!.role, req.params.id);
    if (!allowed) throw new AppError(403, 'Not authorized to update this task', 'FORBIDDEN');

    const task = await Task.findById(req.params.id);
    if (!task) throw new AppError(404, 'Task not found', 'NOT_FOUND');

    assertEditable(task.status);
    if (['SUBMITTED_FOR_REVIEW', 'COMPLETED'].includes(req.body.status) && req.user!.role === 'ADMIN')
      throw new AppError(409, 'Use submit and review', 'INVALID_STATE');
    if (req.body.status && req.user!.role !== 'ADMIN') {
      if (req.body.status === 'COMPLETED' || req.body.status === 'CANCELLED') {
        throw new AppError(
          403,
          'Workers cannot approve or complete tasks directly. Submit work for admin review.',
          'APPROVAL_FORBIDDEN'
        );
      }
      if (!workerAllowedStatuses.has(req.body.status)) {
        throw new AppError(403, `Status transition to ${req.body.status} requires admin permission`, 'FORBIDDEN');
      }
    }

    const prevStatus = task.status;
    if (req.body.status) {
      task.status = req.body.status;
      if (req.body.status === 'ACCEPTED' && !task.acceptedAt) task.acceptedAt = new Date();
      if (req.body.status === 'IN_PROGRESS' && !task.startedAt) task.startedAt = new Date();
    }
    if (req.body.progress !== undefined) task.progress = req.body.progress;
    if (req.body.checklist) {
      task.checklist = req.body.checklist.map((item: { text: string; completed: boolean }) => ({
        text: item.text,
        completed: item.completed,
        completedBy: item.completed ? req.user!.id : null,
        completedAt: item.completed ? new Date() : null,
      })) as unknown as typeof task.checklist;
    }

    await task.save();

    if (req.body.status && req.body.status !== prevStatus) {
      await TaskStatusHistory.create({
        taskId: task._id,
        fromStatus: prevStatus,
        toStatus: req.body.status,
        changedBy: req.user!.id,
        note: req.body.note || `Status changed to ${req.body.status}`,
      });
    }

    const projectProgress = await recalculateProjectProgress(String(task.projectId));
    emitTask(task, 'task:updated', {
      taskId: String(task._id),
      status: task.status,
      progress: task.progress,
      projectProgress,
    });

    res.json({ success: true, data: { ...task.toObject(), id: String(task._id), projectProgress } });
  })
);

// Blocker reporting
router.post(
  '/:id/blocker',
  validate(z.object({ reason: z.string().min(3).max(1000) })),
  asyncHandler(async (req, res) => {
    if (!isValidObjectId(req.params.id)) throw new AppError(400, 'Invalid task ID', 'INVALID_ID');
    const { allowed } = await canUserAccessTask(req.user!.id, req.user!.role, req.params.id);
    if (!allowed) throw new AppError(403, 'Not authorized', 'FORBIDDEN');

    const task = await Task.findById(req.params.id);
    if (!task) throw new AppError(404, 'Task not found', 'NOT_FOUND');

    assertEditable(task.status);
    const prevStatus = task.status;
    task.status = 'BLOCKED';
    task.blocker = {
      reason: req.body.reason,
      reportedBy: req.user!.id as unknown as typeof task.createdBy,
      reportedAt: new Date(),
      resolved: false,
      resolvedAt: null,
      resolutionNote: '',
    };
    await task.save();

    await TaskStatusHistory.create({
      taskId: task._id,
      fromStatus: prevStatus,
      toStatus: 'BLOCKED',
      changedBy: req.user!.id,
      note: `Blocker: ${req.body.reason}`,
    });

    emitToAdmins('task:blocker', { taskId: String(task._id), title: task.title, reason: req.body.reason });
    await dispatchToAdmins(
      {
        type: 'TASK_BLOCKER',
        title: `Blocker: ${task.taskId}`,
        body: `${req.user!.fullName} reported: ${req.body.reason}`,
        priority: 'HIGH',
        data: { screen: 'task', taskId: String(task._id) },
      },
      req.user!.id
    );

    res.json({ success: true, data: { ...task.toObject(), id: String(task._id) } });
  })
);

// Resolve blocker (Admin)
router.post(
  '/:id/blocker/resolve',
  requireAdmin,
  validate(z.object({ resolutionNote: z.string().max(1000).optional().default('Resolved') })),
  asyncHandler(async (req, res) => {
    if (!isValidObjectId(req.params.id)) throw new AppError(400, 'Invalid task ID', 'INVALID_ID');
    const task = await Task.findById(req.params.id);
    if (!task) throw new AppError(404, 'Task not found', 'NOT_FOUND');
    if (task.blocker) {
      task.blocker.resolved = true;
      task.blocker.resolvedAt = new Date();
      task.blocker.resolutionNote = req.body.resolutionNote;
    }
    if (task.status === 'BLOCKED') task.status = 'IN_PROGRESS';
    await task.save();
    res.json({ success: true, data: { ...task.toObject(), id: String(task._id) } });
  })
);

// Deadline extension request
router.post(
  '/:id/extension-request',
  validate(
    z.object({
      requestedDeadline: z.string(),
      reason: z.string().min(5).max(1000),
    })
  ),
  asyncHandler(async (req, res) => {
    if (!isValidObjectId(req.params.id)) throw new AppError(400, 'Invalid task ID', 'INVALID_ID');
    const { allowed } = await canUserAccessTask(req.user!.id, req.user!.role, req.params.id);
    if (!allowed) throw new AppError(403, 'Not authorized', 'FORBIDDEN');

    const requestedDate = new Date(req.body.requestedDeadline);
    if (Number.isNaN(requestedDate.getTime())) {
      throw new AppError(400, 'Invalid requestedDeadline date', 'VALIDATION_ERROR');
    }

    const task = await Task.findByIdAndUpdate(
      req.params.id,
      {
        $push: {
          extensionRequests: {
            requestedBy: req.user!.id,
            requestedDeadline: requestedDate,
            reason: req.body.reason,
            status: 'PENDING',
            createdAt: new Date(),
          },
        },
      },
      { new: true }
    ).lean();
    if (!task) throw new AppError(404, 'Task not found', 'NOT_FOUND');

    await dispatchToAdmins(
      {
        type: 'EXTENSION_REQUESTED',
        title: `Extension Request: ${task.taskId}`,
        body: `${req.user!.fullName} requested until ${requestedDate.toISOString().slice(0, 10)}`,
        priority: 'HIGH',
        data: { screen: 'task', taskId: String(task._id) },
      },
      req.user!.id
    );

    res.status(201).json({ success: true, data: task.extensionRequests });
  })
);

// Admin decide extension request
router.post(
  '/:id/extension-request/:requestId/decide',
  requireAdmin,
  validate(z.object({ decision: z.enum(['APPROVED', 'REJECTED']), reviewNote: z.string().max(500).optional().default('') })),
  asyncHandler(async (req, res) => {
    if (!isValidObjectId(req.params.id) || !isValidObjectId(req.params.requestId)) {
      throw new AppError(400, 'Invalid ID', 'INVALID_ID');
    }
    const task = await Task.findById(req.params.id);
    if (!task) throw new AppError(404, 'Task not found', 'NOT_FOUND');

    const ext = task.extensionRequests.find((r: { _id?: unknown }) => String(r._id) === req.params.requestId);
    if (!ext) throw new AppError(404, 'Extension request not found', 'NOT_FOUND');

    ext.status = req.body.decision;
    ext.reviewedBy = req.user!.id as unknown as typeof task.createdBy;
    ext.reviewedAt = new Date();
    ext.reviewNote = req.body.reviewNote;
    if (req.body.decision === 'APPROVED') {
      task.deadline = ext.requestedDeadline;
      task.deadlineReminderSent = false;
      task.overdueAlertSent = false;
    }
    await task.save();

    await dispatchNotification({
      userId: String(ext.requestedBy),
      type: 'EXTENSION_DECISION',
      title: `Extension ${req.body.decision}: ${task.taskId}`,
      body: req.body.reviewNote || `Your deadline extension request was ${req.body.decision.toLowerCase()}.`,
      data: { screen: 'task', taskId: String(task._id) },
    });

    res.json({ success: true, data: { ...task.toObject(), id: String(task._id) } });
  })
);

// Subtasks
router.post(
  '/:id/subtasks',
  validate(z.object({ title: z.string().min(1).max(200), assigneeId: z.string().nullable().optional() })),
  asyncHandler(async (req, res) => {
    if (!isValidObjectId(req.params.id)) throw new AppError(400, 'Invalid task ID', 'INVALID_ID');
    const { allowed } = await canUserAccessTask(req.user!.id, req.user!.role, req.params.id);
    if (!allowed) throw new AppError(403, 'Not authorized', 'FORBIDDEN');
    const sub = await Subtask.create({
      taskId: req.params.id,
      title: req.body.title,
      assigneeId: req.body.assigneeId && isValidObjectId(req.body.assigneeId) ? req.body.assigneeId : null,
      createdBy: req.user!.id,
    });
    res.status(201).json({ success: true, data: { ...sub.toObject(), id: String(sub._id) } });
  })
);

router.patch(
  '/:id/subtasks/:subtaskId',
  validate(z.object({ status: z.enum(['TODO', 'IN_PROGRESS', 'DONE']), title: z.string().min(1).max(200).optional() })),
  asyncHandler(async (req, res) => {
    if (!isValidObjectId(req.params.id) || !isValidObjectId(req.params.subtaskId)) {
      throw new AppError(400, 'Invalid ID', 'INVALID_ID');
    }
    const { allowed } = await canUserAccessTask(req.user!.id, req.user!.role, req.params.id);
    if (!allowed) throw new AppError(403, 'Not authorized', 'FORBIDDEN');
    const sub = await Subtask.findOneAndUpdate(
      { _id: req.params.subtaskId, taskId: req.params.id },
      {
        $set: {
          ...req.body,
          completedAt: req.body.status === 'DONE' ? new Date() : null,
        },
      },
      { new: true }
    ).lean();
    if (!sub) throw new AppError(404, 'Subtask not found', 'NOT_FOUND');
    res.json({ success: true, data: { ...sub, id: String(sub._id) } });
  })
);

// Comments (supports mentions)
router.post(
  '/:id/comments',
  validate(
    z.object({
      body: z.string().min(1).max(4000),
      mentionUserIds: z.array(z.string()).optional().default([]),
      attachments: z
        .array(
          z.object({
            name: z.string(),
            url: z.string(),
            mimeType: z.string(),
            sizeBytes: z.number(),
          })
        )
        .optional()
        .default([]),
    })
  ),
  asyncHandler(async (req, res) => {
    if (!isValidObjectId(req.params.id)) throw new AppError(400, 'Invalid task ID', 'INVALID_ID');
    const { allowed, task } = await canUserAccessTask(req.user!.id, req.user!.role, req.params.id);
    if (!task) throw new AppError(404, 'Task not found', 'NOT_FOUND');
    if (!allowed) throw new AppError(403, 'Not authorized', 'FORBIDDEN');

    const mentionIds = (req.body.mentionUserIds || []).filter(isValidObjectId);
    const audience = taskAudience(task);
    if (mentionIds.some((id: string) => !audience.includes(id) && id !== req.user!.id)) {
      const others = [...new Set<string>(mentionIds)].filter(id => !audience.includes(id));
      if (await User.countDocuments({ _id: { $in: others }, role: 'ADMIN', status: 'ACTIVE' }) !== others.length)
        throw new AppError(403, 'Mention requires task access', 'FORBIDDEN');
    }
    const comment = await withTransaction(async session => {
      const attachments = await bindAttachments(req.body.attachments, req.user!.id, req.params.id, session);
      const [saved] = await TaskComment.create([{
        taskId: req.params.id,
        authorId: req.user!.id,
        body: req.body.body,
        mentionUserIds: mentionIds,
        attachments,
      }], { session });
      return saved;
    });

    const populated = await TaskComment.findById(comment._id)
      .populate('authorId', 'empId fullName role avatarUrl designation')
      .lean();

    emitTask(task, 'task:comment', {
      taskId: req.params.id,
      comment: { ...populated, id: String(comment._id) },
    });

    if (mentionIds.length) {
      await dispatchToUsers(
        mentionIds.filter((id: string) => id !== req.user!.id),
        {
          type: 'MENTION',
          title: `Mentioned in ${String(task.taskId)}`,
          body: `${req.user!.fullName}: ${req.body.body.slice(0, 120)}`,
          data: { screen: 'task', taskId: req.params.id },
        }
      );
    }

    res.status(201).json({ success: true, data: { ...populated, id: String(comment._id) } });
  })
);

// Submit completed work for review (supports offline sync idempotencyKey!)
router.post(
  '/:id/submit',
  validate(
    z.object({
      summary: z.string().min(5).max(4000),
      evidenceLinks: z.array(z.string().max(1000).refine(publicWebLink, 'Use a public HTTPS link')).max(20).optional().default([]),
      attachments: z
        .array(
          z.object({
            name: z.string(),
            url: z.string(),
            storageKey: z.string().optional(),
            storageProvider: z.enum(['s3', 'local']).optional(),
            mimeType: z.string(),
            sizeBytes: z.number(),
          })
        )
        .optional()
        .default([]),
      idempotencyKey: z.string().max(128).optional(),
    })
  ),
  asyncHandler(async (req, res) => {
    if (!isValidObjectId(req.params.id)) throw new AppError(400, 'Invalid task ID', 'INVALID_ID');
    const { allowed } = await canUserAccessTask(req.user!.id, req.user!.role, req.params.id);
    if (!allowed) throw new AppError(403, 'Not authorized to submit this task', 'FORBIDDEN');

    const uid = req.user!.id;
    const key: string | null = req.body.idempotencyKey || null;
    const result = await withTransaction(async session => {
      if (!session) throw new AppError(503, 'Transactions required', 'TRANSACTIONS_REQUIRED');
      const task = await Task.findById(req.params.id).session(session);
      if (!task) throw new AppError(404, 'Task not found', 'NOT_FOUND');
      if (req.user!.role !== 'ADMIN' && String(task.primaryAssigneeId) !== uid &&
          !task.assigneeIds.some(id => String(id) === uid))
        throw new AppError(403, 'Assignment required', 'FORBIDDEN');
      if (key) {
        const existing = await TaskSubmission.findOne({ submittedBy: uid, idempotencyKey: key }).session(session);
        if (existing) {
          if (String(existing.taskId) !== String(task._id) || existing.summary !== req.body.summary.trim() ||
              JSON.stringify(existing.evidenceLinks) !== JSON.stringify(req.body.evidenceLinks) ||
              JSON.stringify(existing.attachments.map(a => a.url)) !== JSON.stringify(req.body.attachments.map((a: { url: string }) => a.url)))
            throw new AppError(409, 'Request key already used', 'KEY_CONFLICT');
          return { task, submission: existing, replay: true };
        }
      }
      if (['COMPLETED', 'CANCELLED', 'SUBMITTED_FOR_REVIEW'].includes(task.status) ||
          await TaskSubmission.exists({ taskId: task._id, status: 'PENDING_REVIEW' }).session(session))
        throw new AppError(409, 'Task cannot accept another submission', 'INVALID_STATE');

      // Serialize competing requests on the same task before inserting any dependent rows.
      const prevStatus = task.status;
      task.status = 'SUBMITTED_FOR_REVIEW';
      task.progress = Math.max(task.progress, 95);
      task.submittedAt = new Date();
      await task.save({ session });
      const attachments = await bindAttachments(req.body.attachments, uid, req.params.id, session);
      const [submission] = await TaskSubmission.create([{
        taskId: task._id, submittedBy: uid, summary: req.body.summary, evidenceLinks: req.body.evidenceLinks,
        attachments, idempotencyKey: key, status: 'PENDING_REVIEW',
      }], { session });
      await TaskStatusHistory.create([{
        taskId: task._id, fromStatus: prevStatus, toStatus: task.status, changedBy: uid,
        note: 'Work submitted for review',
      }], { session });
      return { task, submission, replay: false };
    });
    const { task, submission } = result;
    if (result.replay) {
      res.json({ success: true, data: { ...submission.toObject(), id: String(submission._id), deduplicated: true } });
      return;
    }

    emitToAdmins('task:submitted', {
      taskId: String(task._id),
      code: task.taskId,
      title: task.title,
      submittedBy: req.user!.fullName,
    });

    await dispatchToAdmins(
      {
        type: 'TASK_SUBMITTED',
        title: `Submission: ${task.taskId}`,
        body: `${req.user!.fullName} submitted "${task.title}" for approval.`,
        priority: 'HIGH',
        data: { screen: 'task', taskId: String(task._id) },
      },
      req.user!.id
    );

    await logAudit({
      req,
      action: 'TASK_SUBMITTED',
      entityType: 'TaskSubmission',
      entityId: String(submission._id),
      summary: `${req.user!.empId} submitted task ${task.taskId} for review`,
    });

    res.status(201).json({ success: true, data: { ...submission.toObject(), id: String(submission._id) } });
  })
);

// ATOMIC Admin review, approval/revision/rejection & immutable points ledger award
router.post(
  '/:id/review',
  requireAdmin,
  validate(
    z.object({
      decision: z.enum(['APPROVE', 'REVISION_REQUIRED', 'REJECT']),
      qualityRating: z
        .enum(['EXCELLENT', 'MEETS_EXPECTATIONS', 'MINOR_CORRECTIONS', 'NOT_ACCEPTED'])
        .optional(),
      reviewNotes: z.string().max(3000).optional().default(''),
      submissionId: z.string().optional(),
      customBasePoints: z.number().min(0).max(10000).optional(),
    })
  ),
  asyncHandler(async (req, res) => {
    if (!isValidObjectId(req.params.id)) throw new AppError(400, 'Invalid task ID', 'INVALID_ID');

    const { decision, reviewNotes, submissionId, customBasePoints } = req.body;
    const qualityRating =
      decision === 'APPROVE'
        ? req.body.qualityRating || 'MEETS_EXPECTATIONS'
        : 'NOT_ACCEPTED';

    if (decision === 'APPROVE' && qualityRating === 'NOT_ACCEPTED') {
      throw new AppError(400, 'Approved tasks must have a passing quality rating', 'INVALID_QUALITY_RATING');
    }

    const result = await withTransaction(async (session) => {
      const task = await Task.findById(req.params.id).session(session);
      if (!task) throw new AppError(404, 'Task not found', 'NOT_FOUND');

      if (decision === 'APPROVE' && task.status === 'COMPLETED') {
        throw new AppError(409, 'This task has already been approved and scored', 'ALREADY_APPROVED');
      }

      const pending = await TaskSubmission.find({ taskId: task._id, status: 'PENDING_REVIEW' })
        .limit(2).session(session);
      const submission = pending[0];
      if (task.status !== 'SUBMITTED_FOR_REVIEW' || pending.length !== 1 ||
          (submissionId && String(submission._id) !== submissionId))
        throw new AppError(409, 'A single current submission is required', 'STALE_REVIEW');
      if (String(submission.submittedBy) === req.user!.id)
        throw new AppError(403, 'Another administrator must review your submission', 'SELF_REVIEW');

      const prevStatus = task.status;
      const basePoints = customBasePoints !== undefined ? customBasePoints : task.basePoints;
      const { qualityFactor, earnedPoints } = calculateEarnedPoints(basePoints, qualityRating);

      const awardedEntries: unknown[] = [];

      if (decision === 'APPROVE') {
        task.status = 'COMPLETED';
        task.progress = 100;
        task.completedAt = new Date();
        task.qualityRating = qualityRating;
        task.qualityFactor = qualityFactor;
        task.earnedPoints = earnedPoints;
        await task.save({ session });

        if (submission) {
          submission.status = 'APPROVED';
          submission.reviewedBy = req.user!.id as unknown as typeof task.createdBy;
          submission.reviewedAt = new Date();
          submission.qualityRating = qualityRating;
          submission.qualityFactor = qualityFactor;
          submission.awardedPoints = earnedPoints;
          submission.reviewNotes = reviewNotes;
          await submission.save({ session });
        }

        // Award points to all unique assignees with strict idempotency keys
        const recipients = Array.from(
          new Set(
            [
              ...(task.assigneeIds || []).map(String),
              ...(task.primaryAssigneeId ? [String(task.primaryAssigneeId)] : []),
            ].filter(Boolean)
          )
        );

        const timely =
          !task.deadline ||
          Boolean(task.isApprovedLeaveProtected) ||
          (task.submittedAt ? task.submittedAt <= task.deadline : new Date() <= task.deadline);

        for (const recipientId of recipients) {
          const primaryMembership = await TeamMembership.findOne({
            userId: recipientId,
            active: true,
          })
            .sort({ isPrimary: -1 })
            .select('teamId')
            .session(session)
            .lean();

          const idempotencyKey = `task_approval:${String(task._id)}:${recipientId}`;
          const existingLedger = await ScoreLedger.findOne({ idempotencyKey }).session(session).lean();
          if (existingLedger) {
            throw new AppError(409, 'Duplicate score transaction prevented', 'DUPLICATE_SCORE_TRANSACTION');
          }

          const scoreCategory: ScoreCategory = (task.category as ScoreCategory) || 'SOFTWARE_DEV';
          const [entry] = await ScoreLedger.create(
            [
              {
                userId: recipientId,
                taskId: task._id,
                submissionId: submission?._id || null,
                projectId: task.projectId,
                teamId: primaryMembership?.teamId || null,
                entryType: 'TASK_APPROVAL',
                category: scoreCategory,
                basePoints,
                qualityRating,
                qualityFactor,
                earnedPoints,
                timely,
                reason: `Approved task ${task.taskId} (${qualityRating.replace(/_/g, ' ')})`,
                awardedBy: req.user!.id,
                idempotencyKey,
                awardedAt: new Date(),
              },
            ],
            { session: session || undefined }
          );

          await User.findByIdAndUpdate(
            recipientId,
            { $inc: { totalPoints: earnedPoints } },
            { session: session || undefined }
          );

          awardedEntries.push({ userId: recipientId, earnedPoints, ledgerId: String(entry._id) });
        }
      } else {
        task.status = decision === 'REVISION_REQUIRED' ? 'REVISION_REQUIRED' : 'IN_PROGRESS';
        task.qualityRating = 'NOT_ACCEPTED';
        task.qualityFactor = 0;
        task.earnedPoints = 0;
        task.progress = Math.min(task.progress, 80);
        await task.save({ session });

        if (submission) {
          submission.status = decision === 'REVISION_REQUIRED' ? 'REVISION_REQUIRED' : 'REJECTED';
          submission.reviewedBy = req.user!.id as unknown as typeof task.createdBy;
          submission.reviewedAt = new Date();
          submission.qualityRating = 'NOT_ACCEPTED';
          submission.qualityFactor = 0;
          submission.awardedPoints = 0;
          submission.reviewNotes = reviewNotes;
          await submission.save({ session });
        }
      }

      await TaskStatusHistory.create(
        [
          {
            taskId: task._id,
            fromStatus: prevStatus,
            toStatus: task.status,
            changedBy: req.user!.id,
            note: reviewNotes || `Review decision: ${decision}`,
          },
        ],
        { session: session || undefined }
      );

      return { task, submission, awardedEntries, earnedPoints, qualityFactor };
    });

    await recalculateProjectProgress(String(result.task.projectId));

    const recipientIds = (result.task.assigneeIds || []).map(String);
    if (decision === 'APPROVE') {
      for (const uid of recipientIds) {
        emitToUser(uid, 'points:awarded', {
          taskId: String(result.task._id),
          earnedPoints: result.earnedPoints,
          qualityRating,
        });
        await checkAndGrantAchievements(uid);
      }
      await dispatchToUsers(recipientIds, {
        type: 'TASK_APPROVED',
        title: `Approved: ${result.task.title} (+${result.earnedPoints} pts)`,
        body: `Rated ${qualityRating.replace(/_/g, ' ')} (${result.qualityFactor}x). ${reviewNotes}`,
        priority: 'HIGH',
        data: { screen: 'task', taskId: String(result.task._id) },
      });
    } else {
      await dispatchToUsers(recipientIds, {
        type: decision === 'REVISION_REQUIRED' ? 'TASK_REVISION_REQUIRED' : 'TASK_REJECTED',
        title:
          decision === 'REVISION_REQUIRED'
            ? `Revision Required: ${result.task.taskId}`
            : `Submission Rejected: ${result.task.taskId}`,
        body: reviewNotes || 'Please review the feedback and resubmit.',
        priority: 'HIGH',
        data: { screen: 'task', taskId: String(result.task._id) },
      });
    }

    emitTask(result.task, 'task:reviewed', {
      taskId: String(result.task._id),
      decision,
      status: result.task.status,
      earnedPoints: decision === 'APPROVE' ? result.earnedPoints : 0,
    });

    await logAudit({
      req,
      action: `TASK_REVIEW_${decision}`,
      entityType: 'Task',
      entityId: String(result.task._id),
      summary: `${decision} ${result.task.taskId} (${qualityRating}, ${decision === 'APPROVE' ? result.earnedPoints : 0} pts)`,
      metadata: { decision, qualityRating, earnedPoints: result.earnedPoints },
    });

    res.json({
      success: true,
      data: {
        task: { ...result.task.toObject(), id: String(result.task._id) },
        qualityRating,
        qualityFactor: result.qualityFactor,
        earnedPoints: decision === 'APPROVE' ? result.earnedPoints : 0,
        awardedEntries: result.awardedEntries,
      },
    });
  })
);

// Admin delete task (protects immutable score ledger entries on completed scored tasks)
router.delete(
  '/:id',
  requireAdmin,
  asyncHandler(async (req, res) => {
    if (!isValidObjectId(req.params.id)) throw new AppError(400, 'Invalid task ID', 'INVALID_ID');
    const task = await Task.findById(req.params.id).lean();
    if (!task) throw new AppError(404, 'Task not found', 'NOT_FOUND');

    const ledgerCount = await ScoreLedger.countDocuments({ taskId: task._id });
    if (ledgerCount > 0) {
      throw new AppError(
        409,
        'This task has immutable performance score entries and cannot be deleted.',
        'TASK_HAS_SCORES'
      );
    }

    await withTransaction(async session => {
      const removed = await Task.deleteOne({ _id: task._id, __v: task.__v, status: { $ne: 'COMPLETED' } }, { session: session ?? undefined });
      if (!removed.deletedCount || await ScoreLedger.exists({ taskId: task._id }).session(session))
        throw new AppError(409, 'Task changed or scored', 'STALE_WRITE');
      await Subtask.deleteMany({ taskId: task._id }, { session: session ?? undefined });
      await TaskComment.deleteMany({ taskId: task._id }, { session: session ?? undefined });
      await TaskSubmission.deleteMany({ taskId: task._id }, { session: session ?? undefined });
      await TaskStatusHistory.deleteMany({ taskId: task._id }, { session: session ?? undefined });
    });

    await recalculateProjectProgress(String(task.projectId));

    emitTask(task, 'task:deleted', {
      taskId: String(task._id),
      code: task.taskId,
      projectId: String(task.projectId),
    });

    await logAudit({
      req,
      action: 'TASK_DELETED',
      entityType: 'Task',
      entityId: String(task._id),
      summary: `Deleted task ${task.taskId}: ${task.title}`,
    });

    res.json({ success: true, data: { deleted: true, id: String(task._id), taskId: task.taskId } });
  })
);

export const tasksRouter = router;
