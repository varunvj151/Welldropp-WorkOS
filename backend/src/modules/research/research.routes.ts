import { Router } from 'express';
import { z } from 'zod';
import { authenticate, requirePasswordChanged } from '../../middleware/auth';
import { projectScope, requireAdmin, requireProjectParticipants } from '../../middleware/authorize';
import { AppError, asyncHandler } from '../../middleware/errorHandler';
import { validate } from '../../middleware/validate';
import { ResearchExperiment } from '../../models/ResearchExperiment';
import { generateSequenceId } from '../../utils/idGenerator';
import { isValidObjectId } from '../../utils/pagination';

const router = Router();
router.use(authenticate, requirePasswordChanged);

const experimentSchema = z.object({
  projectId: z.string(),
  title: z.string().min(2).max(200),
  objective: z.string().max(3000).optional().default(''),
  hypothesis: z.string().max(3000).optional().default(''),
  methodology: z.string().max(6000).optional().default(''),
  results: z.string().max(6000).optional().default(''),
  findings: z.string().max(4000).optional().default(''),
  documentationUrl: z.string().max(1000).optional().default(''),
  status: z.enum(['DRAFT', 'ACTIVE', 'REVIEW', 'CONCLUDED', 'ARCHIVED']).optional().default('DRAFT'),
  metrics: z.record(z.string(), z.union([z.number(), z.string()])).optional().default({}),
  authorIds: z.array(z.string()).max(50).optional().default([]),
  tags: z.array(z.string()).optional().default([]),
});

router.get(
  '/',
  asyncHandler(async (req, res) => {
    const filter: Record<string, unknown> = await projectScope(req.user!.id, req.user!.role, req.query.projectId as string | undefined);
    if (req.query.status) filter.status = String(req.query.status);

    const items = await ResearchExperiment.find(filter)
      .populate('projectId', 'projectId name category')
      .populate('authorIds', 'empId fullName designation')
      .populate('createdBy', 'empId fullName')
      .sort({ updatedAt: -1 })
      .lean();

    res.json({ success: true, data: items.map((e) => ({ ...e, id: String(e._id) })) });
  })
);

router.get(
  '/:id',
  asyncHandler(async (req, res) => {
    if (!isValidObjectId(req.params.id)) throw new AppError(400, 'Invalid ID', 'INVALID_ID');
    const exp = await ResearchExperiment.findOne({ _id: req.params.id, ...await projectScope(req.user!.id, req.user!.role) })
      .populate('projectId', 'projectId name category')
      .populate('authorIds', 'empId fullName designation')
      .populate('createdBy', 'empId fullName')
      .lean();
    if (!exp) throw new AppError(404, 'Experiment not found', 'NOT_FOUND');
    res.json({ success: true, data: { ...exp, id: String(exp._id) } });
  })
);

router.post(
  '/',
  validate(experimentSchema),
  asyncHandler(async (req, res) => {
    if (!isValidObjectId(req.body.projectId)) throw new AppError(400, 'Invalid projectId', 'INVALID_ID');
    await projectScope(req.user!.id, req.user!.role, req.body.projectId);
    await requireProjectParticipants(req.body.projectId, req.body.authorIds);
    const experimentId = await generateSequenceId('research_exp', 'WD-EXP', 4);
    const authors = Array.from(new Set([req.user!.id, ...(req.body.authorIds || []).filter(isValidObjectId)]));

    const exp = await ResearchExperiment.create({
      experimentId,
      ...req.body,
      authorIds: authors,
      createdBy: req.user!.id,
    });
    res.status(201).json({ success: true, data: { ...exp.toObject(), id: String(exp._id) } });
  })
);

router.patch(
  '/:id',
  validate(experimentSchema.partial()),
  asyncHandler(async (req, res) => {
    if (!isValidObjectId(req.params.id)) throw new AppError(400, 'Invalid ID', 'INVALID_ID');
    const exp = await ResearchExperiment.findOne({ _id: req.params.id, ...await projectScope(req.user!.id, req.user!.role) });
    if (!exp) throw new AppError(404, 'Experiment not found', 'NOT_FOUND');
    if (
      req.user!.role !== 'ADMIN' &&
      String(exp.createdBy) !== req.user!.id &&
      !exp.authorIds.some((id: unknown) => String(id) === req.user!.id)
    ) {
      throw new AppError(403, 'Forbidden', 'FORBIDDEN');
    }
    if (req.body.projectId !== undefined) await projectScope(req.user!.id, req.user!.role, req.body.projectId);
    if (req.body.authorIds || req.body.projectId)
      await requireProjectParticipants(req.body.projectId || String(exp.projectId), req.body.authorIds || exp.authorIds.map(String));
    Object.assign(exp, req.body);
    await exp.save();
    res.json({ success: true, data: { ...exp.toObject(), id: String(exp._id) } });
  })
);

router.delete(
  '/:id',
  requireAdmin,
  asyncHandler(async (req, res) => {
    if (!isValidObjectId(req.params.id)) throw new AppError(400, 'Invalid ID', 'INVALID_ID');
    await ResearchExperiment.findByIdAndDelete(req.params.id);
    res.json({ success: true, data: { deleted: true } });
  })
);

export const researchRouter = router;
