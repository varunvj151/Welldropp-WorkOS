import { publicWebLink, literalSearch } from '../../middleware/validate';
import { withTransaction } from '../../config/database';
import { Router } from 'express';
import { z } from 'zod';
import { authenticate, requirePasswordChanged } from '../../middleware/auth';
import { canUserAccessProject, getUserProjectIds, requireAdmin } from '../../middleware/authorize';
import { AppError, asyncHandler } from '../../middleware/errorHandler';
import { validate } from '../../middleware/validate';
import { Milestone } from '../../models/Milestone';
import { Project } from '../../models/Project';
import { ProjectMembership } from '../../models/ProjectMembership';
import { Task } from '../../models/Task';
import { emitToProject } from '../../realtime/socket';
import { generateSequenceId } from '../../utils/idGenerator';
import { isValidObjectId, paginatedResponse, parsePagination } from '../../utils/pagination';
import { logAudit } from '../audit/audit.service';
import { dispatchToUsers } from '../notifications/notifications.service';

const router = Router();
router.use(authenticate, requirePasswordChanged);

const normalizeProjectCategory = (val: string) =>
  val
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 40) || 'INTERNAL_SOFTWARE';

const projectStatuses = [
  'PROPOSAL',
  'PLANNING',
  'ACTIVE',
  'ON_HOLD',
  'REVIEW',
  'COMPLETED',
  'ARCHIVED',
] as const;

const createProjectSchema = z.object({
  name: z.string().min(2).max(160),
  description: z.string().max(4000).optional().default(''),
  category: z.string().min(2).max(40).transform(normalizeProjectCategory),
  status: z.enum(projectStatuses).optional().default('PLANNING'),
  ownerId: z.string().optional(),
  contributorIds: z.array(z.string()).optional().default([]),
  assignedTeamIds: z.array(z.string()).optional().default([]),
  startDate: z.string().optional().nullable(),
  endDate: z.string().optional().nullable(),
  tags: z.array(z.string().max(50)).optional().default([]),
  clientName: z.string().max(120).optional().default(''),
});

const milestoneSchema = z.object({
  title: z.string().min(2).max(160),
  description: z.string().max(1000).optional().default(''),
  dueDate: z.string().optional().nullable(),
  status: z.enum(['PENDING', 'IN_PROGRESS', 'COMPLETED', 'DELAYED']).optional().default('PENDING'),
  progress: z.number().min(0).max(100).optional().default(0),
  order: z.number().int().min(0).optional().default(0),
});

export async function recalculateProjectProgress(projectId: string): Promise<number> {
  const [milestones, tasks] = await Promise.all([
    Milestone.find({ projectId }).select('progress status').lean(),
    Task.find({ projectId, status: { $ne: 'CANCELLED' } }).select('progress status').lean(),
  ]);

  let progress = 0;
  if (tasks.length > 0) {
    const sum = tasks.reduce((acc, t) => acc + (t.status === 'COMPLETED' ? 100 : t.progress || 0), 0);
    progress = Math.round(sum / tasks.length);
  } else if (milestones.length > 0) {
    const sum = milestones.reduce(
      (acc, m) => acc + (m.status === 'COMPLETED' ? 100 : m.progress || 0),
      0
    );
    progress = Math.round(sum / milestones.length);
  }

  await Project.findByIdAndUpdate(projectId, { $set: { progress } });
  return progress;
}

