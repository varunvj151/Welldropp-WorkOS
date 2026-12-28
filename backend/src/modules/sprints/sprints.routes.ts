import { Router } from 'express';
import { z } from 'zod';
import { authenticate, requirePasswordChanged } from '../../middleware/auth';
import { canUserAccessProject, getUserProjectIds, requireAdmin } from '../../middleware/authorize';
import { AppError, asyncHandler } from '../../middleware/errorHandler';
import { validate } from '../../middleware/validate';
import { Sprint } from '../../models/Sprint';
import { Task } from '../../models/Task';
import { isValidObjectId } from '../../utils/pagination';

const router = Router();
router.use(authenticate, requirePasswordChanged);

const sprintSchema = z.object({
  projectId: z.string(),
  name: z.string().min(2).max(120),
  goal: z.string().max(1000).optional().default(''),
  startDate: z.string(),
  endDate: z.string(),
  status: z.enum(['PLANNED', 'ACTIVE', 'COMPLETED']).optional().default('PLANNED'),
});

router.get(
  '/',
  asyncHandler(async (req, res) => {
    const filter: Record<string, unknown> = {};
    if (req.query.projectId && isValidObjectId(String(req.query.projectId))) {
      const allowed = await canUserAccessProject(req.user!.id, req.user!.role, String(req.query.projectId));
      if (!allowed) throw new AppError(403, 'Forbidden', 'FORBIDDEN');
      filter.projectId = String(req.query.projectId);
    } else if (req.user!.role !== 'ADMIN') {
      const ids = await getUserProjectIds(req.user!.id);
      filter.projectId = { $in: ids };
    }
    if (req.query.status) filter.status = String(req.query.status);

    const sprints = await Sprint.find(filter)
      .populate('projectId', 'projectId name')
      .sort({ startDate: -1 })
      .lean();

    const sprintIds = sprints.map((s) => s._id);
    const taskCounts = await Task.aggregate([
      { $match: { sprintId: { $in: sprintIds } } },
      {
        $group: {
          _id: '$sprintId',
          total: { $sum: 1 },
          completed: { $sum: { $cond: [{ $eq: ['$status', 'COMPLETED'] }, 1, 0] } },
        },
      },
    ]);
    const cMap = new Map(taskCounts.map((r) => [String(r._id), r]));

    res.json({
      success: true,
      data: sprints.map((s) => ({
        ...s,
        id: String(s._id),
        totalTasks: cMap.get(String(s._id))?.total || 0,
        completedTasks: cMap.get(String(s._id))?.completed || 0,
      })),
    });
  })
);

router.post(
  '/',
  requireAdmin,
  validate(sprintSchema),
  asyncHandler(async (req, res) => {
    if (!isValidObjectId(req.body.projectId)) throw new AppError(400, 'Invalid projectId', 'INVALID_ID');
    const sprint = await Sprint.create({
      projectId: req.body.projectId,
      name: req.body.name,
      goal: req.body.goal,
      startDate: new Date(req.body.startDate),
      endDate: new Date(req.body.endDate),
      status: req.body.status,
      createdBy: req.user!.id,
    });
    res.status(201).json({ success: true, data: { ...sprint.toObject(), id: String(sprint._id) } });
  })
);

router.patch(
  '/:id',
  requireAdmin,
  validate(sprintSchema.partial()),
  asyncHandler(async (req, res) => {
    if (!isValidObjectId(req.params.id)) throw new AppError(400, 'Invalid sprint ID', 'INVALID_ID');
    const update: Record<string, unknown> = { ...req.body };
    if (req.body.startDate) update.startDate = new Date(req.body.startDate);
    if (req.body.endDate) update.endDate = new Date(req.body.endDate);
    const sprint = await Sprint.findByIdAndUpdate(req.params.id, { $set: update }, { new: true }).lean();
    if (!sprint) throw new AppError(404, 'Sprint not found', 'NOT_FOUND');
    res.json({ success: true, data: { ...sprint, id: String(sprint._id) } });
  })
);

router.delete(
  '/:id',
  requireAdmin,
  asyncHandler(async (req, res) => {
    if (!isValidObjectId(req.params.id)) throw new AppError(400, 'Invalid sprint ID', 'INVALID_ID');
    const sprint = await Sprint.findByIdAndDelete(req.params.id).lean();
    if (!sprint) throw new AppError(404, 'Sprint not found', 'NOT_FOUND');
    await Task.updateMany({ sprintId: sprint._id }, { $set: { sprintId: null } });
    res.json({ success: true, data: { deleted: true, id: String(sprint._id) } });
  })
);

export const sprintsRouter = router;
