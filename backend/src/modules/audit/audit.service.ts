import { Request } from 'express';
import { AuditLog } from '../../models/AuditLog';
import { logger } from '../../config/logger';

export interface AuditInput {
  req?: Request;
  actorId?: string | null;
  actorRole?: string;
  actorEmpId?: string;
  action: string;
  entityType: string;
  entityId?: string;
  summary: string;
  metadata?: Record<string, unknown>;
}

export async function logAudit(input: AuditInput): Promise<void> {
  try {
    const actorId = input.actorId ?? input.req?.user?.id ?? null;
    const actorRole = input.actorRole ?? input.req?.user?.role ?? 'SYSTEM';
    const actorEmpId = input.actorEmpId ?? input.req?.user?.empId ?? '';
    await AuditLog.create({
      actorId,
      actorRole,
      actorEmpId,
      action: input.action,
      entityType: input.entityType,
      entityId: input.entityId || '',
      summary: input.summary,
      metadata: input.metadata || {},
      ipAddress: input.req?.ip || input.req?.socket?.remoteAddress || '',
      userAgent: input.req?.headers?.['user-agent'] || '',
    });
  } catch (err) {
    logger.error('Audit log write failed', {
      action: input.action,
      error: err instanceof Error ? err.message : String(err),
    });
  }
}
