import { Router } from 'express';
import { z } from 'zod';
import { authenticate, requirePasswordChanged } from '../../middleware/auth';
import { projectScope, requireAdmin, requireProjectParticipants } from '../../middleware/authorize';
import { AppError, asyncHandler } from '../../middleware/errorHandler';
import { validate } from '../../middleware/validate';
import { Dataset } from '../../models/Dataset';
import { ModelRegistry } from '../../models/ModelRegistry';
import { TrainingRun } from '../../models/TrainingRun';
import { generateSequenceId } from '../../utils/idGenerator';
import { isValidObjectId } from '../../utils/pagination';

const router = Router();
router.use(authenticate, requirePasswordChanged);

async function checkDataset(projectId: string, datasetId?: string) {
  if (datasetId && (!isValidObjectId(datasetId) || !await Dataset.exists({ _id: datasetId, projectId })))
    throw new AppError(400, 'Invalid dataset for project', 'INVALID_ID');
}

// --- Datasets ---
router.get(
  '/datasets',
  asyncHandler(async (req, res) => {
    const filter = await projectScope(req.user!.id, req.user!.role, req.query.projectId as string | undefined);
    const datasets = await Dataset.find(filter)
      .populate('projectId', 'projectId name')
      .sort({ updatedAt: -1 })
      .lean();
    res.json({ success: true, data: datasets.map((d) => ({ ...d, id: String(d._id) })) });
  })
);

router.post(
  '/datasets',
  validate(
    z.object({
      projectId: z.string(),
      name: z.string().min(2).max(160),
      description: z.string().max(3000).optional().default(''),
      modality: z.enum(['IMAGE', 'VIDEO', 'AUDIO', 'TEXT', 'MULTIMODAL', 'TABULAR']).default('IMAGE'),
      taskType: z.string().max(100).optional().default('Object Detection'),
      classes: z.array(z.string()).optional().default([]),
      license: z.string().optional().default('Internal Proprietary'),
      storageUri: z.string().optional().default(''),
      tags: z.array(z.string()).optional().default([]),
    })
  ),
  asyncHandler(async (req, res) => {
    if (!isValidObjectId(req.body.projectId)) throw new AppError(400, 'Invalid projectId', 'INVALID_ID');
    await projectScope(req.user!.id, req.user!.role, req.body.projectId);
    const datasetId = await generateSequenceId('dataset', 'WD-DS', 4);
    const dataset = await Dataset.create({
      datasetId,
      ...req.body,
      createdBy: req.user!.id,
    });
    res.status(201).json({ success: true, data: { ...dataset.toObject(), id: String(dataset._id) } });
  })
);

router.post(
  '/datasets/:id/versions',
  validate(
    z.object({
      version: z.string().min(1).max(40),
      sampleCount: z.number().int().min(0),
      storageUri: z.string().max(1000).optional().default(''),
      checksum: z.string().max(128).optional().default(''),
      splitSummary: z.string().max(200).optional().default(''),
      notes: z.string().max(1000).optional().default(''),
    })
  ),
  asyncHandler(async (req, res) => {
    if (!isValidObjectId(req.params.id)) throw new AppError(400, 'Invalid ID', 'INVALID_ID');
    const dataset = await Dataset.findOneAndUpdate(
      { _id: req.params.id, ...await projectScope(req.user!.id, req.user!.role) },
      {
        $push: {
          versions: {
            ...req.body,
            releasedBy: req.user!.id,
            releasedAt: new Date(),
          },
        },
      },
      { new: true }
    ).lean();
    if (!dataset) throw new AppError(404, 'Dataset not found', 'NOT_FOUND');
    res.status(201).json({ success: true, data: { ...dataset, id: String(dataset._id) } });
  })
);

