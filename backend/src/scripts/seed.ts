import dotenv from 'dotenv';
import path from 'path';
import { connectDatabase, disconnectDatabase } from '../config/database';
import {
  Achievement,
  Announcement,
  Dataset,
  Department,
  Milestone,
  ModelRegistry,
  Position,
  Project,
  ProjectMembership,
  ResearchExperiment,
  ScoreLedger,
  Sprint,
  Task,
  TaskStatusHistory,
  Team,
  TeamMembership,
  TrainingRun,
  User,
} from '../models';
import { generateTemporaryPassword, hashPassword } from '../utils/crypto';
import { generateSequenceId } from '../utils/idGenerator';

dotenv.config({ path: path.resolve(process.cwd(), '.env') });

/**
 * Local development only.
 * Never hardcodes credentials — reads SEED_ADMIN_PASSWORD / SEED_WORKER_PASSWORD
 * from environment from the local environment.
 */
async function seed() {
  if (process.env.NODE_ENV !== 'development' || !/^mongodb:\/\/(localhost|127\.0\.0\.1)(:|\/)/.test(process.env.MONGODB_URI || ''))
    throw new Error('Demo seed requires an explicit local development database');
  if (!process.env.SEED_ADMIN_PASSWORD || !process.env.SEED_WORKER_PASSWORD)
    throw new Error('Set local demo passwords before running seed');
  await connectDatabase();

  const adminEmail = (process.env.SEED_ADMIN_EMAIL || 'durgamani@welldropp.com').toLowerCase();
  const adminPassword = process.env.SEED_ADMIN_PASSWORD || generateTemporaryPassword();
  const workerPassword = process.env.SEED_WORKER_PASSWORD || generateTemporaryPassword();

  // 1. Departments
  const deptSpecs = [
    { code: 'ENG', name: 'Software Engineering', description: 'Core product & client software delivery' },
    { code: 'CVAI', name: 'Computer Vision & AI', description: 'Deep learning, edge inference & perception systems' },
    { code: 'RND', name: 'Research & Development', description: 'Applied experimentation & technical prototyping' },
  ];
  const depts: Record<string, any> = {};
  for (const d of deptSpecs) {
    depts[d.code] = await Department.findOneAndUpdate(
      { code: d.code },
      { $setOnInsert: d },
      { upsert: true, new: true }
    );
  }

  // 2. Positions
  const posSpecs = [
    { code: 'VP-ENG', title: 'Engineering Director', level: 'Executive', departmentId: depts.ENG._id },
    { code: 'SR-SWE', title: 'Senior Software Engineer', level: 'Senior', departmentId: depts.ENG._id },
    { code: 'CV-RES', title: 'Computer Vision Scientist', level: 'Senior', departmentId: depts.CVAI._id },
    { code: 'ML-ENG', title: 'ML Infrastructure Engineer', level: 'Mid', departmentId: depts.CVAI._id },
    { code: 'RND-ENG', title: 'R&D Engineer', level: 'Mid', departmentId: depts.RND._id },
  ];
  const positions: Record<string, any> = {};
  for (const p of posSpecs) {
    positions[p.code] = await Position.findOneAndUpdate(
      { code: p.code },
      { $setOnInsert: p },
      { upsert: true, new: true }
    );
  }

  // 3. Admin bootstrap user
  let admin = await User.findOne({ email: adminEmail });
  if (!admin) {
    const empId = await generateSequenceId('employee', 'WD-EMP', 4);
    admin = await User.create({
      empId,
      email: adminEmail,
      fullName: process.env.SEED_ADMIN_NAME || 'System Administrator',
      role: 'ADMIN',
      status: 'ACTIVE',
      departmentId: depts.ENG._id,
      positionId: positions['VP-ENG']._id,
      designation: 'Engineering Director',
      passwordHash: await hashPassword(adminPassword),
      mustChangePassword: !process.env.SEED_ADMIN_PASSWORD,
      skills: ['Architecture', 'Operations', 'Strategy'],
    });
    console.log('[SEED] Account setup complete');
  } else {
    console.log('[SEED] Local account processed');
  }

  // 4. Teams
  const teamSpecs = [
    { code: 'PLATFORM', name: 'Core Platform Team', departmentId: depts.ENG._id, focusArea: 'Mobile & Backend Systems' },
    { code: 'VISION', name: 'VisionLab Squad', departmentId: depts.CVAI._id, focusArea: 'Computer Vision & Edge AI' },
    { code: 'INNOVATE', name: 'R&D Innovation Lab', departmentId: depts.RND._id, focusArea: 'Applied Research' },
  ];
  const teams: Record<string, any> = {};
  for (const t of teamSpecs) {
    teams[t.code] = await Team.findOneAndUpdate(
      { code: t.code },
      { $setOnInsert: { ...t, leadUserId: admin._id } },
      { upsert: true, new: true }
    );
  }

  // 5. Sample Workers
  const workerSpecs = [
    { email: 'aarav.sharma@welldropp.internal', fullName: 'Aarav Sharma', dept: 'CVAI', pos: 'CV-RES', designation: 'Computer Vision Scientist', team: 'VISION', skills: ['PyTorch', 'YOLO', 'ONNX', 'CUDA'] },
    { email: 'maya.patel@welldropp.internal', fullName: 'Maya Patel', dept: 'ENG', pos: 'SR-SWE', designation: 'Senior Full-Stack Engineer', team: 'PLATFORM', skills: ['React Native', 'TypeScript', 'Node.js', 'MongoDB'] },
    { email: 'liam.chen@welldropp.internal', fullName: 'Liam Chen', dept: 'RND', pos: 'RND-ENG', designation: 'Applied Research Engineer', team: 'INNOVATE', skills: ['Python', 'Transformers', 'Evaluation'] },
  ];
  const workerHash = await hashPassword(workerPassword);
  const workers: Record<string, any> = {};
  for (const w of workerSpecs) {
    let existing = await User.findOne({ email: w.email });
    if (!existing) {
      const empId = await generateSequenceId('employee', 'WD-EMP', 4);
      existing = await User.create({
        empId,
        email: w.email,
        fullName: w.fullName,
        role: 'WORKER',
        status: 'ACTIVE',
        departmentId: depts[w.dept]._id,
        positionId: positions[w.pos]._id,
        designation: w.designation,
        skills: w.skills,
        passwordHash: workerHash,
        mustChangePassword: !process.env.SEED_WORKER_PASSWORD,
        createdBy: admin._id,
      });
      await TeamMembership.findOneAndUpdate(
        { teamId: teams[w.team]._id, userId: existing._id },
        { $set: { isPrimary: true, roleInTeam: 'Engineer', active: true } },
        { upsert: true }
      );
      console.log('[SEED] Local account processed');
    }
    workers[w.email] = existing;
  }
  if (!process.env.SEED_WORKER_PASSWORD) {
    console.log('[SEED] Account setup complete');
  }

  // 6. Achievements
  const achSpecs = [
    { code: 'FIRST_DELIVERY', title: 'First Delivery', description: 'Completed your first approved task at Welldropp.', icon: 'rocket', accentColor: '#5678E8', criteriaType: 'TASKS_COMPLETED', threshold: 1 },
    { code: 'CENTURY_CLUB', title: 'Century Club', description: 'Earned 100 cumulative performance points.', icon: 'trophy', accentColor: '#E5A33C', criteriaType: 'TOTAL_POINTS', threshold: 100 },
    { code: 'MOMENTUM_5', title: 'High Momentum', description: 'Completed 5 approved technical tasks.', icon: 'flash', accentColor: '#8A75E8', criteriaType: 'TASKS_COMPLETED', threshold: 5 },
    { code: 'VISION_PIONEER', title: 'Vision Pioneer', description: 'Earned 500 cumulative points across R&D and CV.', icon: 'eye', accentColor: '#26A269', criteriaType: 'TOTAL_POINTS', threshold: 500 },
  ];
  for (const a of achSpecs) {
    await Achievement.findOneAndUpdate({ code: a.code }, { $setOnInsert: a }, { upsert: true });
  }

  // 7. Projects (only create if none exist)
  const existingProjects = await Project.countDocuments({});
  if (existingProjects === 0) {
    const p1Id = await generateSequenceId('project', 'WD-PRJ', 4);
    const p2Id = await generateSequenceId('project', 'WD-PRJ', 4);
    const p3Id = await generateSequenceId('project', 'WD-PRJ', 4);

    const p1 = await Project.create({
      projectId: p1Id,
      name: 'EdgeInspect Defect Vision',
      description: 'Real-time surface defect detection model and edge inference pipeline for industrial assembly lines.',
      category: 'COMPUTER_VISION',
      status: 'ACTIVE',
      ownerId: admin._id,
      contributorIds: [workers['aarav.sharma@welldropp.internal']._id],
      assignedTeamIds: [teams.VISION._id],
      startDate: new Date(Date.now() - 21 * 86400000),
      endDate: new Date(Date.now() + 45 * 86400000),
      progress: 48,
      clientName: 'Welldropp VisionOps',
      createdBy: admin._id,
    });
    const p2 = await Project.create({
      projectId: p2Id,
      name: 'WorkOS Mobile Operations',
      description: 'Internal Android workforce, task workflows, scoring engine, and real-time notifications platform.',
      category: 'INTERNAL_SOFTWARE',
      status: 'ACTIVE',
      ownerId: admin._id,
      contributorIds: [workers['maya.patel@welldropp.internal']._id],
      assignedTeamIds: [teams.PLATFORM._id],
      startDate: new Date(Date.now() - 14 * 86400000),
      endDate: new Date(Date.now() + 30 * 86400000),
      progress: 65,
      createdBy: admin._id,
    });
    const p3 = await Project.create({
      projectId: p3Id,
      name: 'Sparse Attention R&D Study',
      description: 'Benchmarking quantized multimodal encoders for low-power edge deployments.',
      category: 'RESEARCH_AND_DEVELOPMENT',
      status: 'ACTIVE',
      ownerId: admin._id,
      contributorIds: [workers['liam.chen@welldropp.internal']._id],
      assignedTeamIds: [teams.INNOVATE._id],
      startDate: new Date(Date.now() - 10 * 86400000),
      endDate: new Date(Date.now() + 60 * 86400000),
      progress: 35,
      createdBy: admin._id,
    });

    for (const [proj, uid] of [
      [p1, workers['aarav.sharma@welldropp.internal']._id],
      [p2, workers['maya.patel@welldropp.internal']._id],
      [p3, workers['liam.chen@welldropp.internal']._id],
    ] as const) {
      await ProjectMembership.create({ projectId: proj._id, userId: uid, roleInProject: 'Lead Contributor' });
    }

    await Milestone.create([
      { projectId: p1._id, title: 'Dataset v2.1 Annotation Complete', status: 'COMPLETED', progress: 100, dueDate: new Date(Date.now() - 3 * 86400000), order: 1 },
      { projectId: p1._id, title: 'INT8 TensorRT Benchmark < 14ms', status: 'IN_PROGRESS', progress: 55, dueDate: new Date(Date.now() + 10 * 86400000), order: 2 },
      { projectId: p2._id, title: 'Android Push Channel Verification', status: 'IN_PROGRESS', progress: 70, dueDate: new Date(Date.now() + 7 * 86400000), order: 1 },
    ]);

    const sprint = await Sprint.create({
      projectId: p2._id,
      name: 'Sprint 14 — Liquid Glass & FCM',
      goal: 'Ship TaskFlow Kanban, atomic score approvals, and real-time notifications.',
      startDate: new Date(Date.now() - 5 * 86400000),
      endDate: new Date(Date.now() + 9 * 86400000),
      status: 'ACTIVE',
      createdBy: admin._id,
    });

    // Tasks
    const t1 = await Task.create({
      taskId: await generateSequenceId('task', 'WD-TSK', 4),
      title: 'Quantize YOLOv9-s defect checkpoint to INT8',
      description: 'Export calibrated ONNX graph and validate mAP@50 degradation stays below 1.2%.',
      projectId: p1._id,
      category: 'COMPUTER_VISION',
      priority: 'HIGH',
      status: 'IN_PROGRESS',
      assigneeIds: [workers['aarav.sharma@welldropp.internal']._id],
      primaryAssigneeId: workers['aarav.sharma@welldropp.internal']._id,
      reviewerId: admin._id,
      deadline: new Date(Date.now() + 2 * 86400000),
      complexity: 'HIGH',
      estimatedHours: 12,
      basePoints: 50,
      progress: 60,
      checklist: [
        { text: 'Prepare 500-image calibration subset', completed: true },
        { text: 'Export TensorRT engine plan', completed: false },
        { text: 'Log latency & mAP comparison in VisionLab', completed: false },
      ],
      createdBy: admin._id,
    });

    const t2 = await Task.create({
      taskId: await generateSequenceId('task', 'WD-TSK', 4),
      title: 'Implement offline submission idempotency sync',
      description: 'Queue task submissions while offline and replay safely with UUID idempotency keys.',
      projectId: p2._id,
      sprintId: sprint._id,
      category: 'SOFTWARE_DEV',
      priority: 'CRITICAL',
      status: 'SUBMITTED_FOR_REVIEW',
      assigneeIds: [workers['maya.patel@welldropp.internal']._id],
      primaryAssigneeId: workers['maya.patel@welldropp.internal']._id,
      reviewerId: admin._id,
      deadline: new Date(Date.now() + 1 * 86400000),
      complexity: 'HIGH',
      estimatedHours: 10,
      basePoints: 50,
      progress: 95,
      submittedAt: new Date(),
      createdBy: admin._id,
    });

    const t3 = await Task.create({
      taskId: await generateSequenceId('task', 'WD-TSK', 4),
      title: 'Literature review: FlashAttention edge kernels',
      description: 'Summarize throughput tradeoffs across Jetson Orin Nano and mobile NPUs.',
      projectId: p3._id,
      category: 'RESEARCH',
      priority: 'MEDIUM',
      status: 'COMPLETED',
      assigneeIds: [workers['liam.chen@welldropp.internal']._id],
      primaryAssigneeId: workers['liam.chen@welldropp.internal']._id,
      reviewerId: admin._id,
      deadline: new Date(Date.now() - 2 * 86400000),
      completedAt: new Date(Date.now() - 3 * 86400000),
      complexity: 'MEDIUM',
      estimatedHours: 8,
      basePoints: 25,
      qualityRating: 'EXCELLENT',
      qualityFactor: 1.1,
      earnedPoints: 27.5,
      progress: 100,
      createdBy: admin._id,
    });

    await TaskStatusHistory.create([
      { taskId: t1._id, fromStatus: 'ASSIGNED', toStatus: 'IN_PROGRESS', changedBy: workers['aarav.sharma@welldropp.internal']._id, note: 'Started INT8 calibration' },
      { taskId: t2._id, fromStatus: 'IN_PROGRESS', toStatus: 'SUBMITTED_FOR_REVIEW', changedBy: workers['maya.patel@welldropp.internal']._id, note: 'Submitted with tests' },
      { taskId: t3._id, fromStatus: 'SUBMITTED_FOR_REVIEW', toStatus: 'COMPLETED', changedBy: admin._id, note: 'Excellent benchmark matrix' },
    ]);

    await ScoreLedger.create({
      userId: workers['liam.chen@welldropp.internal']._id,
      taskId: t3._id,
      projectId: p3._id,
      teamId: teams.INNOVATE._id,
      entryType: 'TASK_APPROVAL',
      category: 'RESEARCH',
      basePoints: 25,
      qualityRating: 'EXCELLENT',
      qualityFactor: 1.1,
      earnedPoints: 27.5,
      timely: true,
      reason: `Approved task ${t3.taskId} (EXCELLENT)`,
      awardedBy: admin._id,
      idempotencyKey: `seed_approval:${String(t3._id)}`,
      awardedAt: new Date(Date.now() - 3 * 86400000),
    });
    await User.findByIdAndUpdate(workers['liam.chen@welldropp.internal']._id, { $inc: { totalPoints: 27.5 } });

    // Research Lab & VisionLab initial records
    await ResearchExperiment.create({
      experimentId: await generateSequenceId('research_exp', 'WD-EXP', 4),
      projectId: p3._id,
      title: '4-bit KV Cache Quantization on Vision-Language Encoders',
      objective: 'Cut peak VRAM usage by 45% without degrading OCR recall.',
      hypothesis: 'Per-channel asymmetric INT4 quantization retains >98% downstream accuracy.',
      methodology: 'Evaluated on 1,200 internal technical schematic crops across FP16, INT8, and INT4.',
      results: 'INT4 achieved 47% VRAM reduction and 97.6% recall at 1.4x throughput.',
      findings: 'Suitable for Jetson Orin Nano; recommend FP16 fallback for dense micro-text.',
      status: 'REVIEW',
      metrics: { vramReductionPct: 47, recallPct: 97.6, speedupX: 1.4 },
      authorIds: [workers['liam.chen@welldropp.internal']._id],
      tags: ['quantization', 'edge-ai', 'vlm'],
      createdBy: workers['liam.chen@welldropp.internal']._id,
    });

    const ds = await Dataset.create({
      datasetId: await generateSequenceId('dataset', 'WD-DS', 4),
      projectId: p1._id,
      name: 'SurfaceDefects-Line4',
      description: 'High-resolution industrial PCB & chassis surface inspection frames.',
      modality: 'IMAGE',
      taskType: 'Object Detection',
      classes: ['scratch', 'dent', 'solder_bridge', 'missing_pin'],
      versions: [
        {
          version: 'v2.1',
          sampleCount: 18420,
          storageUri: 's3://welldropp-datasets/surface-defects/v2.1',
          splitSummary: '70/15/15 train/val/test',
          releasedBy: workers['aarav.sharma@welldropp.internal']._id,
        },
      ],
      annotations: [
        {
          batchName: 'Batch-14 Solder Bridges',
          totalItems: 1200,
          annotatedItems: 980,
          assigneeId: workers['aarav.sharma@welldropp.internal']._id,
          status: 'IN_PROGRESS',
          tool: 'CVAT',
        },
      ],
      tags: ['pcb', 'production', 'detection'],
      createdBy: workers['aarav.sharma@welldropp.internal']._id,
    });

    const model = await ModelRegistry.create({
      modelId: await generateSequenceId('model', 'WD-MDL', 4),
      projectId: p1._id,
      name: 'DefectNet-YOLOv9s',
      architecture: 'YOLOv9-s',
      framework: 'PyTorch / TensorRT',
      taskType: 'Object Detection',
      currentVersion: '2.1.0',
      stage: 'STAGING',
      datasetId: ds._id,
      latestMetrics: { mAP50: 0.942, mAP50_95: 0.781, latencyMs: 12.4, f1: 0.918 },
      deployments: [
        {
          environment: 'STAGING',
          endpointOrTarget: 'jetson-orin-line4-staging',
          version: '2.1.0',
          status: 'DEPLOYED',
          deployedBy: admin._id,
        },
      ],
      ownerId: workers['aarav.sharma@welldropp.internal']._id,
      tags: ['yolo', 'edge', 'int8'],
    });

    await TrainingRun.create({
      runId: await generateSequenceId('training_run', 'WD-RUN', 4),
      projectId: p1._id,
      modelId: model._id,
      datasetId: ds._id,
      datasetVersion: 'v2.1',
      externalRunRef: 'mlflow://exp-42/run-9b1f',
      status: 'COMPLETED',
      hyperparameters: { lr: 0.001, batchSize: 32, optimizer: 'AdamW', imgsz: 640 },
      metrics: { mAP50: 0.942, mAP50_95: 0.781, latencyMs: 12.4, f1: 0.918 },
      epochs: 120,
      durationMinutes: 194,
      computeTarget: 'External A100 Cluster',
      notes: 'Best checkpoint before INT8 PTQ calibration.',
      startedAt: new Date(Date.now() - 4 * 86400000),
      finishedAt: new Date(Date.now() - 4 * 86400000 + 194 * 60000),
      createdBy: workers['aarav.sharma@welldropp.internal']._id,
    });

    await Announcement.create({
      title: 'Welcome to WellDropp WorkOS v1.0',
      body: 'All active engineering, R&D, and Computer Vision tasks are now tracked in WorkOS with verified score approvals and push alerts.',
      priority: 'IMPORTANT',
      audience: 'ALL',
      pinned: true,
      publishedBy: admin._id,
    });
  }

  console.log('[SEED] Completed successfully.');
  await disconnectDatabase();
}

seed().catch((err) => {
  console.error('[SEED] Failed');
  process.exit(1);
});