router.get(
  '/',
  asyncHandler(async (req, res) => {
    const params = parsePagination(req.query as Record<string, unknown>, 25, 100);
    const filter: Record<string, unknown> = {};

    if (req.user!.role !== 'ADMIN') {
      const allowedIds = await getUserProjectIds(req.user!.id);
      if (!allowedIds.length) {
        res.json({ success: true, data: paginatedResponse([], 0, params) });
        return;
      }
      filter._id = { $in: allowedIds };
    }

    if (req.query.category && String(req.query.category).trim()) {
      filter.category = normalizeProjectCategory(String(req.query.category));
    }
    if (req.query.status && projectStatuses.includes(req.query.status as (typeof projectStatuses)[number])) {
      filter.status = req.query.status;
    }
    if (req.query.search && String(req.query.search).trim()) {
      const q = literalSearch(req.query.search);
      filter.$or = [
        { name: { $regex: q, $options: 'i' } },
        { projectId: { $regex: q, $options: 'i' } },
        { description: { $regex: q, $options: 'i' } },
      ];
    }

    const [projects, total] = await Promise.all([
      Project.find(filter)
        .populate('ownerId', 'empId fullName designation')
        .populate('assignedTeamIds', 'code name focusArea')
        .sort({ updatedAt: -1 })
        .skip(params.skip)
        .limit(params.limit)
        .lean(),
      Project.countDocuments(filter),
    ]);

    const projectIds = projects.map((p) => p._id);
    const [taskAgg, milestoneAgg] = await Promise.all([
      Task.aggregate([
        { $match: { projectId: { $in: projectIds }, status: { $ne: 'CANCELLED' } } },
        {
          $group: {
            _id: '$projectId',
            totalTasks: { $sum: 1 },
            completedTasks: { $sum: { $cond: [{ $eq: ['$status', 'COMPLETED'] }, 1, 0] } },
          },
        },
      ]),
      Milestone.aggregate([
        { $match: { projectId: { $in: projectIds } } },
        {
          $group: {
            _id: '$projectId',
            totalMilestones: { $sum: 1 },
            completedMilestones: { $sum: { $cond: [{ $eq: ['$status', 'COMPLETED'] }, 1, 0] } },
          },
        },
      ]),
    ]);

    const tMap = new Map(taskAgg.map((r) => [String(r._id), r]));
    const mMap = new Map(milestoneAgg.map((r) => [String(r._id), r]));

    const items = projects.map((p) => {
      const t = tMap.get(String(p._id));
      const m = mMap.get(String(p._id));
      return {
        ...p,
        id: String(p._id),
        totalTasks: t?.totalTasks || 0,
        completedTasks: t?.completedTasks || 0,
        totalMilestones: m?.totalMilestones || 0,
        completedMilestones: m?.completedMilestones || 0,
      };
    });

    res.json({ success: true, data: paginatedResponse(items, total, params) });
  })
);

router.post(
  '/',
  requireAdmin,
  validate(createProjectSchema),
  asyncHandler(async (req, res) => {
    const projectId = await generateSequenceId('project', 'WD-PRJ', 4);
    const ownerId = req.body.ownerId && isValidObjectId(req.body.ownerId) ? req.body.ownerId : req.user!.id;
    const contributorIds = (req.body.contributorIds || []).filter(isValidObjectId);
    const assignedTeamIds = (req.body.assignedTeamIds || []).filter(isValidObjectId);

    const project = await Project.create({
      projectId,
      name: req.body.name.trim(),
      description: req.body.description || '',
      category: req.body.category,
      status: req.body.status,
      ownerId,
      contributorIds,
      assignedTeamIds,
      startDate: req.body.startDate ? new Date(req.body.startDate) : new Date(),
      endDate: req.body.endDate ? new Date(req.body.endDate) : null,
      tags: req.body.tags || [],
      clientName: req.body.clientName || '',
      createdBy: req.user!.id,
    });

    const memberIds = Array.from(new Set([ownerId, ...contributorIds]));
    for (const uid of memberIds) {
      await ProjectMembership.findOneAndUpdate(
        { projectId: project._id, userId: uid },
        { $set: { roleInProject: uid === ownerId ? 'Owner' : 'Contributor', active: true } },
        { upsert: true }
      );
    }

    await logAudit({
      req,
      action: 'PROJECT_CREATED',
      entityType: 'Project',
      entityId: String(project._id),
      summary: `Created project ${project.name} (${project.projectId}) [${project.category}]`,
    });

    if (contributorIds.length) {
      await dispatchToUsers(contributorIds, {
        type: 'PROJECT_UPDATE',
        title: `Added to ${project.name}`,
        body: `You have been assigned to project ${project.projectId} (${project.category.replace(/_/g, ' ')}).`,
        data: { screen: 'project', projectId: String(project._id) },
      });
    }

    res.status(201).json({ success: true, data: { ...project.toObject(), id: String(project._id) } });
  })
);