router.post(
  '/datasets/:id/annotations',
  validate(
    z.object({
      batchName: z.string().min(1).max(120),
      totalItems: z.number().int().min(1),
      annotatedItems: z.number().int().min(0).default(0),
      assigneeId: z.string().nullable().optional(),
      status: z.enum(['QUEUED', 'IN_PROGRESS', 'REVIEW', 'COMPLETED']).default('QUEUED'),
      tool: z.string().max(100).optional().default('CVAT'),
    })
  ),
  asyncHandler(async (req, res) => {
    if (!isValidObjectId(req.params.id)) throw new AppError(400, 'Invalid ID', 'INVALID_ID');
    const scope = { _id: req.params.id, ...await projectScope(req.user!.id, req.user!.role) };
    if (req.body.assigneeId) {
      const target = await Dataset.findOne(scope).select('projectId').lean();
      if (!target) throw new AppError(404, 'Dataset not found', 'NOT_FOUND');
      await requireProjectParticipants(String(target.projectId), [req.body.assigneeId]);
    }
    const dataset = await Dataset.findOneAndUpdate(
      scope,
      {
        $push: {
          annotations: {
            ...req.body,
            assigneeId: req.body.assigneeId && isValidObjectId(req.body.assigneeId) ? req.body.assigneeId : null,
            updatedAt: new Date(),
          },
        },
      },
      { new: true }
    ).lean();
    if (!dataset) throw new AppError(404, 'Dataset not found', 'NOT_FOUND');
    res.status(201).json({ success: true, data: { ...dataset, id: String(dataset._id) } });
  })
);

// --- Model Registry ---
router.get(
  '/models',
  asyncHandler(async (req, res) => {
    const filter = await projectScope(req.user!.id, req.user!.role, req.query.projectId as string | undefined);
    const models = await ModelRegistry.find(filter)
      .populate('projectId', 'projectId name')
      .populate('ownerId', 'empId fullName')
      .populate('datasetId', 'datasetId name')
      .sort({ updatedAt: -1 })
      .lean();
    res.json({ success: true, data: models.map((m) => ({ ...m, id: String(m._id) })) });
  })
);

router.post(
  '/models',
  validate(
    z.object({
      projectId: z.string(),
      name: z.string().min(2).max(160),
      architecture: z.string().min(1).max(120),
      framework: z.string().max(60).optional().default('PyTorch'),
      taskType: z.string().max(100).optional().default('Object Detection'),
      currentVersion: z.string().max(40).optional().default('1.0.0'),
      stage: z.enum(['EXPERIMENT', 'STAGING', 'PRODUCTION', 'ARCHIVED']).optional().default('EXPERIMENT'),
      artifactUri: z.string().optional().default(''),
      datasetId: z.string().nullable().optional(),
      latestMetrics: z.record(z.string(), z.number()).optional().default({}),
      description: z.string().max(3000).optional().default(''),
      tags: z.array(z.string()).optional().default([]),
    })
  ),
  asyncHandler(async (req, res) => {
    if (!isValidObjectId(req.body.projectId)) throw new AppError(400, 'Invalid projectId', 'INVALID_ID');
    await projectScope(req.user!.id, req.user!.role, req.body.projectId);
    await checkDataset(req.body.projectId, req.body.datasetId);
    if (req.user!.role !== 'ADMIN' && req.body.stage === 'PRODUCTION')
      throw new AppError(403, 'Admin required', 'FORBIDDEN');
    const modelId = await generateSequenceId('model', 'WD-MDL', 4);
    const model = await ModelRegistry.create({
      modelId,
      ...req.body,
      datasetId: req.body.datasetId && isValidObjectId(req.body.datasetId) ? req.body.datasetId : null,
      ownerId: req.user!.id,
    });
    res.status(201).json({ success: true, data: { ...model.toObject(), id: String(model._id) } });
  })
);

router.post(
  '/models/:id/deployments',
  requireAdmin,
  validate(
    z.object({
      environment: z.enum(['DEV', 'STAGING', 'EDGE', 'PRODUCTION']),
      endpointOrTarget: z.string().min(2).max(300),
      version: z.string().min(1).max(40),
      status: z.enum(['DEPLOYED', 'ROLLED_BACK', 'FAILED']).default('DEPLOYED'),
      notes: z.string().max(1000).optional().default(''),
    })
  ),
  asyncHandler(async (req, res) => {
    if (!isValidObjectId(req.params.id)) throw new AppError(400, 'Invalid ID', 'INVALID_ID');
    const update: Record<string, unknown> = {
      $push: {
        deployments: {
          ...req.body,
          deployedBy: req.user!.id,
          deployedAt: new Date(),
        },
      },
    };
    if (req.body.environment === 'PRODUCTION' && req.body.status === 'DEPLOYED') {
      update.$set = { stage: 'PRODUCTION', currentVersion: req.body.version };
    }
    const model = await ModelRegistry.findByIdAndUpdate(req.params.id, update, { new: true }).lean();
    if (!model) throw new AppError(404, 'Model not found', 'NOT_FOUND');
    res.status(201).json({ success: true, data: { ...model, id: String(model._id) } });
  })
);

