import { Router, RequestHandler } from 'express';
import { createHash } from 'crypto';
import { ClientSession } from 'mongoose';
import { env } from '../../config/env';
import { getStorageStatus, readStoredFile, removeStoredFile, storeFile } from '../../config/storage';
import { authenticate, requirePasswordChanged } from '../../middleware/auth';
import { canUserAccessTask } from '../../middleware/authorize';
import { AppError, asyncHandler } from '../../middleware/errorHandler';
import { uploads, validateFile } from '../../middleware/upload';
import { StoredObject } from '../../models/StoredObject';
import { TaskComment } from '../../models/TaskComment';
import { TaskSubmission } from '../../models/TaskSubmission';
import { isValidObjectId } from '../../utils/pagination';

const router = Router();
router.use(authenticate, requirePasswordChanged);
router.get('/status', (_req, res) => { res.json({ success: true, data: getStorageStatus() }); });

const digest = (buffer: Buffer) => createHash('sha256').update(buffer).digest('hex');
const reference = (id: string) => '/files/download/' + id;
const unavailable = () => new AppError(503, 'Evidence storage unavailable', 'STORAGE_UNAVAILABLE');

// Reserve before Multer buffers data. Each multi-upload has at most five buffers.
let active = 0;
const reserve: RequestHandler = (_req, res, next) => {
  if (active >= 2) return next(new AppError(429, 'File service busy, retry later', 'FILE_BUSY'));
  active++;
  res.once('close', () => { active--; });
  next();
};

export async function retryCleanup(id: string) {
  const row = await StoredObject.findOne({ _id: id, status: 'cleanup', taskId: null });
  if (!row) return;
  await removeStoredFile(id, row.provider);
  await StoredObject.updateOne({ _id: id, status: 'cleanup' }, { status: 'removed' });
}

const upload = asyncHandler(async (req, res) => {
  const files = req.file ? [req.file] : req.files as Express.Multer.File[];
  if (!files?.length) throw new AppError(400, 'No file provided', 'FILE_MISSING');
  files.forEach(validateFile);
  const rows = files.map(file => new StoredObject({
    ownerId: req.user!.id, provider: env.STORAGE_PROVIDER, name: file.originalname,
    mimeType: file.mimetype, status: 'uploading', sizeBytes: file.size, sha256: digest(file.buffer),
  }));
  try {
    for (const [i, row] of rows.entries()) {
      if (req.destroyed && !req.complete || res.destroyed) throw unavailable();
      await row.save();
      await storeFile(String(row._id), row.provider, files[i], row.sha256);
    }
    if (res.destroyed) throw unavailable();
    await StoredObject.updateMany({ _id: { $in: rows.map(row => row._id) } }, { status: 'ready' });
  } catch {
    for (const row of rows) {
      if (row.isNew) continue;
      await StoredObject.updateOne({ _id: row._id, taskId: null }, { status: 'cleanup' });
      await retryCleanup(String(row._id)).catch(() => {}); // persistent cleanup marker survives failure
    }
    throw unavailable();
  }
  const results = rows.map(row => ({
    key: String(row._id), url: reference(String(row._id)), originalName: row.name, mimeType: row.mimeType,
    sizeBytes: row.sizeBytes, sha256: row.sha256, storageProvider: row.provider,
  }));
  res.status(201).json({ success: true, data: req.file ? results[0] : results });
});
router.post('/upload', reserve, uploads.single('file'), upload);
router.post('/upload-multiple', reserve, uploads.array('files', 5), upload);

// Persist authoritative metadata only. An uploaded object cannot be linked to another task.
export async function bindAttachments(items: { url: string }[], ownerId: string, taskId: string, session: ClientSession | null) {
  if (items.length > 20) throw new AppError(400, 'Too many attachments', 'INVALID_ATTACHMENT');
  const result = [];
  for (const item of items) {
    const id = /^\/files\/download\/([0-9a-f]{24})$/.exec(item.url)?.[1];
    if (!id) throw new AppError(400, 'Invalid attachment reference', 'INVALID_ATTACHMENT');
    const row = await StoredObject.findOneAndUpdate({
      _id: id, ownerId, status: 'ready', $or: [{ taskId: null }, { taskId }],
    }, { $set: { taskId } }, { session, returnDocument: 'after' });
    if (!row) throw new AppError(404, 'Attachment unavailable', 'NOT_FOUND');
    result.push({ name: row.name, storageKey: id, storageProvider: row.provider,
      url: reference(id), mimeType: row.mimeType, sizeBytes: row.sizeBytes });
  }
  return result;
}

router.get('/download/:id', reserve, asyncHandler(async (req, res) => {
  const missing = new AppError(404, 'File unavailable', 'NOT_FOUND');
  const id = req.params.id;
  if (!isValidObjectId(id)) throw missing;
  const row = await StoredObject.findOne({ _id: id, status: 'ready' }).lean();
  if (!row) throw missing;
  if (!row.taskId) {
    if (String(row.ownerId) !== req.user!.id) throw missing;
  } else {
    const scope = { taskId: row.taskId, 'attachments.storageKey': id };
    const access = await canUserAccessTask(req.user!.id, req.user!.role, String(row.taskId));
    if (!access.allowed || !(await TaskSubmission.exists(scope) || await TaskComment.exists(scope))) throw missing;
  }
  const bytes = await readStoredFile(id, row.provider, row.sizeBytes).catch(() => { throw unavailable(); });
  if (bytes.length !== row.sizeBytes || digest(bytes) !== row.sha256) throw unavailable();
  res.set('Cache-Control', 'private, no-store').attachment(row.name).type('application/octet-stream').send(bytes);
}));

export const filesRouter = router;
