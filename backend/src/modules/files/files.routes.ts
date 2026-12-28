import { Router } from 'express';
import fs from 'fs';
import path from 'path';
import { getLocalUploadRoot, getStorageStatus, storeFile } from '../../config/storage';
import { authenticate, requirePasswordChanged } from '../../middleware/auth';
import { AppError, asyncHandler } from '../../middleware/errorHandler';
import { uploadMultiple, uploadSingle } from '../../middleware/upload';

const router = Router();
router.use(authenticate, requirePasswordChanged);

router.get(
  '/status',
  asyncHandler(async (_req, res) => {
    res.json({ success: true, data: getStorageStatus() });
  })
);

router.post(
  '/upload',
  uploadSingle.single('file'),
  asyncHandler(async (req, res) => {
    if (!req.file) {
      throw new AppError(400, 'No file provided', 'FILE_MISSING');
    }
    const rawFolder = typeof req.body?.folder === 'string' ? req.body.folder : 'general';
    const safeFolder = rawFolder.replace(/[^a-zA-Z0-9_-]/g, '') || 'general';
    const stored = await storeFile(
      req.file.buffer,
      req.file.originalname,
      req.file.mimetype,
      `${safeFolder}/${req.user!.id}`
    );
    res.status(201).json({ success: true, data: stored });
  })
);

router.post(
  '/upload-multiple',
  uploadMultiple.array('files', 5),
  asyncHandler(async (req, res) => {
    const files = (req.files as Express.Multer.File[]) || [];
    if (!files.length) {
      throw new AppError(400, 'No files provided', 'FILE_MISSING');
    }
    const rawFolder = typeof req.body?.folder === 'string' ? req.body.folder : 'evidence';
    const safeFolder = rawFolder.replace(/[^a-zA-Z0-9_-]/g, '') || 'evidence';
    const results = await Promise.all(
      files.map((f) => storeFile(f.buffer, f.originalname, f.mimetype, `${safeFolder}/${req.user!.id}`))
    );
    res.status(201).json({ success: true, data: results });
  })
);

router.get(
  '/download/:key(*)',
  asyncHandler(async (req, res) => {
    const key = decodeURIComponent(req.params.key || '');
    const root = getLocalUploadRoot();
    const resolved = path.resolve(root, key);
    if (!resolved.startsWith(root + path.sep) || !fs.existsSync(resolved)) {
      throw new AppError(404, 'File not found', 'NOT_FOUND');
    }
    res.sendFile(resolved);
  })
);

export const filesRouter = router;