// --- Training Runs (metadata tracking only; training runs externally) ---
router.get(
  '/runs',
  asyncHandler(async (req, res) => {
    const filter = await projectScope(req.user!.id, req.user!.role, req.query.projectId as string | undefined);
    if (req.query.modelId && isValidObjectId(String(req.query.modelId))) {
      filter.modelId = String(req.query.modelId);
    }
    const runs = await TrainingRun.find(filter)
      .populate('modelId', 'modelId name architecture')
      .populate('datasetId', 'datasetId name')
      .populate('createdBy', 'empId fullName')
      .sort({ createdAt: -1 })
      .lean();
    res.json({ success: true, data: runs.map((r) => ({ ...r, id: String(r._id) })) });
  })
);

router.post(
  '/runs',
  validate(
    z.object({
      projectId: z.string(),
      modelId: z.string(),
      datasetId: z.string().nullable().optional(),
      datasetVersion: z.string().optional().default(''),
      externalRunRef: z.string().optional().default(''),
      status: z.enum(['QUEUED', 'RUNNING', 'COMPLETED', 'FAILED', 'CANCELLED']).default('COMPLETED'),
      hyperparameters: z.record(z.string(), z.union([z.string(), z.number(), z.boolean()])).optional().default({}),
      metrics: z.record(z.string(), z.number()).optional().default({}),
      epochs: z.number().int().min(0).optional().default(0),
      durationMinutes: z.number().min(0).optional().default(0),
      computeTarget: z.string().optional().default('External GPU Cluster'),
      artifactUri: z.string().optional().default(''),
      notes: z.string().max(3000).optional().default(''),
    })
  ),
  asyncHandler(async (req, res) => {
    if (!isValidObjectId(req.body.projectId) || !isValidObjectId(req.body.modelId)) {
      throw new AppError(400, 'Invalid projectId or modelId', 'INVALID_ID');
    }
    await projectScope(req.user!.id, req.user!.role, req.body.projectId);
    await checkDataset(req.body.projectId, req.body.datasetId);
    if (!await ModelRegistry.exists({ _id: req.body.modelId, projectId: req.body.projectId }))
      throw new AppError(400, 'Invalid model for project', 'INVALID_ID');
    const runId = await generateSequenceId('training_run', 'WD-RUN', 4);
    const run = await TrainingRun.create({
      runId,
      ...req.body,
      datasetId: req.body.datasetId && isValidObjectId(req.body.datasetId) ? req.body.datasetId : null,
      startedAt: new Date(),
      finishedAt: req.body.status === 'COMPLETED' ? new Date() : null,
      createdBy: req.user!.id,
    });

    if (Object.keys(req.body.metrics || {}).length > 0 && req.body.status === 'COMPLETED') {
      await ModelRegistry.findByIdAndUpdate(req.body.modelId, {
        $set: { latestMetrics: req.body.metrics },
      });
    }

    res.status(201).json({ success: true, data: { ...run.toObject(), id: String(run._id) } });
  })
);

// Model comparison endpoint
router.get(
  '/compare',
  asyncHandler(async (req, res) => {
    const rawIds = String(req.query.modelIds || '')
      .split(',')
      .map((s) => s.trim())
      .filter(isValidObjectId);
    const models = await ModelRegistry.find({
      ...await projectScope(req.user!.id, req.user!.role),
      ...(rawIds.length ? { _id: { $in: rawIds } } : {}),
    })
      .select('modelId name architecture framework stage currentVersion latestMetrics')
      .limit(10)
      .lean();
    res.json({ success: true, data: models.map((m) => ({ ...m, id: String(m._id) })) });
  })
);

export const visionLabRouter = router;
