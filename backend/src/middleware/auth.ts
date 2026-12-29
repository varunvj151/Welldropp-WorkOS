import { NextFunction, Request, Response } from 'express';
import { User } from '../models/User';
import { Role, verifyAccessToken } from '../utils/crypto';
import { AppError } from './errorHandler';

export interface AuthUser {
  sid: string;
  id: string;
  empId: string;
  email: string;
  fullName: string;
  role: Role;
  departmentId?: string | null;
  mustChangePassword: boolean;
  tokenVersion: number;
}

declare global {
  namespace Express {
    interface Request {
      user?: AuthUser;
    }
  }
}

export async function authenticate(req: Request, _res: Response, next: NextFunction): Promise<void> {
  try {
    const authHeader = req.headers.authorization;
    if (!authHeader || !authHeader.startsWith('Bearer ')) {
      throw new AppError(401, 'Authentication required', 'UNAUTHENTICATED');
    }

    const token = authHeader.slice(7).trim();
    if (!token) {
      throw new AppError(401, 'Authentication token missing', 'UNAUTHENTICATED');
    }

    let payload;
    try {
      payload = verifyAccessToken(token);
    } catch {
      throw new AppError(401, 'Invalid or expired access token', 'TOKEN_EXPIRED');
    }

    const user = await User.findById(payload.sub)
      .select('_id empId email fullName role status departmentId mustChangePassword tokenVersion +refreshTokens')
      .lean();

    if (!user) {
      throw new AppError(401, 'Account not found', 'UNAUTHENTICATED');
    }

    if (user.status !== 'ACTIVE') {
      throw new AppError(403, 'Account has been deactivated', 'ACCOUNT_DEACTIVATED');
    }

    if (user.tokenVersion !== payload.tokenVersion || !user.refreshTokens.some(t => t.sid === payload.sid && t.expiresAt > new Date())) {
      throw new AppError(401, 'Session has been revoked. Please sign in again.', 'SESSION_REVOKED');
    }

    req.user = {
      sid: payload.sid,
      id: String(user._id),
      empId: user.empId,
      email: user.email,
      fullName: user.fullName,
      role: user.role as Role,
      departmentId: user.departmentId ? String(user.departmentId) : null,
      mustChangePassword: Boolean(user.mustChangePassword),
      tokenVersion: user.tokenVersion,
    };

    next();
  } catch (err) {
    next(err);
  }
}

/**
 * Blocks access to business endpoints while the employee still uses a
 * temporary password issued by an admin.
 */
export function requirePasswordChanged(req: Request, _res: Response, next: NextFunction): void {
  if (!req.user) {
    return next(new AppError(401, 'Authentication required', 'UNAUTHENTICATED'));
  }
  if (req.user.mustChangePassword) {
    return next(
      new AppError(
        403,
        'You must create a permanent password before accessing WorkOS',
        'PASSWORD_CHANGE_REQUIRED'
      )
    );
  }
  next();
}
