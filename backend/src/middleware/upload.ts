import multer from 'multer';
import path from 'path';
import { env } from '../config/env';
import { AppError } from './errorHandler';

const ALLOWED_MIME_TYPES = new Set([
  'image/jpeg',
  'image/png',
  'image/webp',
  'image/gif',
  'application/pdf',
  'text/plain',
  'text/csv',
  'application/json',
  'application/zip',
  'application/msword',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  'application/vnd.ms-excel',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  'application/vnd.openxmlformats-officedocument.presentationml.presentation',
]);

const ALLOWED_EXTENSIONS = new Set([
  '.jpg',
  '.jpeg',
  '.png',
  '.webp',
  '.gif',
  '.pdf',
  '.txt',
  '.csv',
  '.json',
  '.zip',
  '.doc',
  '.docx',
  '.xls',
  '.xlsx',
  '.pptx',
  '.md',
]);

export const uploadSingle = multer({
  storage: multer.memoryStorage(),
  limits: {
    fileSize: env.MAX_UPLOAD_SIZE_MB * 1024 * 1024,
    files: 1,
  },
  fileFilter: (_req, file, cb) => {
    const ext = path.extname(file.originalname || '').toLowerCase();
    if (!ALLOWED_EXTENSIONS.has(ext) || (!ALLOWED_MIME_TYPES.has(file.mimetype) && file.mimetype !== 'application/octet-stream')) {
      return cb(new AppError(400, `Unsupported file type: ${ext || file.mimetype}`, 'INVALID_FILE_TYPE'));
    }
    cb(null, true);
  },
});

export const uploadMultiple = multer({
  storage: multer.memoryStorage(),
  limits: {
    fileSize: env.MAX_UPLOAD_SIZE_MB * 1024 * 1024,
    files: 5,
  },
  fileFilter: (_req, file, cb) => {
    const ext = path.extname(file.originalname || '').toLowerCase();
    if (!ALLOWED_EXTENSIONS.has(ext) || (!ALLOWED_MIME_TYPES.has(file.mimetype) && file.mimetype !== 'application/octet-stream')) {
      return cb(new AppError(400, `Unsupported file type: ${ext || file.mimetype}`, 'INVALID_FILE_TYPE'));
    }
    cb(null, true);
  },
});