router.get(
  '/:id',
  asyncHandler(async (req, res) => {
    if (!isValidObjectId(req.params.id)) throw new AppError(400, 'Invalid project ID', 'INVALID_ID');
    const allowed = await canUserAccessProject(req.user!.id, req.user!.role, req.params.id);
    if (!allowed) throw new AppError(403, 'You do not have access to this project', 'FORBIDDEN');

    const project = await Project.findById(req.params.id)
      .populate('ownerId', 'empId fullName designation avatarUrl')
      .populate('contributorIds', 'empId fullName designation avatarUrl')
      .populate('assignedTeamIds', 'code name focusArea')
      .lean();
    if (!project) throw new AppError(404, 'Project not found', 'NOT_FOUND');

    const taskFilter: Record<string, unknown> = { projectId: project._id };
    if (req.user!.role !== 'ADMIN') {
      taskFilter.$or = [{ assigneeIds: req.user!.id }, { primaryAssigneeId: req.user!.id }];
    }

    const [milestones, tasks] = await Promise.all([
      Milestone.find({ projectId: project._id }).sort({ order: 1, dueDate: 1 }).lean(),
      Task.find(taskFilter)
        .select('taskId title status priority category deadline basePoints earnedPoints progress primaryAssigneeId assigneeIds')
        .populate('primaryAssigneeId', 'empId fullName')
        .sort({ deadline: 1, createdAt: -1 })
        .limit(50)
        .lean(),
    ]);

    res.json({
      success: true,
      data: {
        project: { ...project, id: String(project._id) },
        milestones: milestones.map((m) => ({ ...m, id: String(m._id) })),
        tasks: tasks.map((t) => ({ ...t, id: String(t._id) })),
      },
    });
  })
);

router.patch(
  '/:id',
  requireAdmin,
  validate(createProjectSchema.partial()),
  asyncHandler(async (req, res) => {
    if (!isValidObjectId(req.params.id)) throw new AppError(400, 'Invalid project ID', 'INVALID_ID');
    const update: Record<string, unknown> = { ...req.body };
    if (req.body.startDate !== undefined) update.startDate = req.body.startDate ? new Date(req.body.startDate) : null;
    if (req.body.endDate !== undefined) update.endDate = req.body.endDate ? new Date(req.body.endDate) : null;

    const project = await withTransaction(async session => {
      const result = await Project.findByIdAndUpdate(req.params.id, { $set: update },
        { returnDocument: 'after', runValidators: true, session }).lean();
      if (!result) throw new AppError(404, 'Project not found', 'NOT_FOUND');
      if (req.body.ownerId || Array.isArray(req.body.contributorIds)) {
        // Retire stale mirrored grants when a contributor or owner is removed.
        const owner = String(result.ownerId);
        const members = [...new Set([owner, ...result.contributorIds.map(String)])];
        await ProjectMembership.updateMany({
          projectId: result._id, userId: { $nin: members }, roleInProject: { $in: ['Owner', 'Contributor'] },
        }, { $set: { active: false } }, { session: session ?? undefined });
        for (const userId of members) {
          await ProjectMembership.updateOne({ projectId: result._id, userId },
            { $set: { active: true, roleInProject: userId === owner ? 'Owner' : 'Contributor' } },
            { upsert: true, session: session ?? undefined });
        }
      }
      return result;
    });

    emitToProject(String(project._id), 'project:updated', {
      projectId: String(project._id),
      status: project.status,
      progress: project.progress,
    });

    await logAudit({
      req,
      action: 'PROJECT_UPDATED',
      entityType: 'Project',
      entityId: String(project._id),
      summary: `Updated project ${project.projectId}`,
    });

    res.json({ success: true, data: { ...project, id: String(project._id) } });
  })
);

router.post(
  '/:id/milestones',
  requireAdmin,
  validate(milestoneSchema),
  asyncHandler(async (req, res) => {
    if (!isValidObjectId(req.params.id)) throw new AppError(400, 'Invalid project ID', 'INVALID_ID');
    const project = await Project.findById(req.params.id).lean();
    if (!project) throw new AppError(404, 'Project not found', 'NOT_FOUND');

    const milestone = await Milestone.create({
      projectId: project._id,
      title: req.body.title,
      description: req.body.description || '',
      dueDate: req.body.dueDate ? new Date(req.body.dueDate) : null,
      status: req.body.status,
      progress: req.body.status === 'COMPLETED' ? 100 : req.body.progress,
      completedAt: req.body.status === 'COMPLETED' ? new Date() : null,
      order: req.body.order,
    });

    await recalculateProjectProgress(String(project._id));
    emitToProject(String(project._id), 'project:milestone_created', {
      projectId: String(project._id),
      milestoneId: String(milestone._id),
    });

    res.status(201).json({ success: true, data: { ...milestone.toObject(), id: String(milestone._id) } });
  })
);

