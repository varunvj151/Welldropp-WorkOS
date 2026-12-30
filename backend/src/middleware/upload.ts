import multer from 'multer';
import path from 'path';
import { env } from '../config/env';
import { AppError } from './errorHandler';

// Validate declared type, extension and bytes before any object is written.
const types: Record<string, string> = {
  jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', webp: 'image/webp', gif: 'image/gif',
  pdf: 'application/pdf', txt: 'text/plain', md: 'text/plain', csv: 'text/csv', json: 'application/json',
  zip: 'application/zip', doc: 'application/msword', xls: 'application/vnd.ms-excel',
  docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  pptx: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
};
export function validateFile(file: Express.Multer.File) {
  const ext = path.extname(file.originalname).toLowerCase().slice(1);
  const type = types[ext];
  const data = file.buffer;
  const invalid = new AppError(400, 'File type or contents invalid', 'INVALID_FILE_TYPE');
  if (!Object.hasOwn(types, ext) || !data.length || file.originalname.length > 180 ||
      ![type, 'application/octet-stream', ...(ext === 'md' ? ['text/markdown'] : [])].includes(file.mimetype)) throw invalid;
  const header = data.subarray(0, 12).toString('latin1');
  const zip = header.startsWith('PK\x03\x04');
  const office: Record<string, string> = { docx: 'word/', xlsx: 'xl/', pptx: 'ppt/' };
  let valid = false;
  switch (ext) {
    case 'jpeg': case 'jpg': valid = header.startsWith('\xff\xd8\xff'); break;
    case 'png': valid = header.startsWith('\x89PNG\r\n\x1a\n'); break;
    case 'webp': valid = header.startsWith('RIFF') && header.endsWith('WEBP'); break;
    case 'gif': valid = /^GIF8[79]a/.test(header); break;
    case 'pdf': valid = header.startsWith('%PDF-'); break;
    case 'doc': case 'xls': valid = header.startsWith('\xd0\xcf\x11\xe0\xa1\xb1\x1a\xe1'); break;
    case 'zip': valid = zip; break;
    case 'docx': case 'xlsx': case 'pptx':
      valid = zip && data.includes('[Content_Types].xml') && data.includes(office[ext]); break;
    default:
      try {
        const text = new TextDecoder('utf-8', { fatal: true }).decode(data);
        if (ext === 'json') JSON.parse(text);
        valid = !text.includes('\0');
      } catch { valid = false; }
  }
  if (!valid) throw invalid;
  file.mimetype = type;
}

export const uploads = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: env.MAX_UPLOAD_SIZE_MB * 1024 * 1024, files: 5, fields: 3,
    fieldSize: 1024, fieldNameSize: 64, parts: 10 },
});
