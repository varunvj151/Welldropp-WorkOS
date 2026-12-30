import { NextFunction, Request, Response } from 'express';
import { ZodError } from 'zod';
import { logger } from '../config/logger';

export class AppError extends Error {
  public readonly statusCode: number;
  public readonly code: string;
  public readonly details?: unknown;

  constructor(statusCode: number, message: string, code = 'ERROR', details?: unknown) {
    super(message);
    this.statusCode = statusCode;
    this.code = code;
    this.details = details;
    Object.setPrototypeOf(this, AppError.prototype);
  }
}

export function asyncHandler(
  fn: (req: Request, res: Response, next: NextFunction) => Promise<unknown>
) {
  return (req: Request, res: Response, next: NextFunction): void => {
    Promise.resolve(fn(req, res, next)).catch(next);
  };
}

export function notFoundHandler(req: Request, _res: Response, next: NextFunction): void {
  next(new AppError(404, 'Route not found', 'NOT_FOUND'));
}

export function errorHandler(
  err: unknown,
  req: Request,
  res: Response,
  _next: NextFunction
): void {
  if (err instanceof AppError) {
    res.status(err.statusCode).json({
      success: false,
      error: {
        code: err.code,
        message: err.message,
        ...(err.details !== undefined ? { details: err.details } : {}),
      },
    });
    return;
  }

  if (err instanceof ZodError) {
    res.status(400).json({
      success: false,
      error: {
        code: 'VALIDATION_ERROR',
        message: 'Request validation failed',
        details: err.issues.map((i) => ({
          path: i.path.join('.'),
          message: i.message,
        })),
      },
    });
    return;
  }

  // Mongoose duplicate key error
  const anyErr = err as { code?: number; keyPattern?: Record<string, number>; name?: string; message?: string };
  if (anyErr?.code === 11000) {
    const fields = Object.keys(anyErr.keyPattern || {});
    res.status(409).json({
      success: false,
      error: {
        code: 'DUPLICATE_KEY',
        message: fields.length
          ? `A record with that ${fields.join(', ')} already exists`
          : 'Duplicate resource conflict',
        details: { fields },
      },
    });
    return;
  }

  if (anyErr?.name === 'VersionError') {
    res.status(409).json({ success: false, error: { code: 'STALE_WRITE', message: 'Task changed. Reload and retry.' } });
    return;
  }
  if (anyErr?.name === 'CastError') {
    res.status(400).json({
      success: false,
      error: {
        code: 'INVALID_ID',
        message: 'Invalid identifier format',
      },
    });
    return;
  }

  if (anyErr?.name === 'ValidationError') {
    res.status(400).json({
      success: false,
      error: {
        code: 'SCHEMA_VALIDATION_ERROR',
        message: 'Database validation failed',
      },
    });
    return;
  }

  if (anyErr?.name === 'MulterError') {
    res.status(400).json({
      success: false,
      error: {
        code: 'UPLOAD_ERROR',
        message: anyErr.message || 'File upload failed',
      },
    });
    return;
  }

  const status = (err as { status?: number })?.status;
  const code = status === 413 ? 413 : status === 400 ? 400 : anyErr?.name?.startsWith('Mongo') ? 503 : 500;
  logger.error('Request failed', { method: req.method, status: code });
  res.status(code).json({ success: false, error: {
    code: code === 503 ? 'DEPENDENCY_UNAVAILABLE' : 'REQUEST_FAILED',
    message: code < 500 ? 'Invalid request' : 'Request could not be completed',
  } });
}