router.patch(
  '/:id/milestones/:milestoneId',
  requireAdmin,
  validate(milestoneSchema.partial()),
  asyncHandler(async (req, res) => {
    if (!isValidObjectId(req.params.id) || !isValidObjectId(req.params.milestoneId)) {
      throw new AppError(400, 'Invalid ID', 'INVALID_ID');
    }
    const update: Record<string, unknown> = { ...req.body };
    if (req.body.dueDate !== undefined) update.dueDate = req.body.dueDate ? new Date(req.body.dueDate) : null;
    if (req.body.status === 'COMPLETED') {
      update.progress = 100;
      update.completedAt = new Date();
    }

    const milestone = await Milestone.findOneAndUpdate(
      { _id: req.params.milestoneId, projectId: req.params.id },
      { $set: update },
      { new: true }
    ).lean();
    if (!milestone) throw new AppError(404, 'Milestone not found', 'NOT_FOUND');

    const progress = await recalculateProjectProgress(req.params.id);
    emitToProject(req.params.id, 'project:updated', { projectId: req.params.id, progress });

    res.json({ success: true, data: { milestone: { ...milestone, id: String(milestone._id) }, projectProgress: progress } });
  })
);

router.post(
  '/:id/documents',
  requireAdmin,
  validate(
    z.object({
      title: z.string().min(1).max(160),
      url: z.string().max(1000).refine(publicWebLink, 'Use a public HTTPS link'),
      mimeType: z.string().optional().default('application/octet-stream'),
      sizeBytes: z.number().optional().default(0),
    })
  ),
  asyncHandler(async (req, res) => {
    if (!isValidObjectId(req.params.id)) throw new AppError(400, 'Invalid project ID', 'INVALID_ID');
    const project = await Project.findByIdAndUpdate(
      req.params.id,
      {
        $push: {
          documents: {
            title: req.body.title,
            url: req.body.url,
            mimeType: req.body.mimeType,
            sizeBytes: req.body.sizeBytes,
            uploadedBy: req.user!.id,
            uploadedAt: new Date(),
          },
        },
      },
      { new: true }
    ).lean();
    if (!project) throw new AppError(404, 'Project not found', 'NOT_FOUND');
    res.status(201).json({ success: true, data: project.documents });
  })
);

router.delete(
  '/:id/milestones/:milestoneId',
  requireAdmin,
  asyncHandler(async (req, res) => {
    if (!isValidObjectId(req.params.id) || !isValidObjectId(req.params.milestoneId)) {
      throw new AppError(400, 'Invalid ID', 'INVALID_ID');
    }
    const deleted = await Milestone.findOneAndDelete({
      _id: req.params.milestoneId,
      projectId: req.params.id,
    }).lean();
    if (!deleted) throw new AppError(404, 'Milestone not found', 'NOT_FOUND');
    const progress = await recalculateProjectProgress(req.params.id);
    emitToProject(req.params.id, 'project:updated', { projectId: req.params.id, progress });
    res.json({ success: true, data: { deleted: true, id: String(deleted._id), projectProgress: progress } });
  })
);

router.delete(
  '/:id',
  requireAdmin,
  asyncHandler(async (req, res) => {
    if (!isValidObjectId(req.params.id)) throw new AppError(400, 'Invalid project ID', 'INVALID_ID');
    const project = await Project.findById(req.params.id).lean();
    if (!project) throw new AppError(404, 'Project not found', 'NOT_FOUND');

    const taskCount = await Task.countDocuments({ projectId: project._id });
    if (taskCount > 0) {
      throw new AppError(
        409,
        `Cannot delete project with ${taskCount} task(s). Archive it or remove its tasks first.`,
        'PROJECT_HAS_TASKS'
      );
    }

    await Promise.all([
      Milestone.deleteMany({ projectId: project._id }),
      ProjectMembership.deleteMany({ projectId: project._id }),
      Project.deleteOne({ _id: project._id }),
    ]);

    emitToProject(String(project._id), 'project:deleted', { projectId: String(project._id) });

    await logAudit({
      req,
      action: 'PROJECT_DELETED',
      entityType: 'Project',
      entityId: String(project._id),
      summary: `Deleted project ${project.projectId}: ${project.name}`,
    });

    res.json({ success: true, data: { deleted: true, id: String(project._id) } });
  })
);

export const projectsRouter = router;
