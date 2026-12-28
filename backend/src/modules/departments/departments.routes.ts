import { Router } from 'express';
import { z } from 'zod';
import { authenticate, requirePasswordChanged } from '../../middleware/auth';
import { requireAdmin } from '../../middleware/authorize';
import { AppError, asyncHandler } from '../../middleware/errorHandler';
import { validate } from '../../middleware/validate';
import { Department } from '../../models/Department';
import { Position } from '../../models/Position';
import { Team } from '../../models/Team';
import { User } from '../../models/User';
import { isValidObjectId } from '../../utils/pagination';
import { logAudit } from '../audit/audit.service';

const router = Router();
router.use(authenticate, requirePasswordChanged);

const departmentSchema = z.object({
  code: z.string().min(2).max(20),
  name: z.string().min(2).max(100),
  description: z.string().max(500).optional().default(''),
  headUserId: z.string().nullable().optional(),
});

const positionSchema = z.object({
  code: z.string().min(2).max(20),
  title: z.string().min(2).max(100),
  departmentId: z.string().nullable().optional(),
  level: z.string().max(40).optional().default('Mid'),
  description: z.string().max(500).optional().default(''),
});

router.get(
  '/',
  asyncHandler(async (_req, res) => {
    const [depts, memberCounts, teamCounts] = await Promise.all([
      Department.find({ active: true })
        .populate('headUserId', 'empId fullName designation')
        .sort({ name: 1 })
        .lean(),
      User.aggregate([
        { $match: { status: 'ACTIVE', departmentId: { $ne: null } } },
        { $group: { _id: '$departmentId', count: { $sum: 1 } } },
      ]),
      Team.aggregate([
        { $match: { active: true, departmentId: { $ne: null } } },
        { $group: { _id: '$departmentId', count: { $sum: 1 } } },
      ]),
    ]);

    const mMap = new Map(memberCounts.map((r) => [String(r._id), r.count]));
    const tMap = new Map(teamCounts.map((r) => [String(r._id), r.count]));

    res.json({
      success: true,
      data: depts.map((d) => ({
        ...d,
        id: String(d._id),
        employeeCount: mMap.get(String(d._id)) || 0,
        teamCount: tMap.get(String(d._id)) || 0,
      })),
    });
  })
);

router.post(
  '/',
  requireAdmin,
  validate(departmentSchema),
  asyncHandler(async (req, res) => {
    const dept = await Department.create({
      code: req.body.code.toUpperCase().trim(),
      name: req.body.name.trim(),
      description: req.body.description || '',
      headUserId: req.body.headUserId || null,
    });
    await logAudit({
      req,
      action: 'DEPARTMENT_CREATED',
      entityType: 'Department',
      entityId: String(dept._id),
      summary: `Created department ${dept.name} (${dept.code})`,
    });
    res.status(201).json({ success: true, data: { ...dept.toObject(), id: String(dept._id) } });
  })
);

router.patch(
  '/:id',
  requireAdmin,
  validate(departmentSchema.partial().extend({ active: z.boolean().optional() })),
  asyncHandler(async (req, res) => {
    if (!isValidObjectId(req.params.id)) throw new AppError(400, 'Invalid department ID', 'INVALID_ID');
    const dept = await Department.findByIdAndUpdate(
      req.params.id,
      { $set: req.body },
      { new: true, runValidators: true }
    ).lean();
    if (!dept) throw new AppError(404, 'Department not found', 'NOT_FOUND');
    res.json({ success: true, data: { ...dept, id: String(dept._id) } });
  })
);

router.delete(
  '/:id',
  requireAdmin,
  asyncHandler(async (req, res) => {
    if (!isValidObjectId(req.params.id)) throw new AppError(400, 'Invalid department ID', 'INVALID_ID');
    const dept = await Department.findByIdAndUpdate(
      req.params.id,
      { $set: { active: false } },
      { new: true }
    ).lean();
    if (!dept) throw new AppError(404, 'Department not found', 'NOT_FOUND');

    await Promise.all([
      User.updateMany({ departmentId: dept._id }, { $set: { departmentId: null } }),
      Team.updateMany({ departmentId: dept._id }, { $set: { departmentId: null } }),
    ]);

    await logAudit({
      req,
      action: 'DEPARTMENT_DELETED',
      entityType: 'Department',
      entityId: String(dept._id),
      summary: `Deleted department ${dept.name} (${dept.code})`,
    });

    res.json({ success: true, data: { deleted: true } });
  })
);

// Positions
router.get(
  '/positions/list',
  asyncHandler(async (_req, res) => {
    const positions = await Position.find({ active: true })
      .populate('departmentId', 'code name')
      .sort({ title: 1 })
      .lean();
    res.json({
      success: true,
      data: positions.map((p) => ({ ...p, id: String(p._id) })),
    });
  })
);

router.post(
  '/positions',
  requireAdmin,
  validate(positionSchema),
  asyncHandler(async (req, res) => {
    const position = await Position.create({
      code: req.body.code.toUpperCase().trim(),
      title: req.body.title.trim(),
      departmentId: req.body.departmentId || null,
      level: req.body.level,
      description: req.body.description || '',
    });
    res.status(201).json({
      success: true,
      data: { ...position.toObject(), id: String(position._id) },
    });
  })
);

export const departmentsRouter = router;
