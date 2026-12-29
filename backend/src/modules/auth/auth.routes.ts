import { disconnectUser } from '../../realtime/socket';
import { Router } from 'express';
import { z } from 'zod';
import { authenticate } from '../../middleware/auth';
import { AppError, asyncHandler } from '../../middleware/errorHandler';
import { authRateLimiter, refreshRateLimiter } from '../../middleware/rateLimit';
import { validate } from '../../middleware/validate';
import { DeviceToken } from '../../models/DeviceToken';
import { TeamMembership } from '../../models/TeamMembership';
import { User } from '../../models/User';
import {
  hashPassword,
  Role,
  sha256Hex,
  signAccessToken,
  signRefreshToken,
  verifyPassword,
  verifyRefreshToken,
} from '../../utils/crypto';
import { logAudit } from '../audit/audit.service';

const router = Router();

const loginSchema = z.object({
  identifier: z.string().min(2).max(160), // email or empId
  password: z.string().min(1).max(200),
  deviceLabel: z.string().max(120).optional().default('Android'),
});

const refreshSchema = z.object({
  refreshToken: z.string().min(10),
  deviceLabel: z.string().max(120).optional().default('Android'),
});

const changePasswordSchema = z.object({
  currentPassword: z.string().min(1).max(200),
  newPassword: z
    .string()
    .min(10, 'Password must be at least 10 characters long')
    .max(128)
    .refine((s) => Buffer.byteLength(s) <= 72, 'Use at most 72 UTF-8 bytes')
    .regex(/[A-Z]/, 'Password must contain an uppercase letter')
    .regex(/[a-z]/, 'Password must contain a lowercase letter')
    .regex(/[0-9]/, 'Password must contain a number')
    .regex(/[^A-Za-z0-9]/, 'Password must contain a special character'),
});

const updateProfileSchema = z.object({
  fullName: z.string().min(2).max(120).optional(),
  phone: z.string().max(32).optional(),
  themePreference: z.enum(['light', 'dark', 'system']).optional(),
});

async function sanitizeUserResponse(userId: string) {
  const user = await User.findById(userId)
    .populate('departmentId', 'code name')
    .populate('positionId', 'code title level')
    .lean();
  if (!user) return null;
  const memberships = await TeamMembership.find({ userId, active: true })
    .populate('teamId', 'code name focusArea')
    .lean();
  return {
    id: String(user._id),
    empId: user.empId,
    email: user.email,
    fullName: user.fullName,
    phone: user.phone || '',
    avatarUrl: user.avatarUrl || '',
    role: user.role,
    status: user.status,
    department: user.departmentId || null,
    position: user.positionId || null,
    designation: user.designation || '',
    skills: user.skills || [],
    joinedAt: user.joinedAt,
    mustChangePassword: Boolean(user.mustChangePassword),
    totalPoints: user.totalPoints || 0,
    notificationPrefs: user.notificationPrefs,
    themePreference: user.themePreference || 'system',
    teams: memberships.map((m) => ({
      team: m.teamId,
      isPrimary: m.isPrimary,
      roleInTeam: m.roleInTeam,
    })),
    lastLoginAt: user.lastLoginAt,
  };
}

// Public registration is intentionally NOT implemented (internal employees only).
router.post(
  '/login',
  authRateLimiter,
  validate(loginSchema),
  asyncHandler(async (req, res) => {
    const rawId = req.body.identifier.trim();
    const user = await User.findOne({
      $or: [{ email: rawId.toLowerCase() }, { empId: rawId.toUpperCase() }],
    }).select('+passwordHash +refreshTokens');

    if (!user) {
      throw new AppError(401, 'Invalid credentials', 'INVALID_CREDENTIALS');
    }

    if (user.status !== 'ACTIVE') {
      throw new AppError(403, 'Account has been deactivated. Contact your administrator.', 'ACCOUNT_DEACTIVATED');
    }

    const valid = await verifyPassword(req.body.password, user.passwordHash);
    if (!valid) {
      await logAudit({
        req,
        actorId: String(user._id),
        actorRole: user.role,
        actorEmpId: user.empId,
        action: 'AUTH_LOGIN_FAILED',
        entityType: 'User',
        entityId: String(user._id),
        summary: `Failed login attempt for ${user.empId}`,
      });
      throw new AppError(401, 'Invalid credentials', 'INVALID_CREDENTIALS');
    }

    const refresh = signRefreshToken({
      id: String(user._id),
      tokenVersion: user.tokenVersion,
    });

    const accessToken = signAccessToken({
      sid: refresh.jti, id: String(user._id), empId: user.empId,
      role: user.role, tokenVersion: user.tokenVersion,
    });
    const now = new Date();
    const saved = await User.updateOne(
      { _id: user._id, tokenVersion: user.tokenVersion, status: 'ACTIVE' },
      { $set: { lastLoginAt: now }, $push: { refreshTokens: { $each: [{
        jti: refresh.jti, sid: refresh.jti, tokenHash: sha256Hex(refresh.token),
        deviceLabel: req.body.deviceLabel, expiresAt: refresh.expiresAt, createdAt: now,
      }], $slice: -10 } } }
    );
    if (!saved.matchedCount) throw new AppError(401, 'Sign in again', 'SESSION_REVOKED');

    await logAudit({
      req,
      actorId: String(user._id),
      actorRole: user.role,
      actorEmpId: user.empId,
      action: 'AUTH_LOGIN_SUCCESS',
      entityType: 'User',
      entityId: String(user._id),
      summary: `${user.fullName} (${user.empId}) signed in`,
    });

    const profile = await sanitizeUserResponse(String(user._id));
    res.json({
      success: true,
      data: {
        accessToken,
        refreshToken: refresh.token,
        user: profile,
      },
    });
  })
);

router.post(
  '/refresh',
  refreshRateLimiter,
  validate(refreshSchema),
  asyncHandler(async (req, res) => {
    let payload;
    try {
      payload = verifyRefreshToken(req.body.refreshToken);
    } catch {
      throw new AppError(401, 'Invalid or expired refresh token', 'REFRESH_INVALID');
    }

    const user = await User.findById(payload.sub).select('+refreshTokens');
    if (!user || user.status !== 'ACTIVE' || user.tokenVersion !== payload.tokenVersion) {
      throw new AppError(401, 'Session revoked', 'SESSION_REVOKED');
    }

    const incomingHash = sha256Hex(req.body.refreshToken);
    const entry = user.refreshTokens.find(t => t.jti === payload.jti && t.tokenHash === incomingHash);
    const sid = entry?.sid || payload.jti;
    const nextRefresh = signRefreshToken({ id: payload.sub, tokenVersion: payload.tokenVersion });
    // The old token can be consumed by exactly one update, even across processes.
    const rotated = await User.updateOne({
      _id: user._id, status: 'ACTIVE', tokenVersion: payload.tokenVersion,
      refreshTokens: { $elemMatch: { jti: payload.jti, tokenHash: incomingHash, expiresAt: { $gt: new Date() } } },
    }, { $set: { 'refreshTokens.$': {
      sid, jti: nextRefresh.jti, tokenHash: sha256Hex(nextRefresh.token),
      expiresAt: nextRefresh.expiresAt, deviceLabel: req.body.deviceLabel, createdAt: new Date(),
    } } });
    if (!rotated.modifiedCount) {
      await User.updateOne({ _id: user._id, tokenVersion: payload.tokenVersion },
        { $inc: { tokenVersion: 1 }, $set: { refreshTokens: [] } });
      disconnectUser(payload.sub);
      await DeviceToken.updateMany({ userId: user._id }, { $set: { active: false } });
      await logAudit({
        req,
        actorId: String(user._id),
        actorRole: user.role,
        actorEmpId: user.empId,
        action: 'AUTH_REFRESH_REUSE_DETECTED',
        entityType: 'User',
        entityId: String(user._id),
        summary: `Possible refresh token reuse detected for ${user.empId}; all sessions revoked`,
      });
      throw new AppError(401, 'Refresh token reuse detected. Please sign in again.', 'SESSION_REVOKED');
    }

    const accessToken = signAccessToken({
      sid,
      id: String(user._id),
      empId: user.empId,
      role: user.role as Role,
      tokenVersion: user.tokenVersion,
    });

    res.json({
      success: true,
      data: {
        accessToken,
        refreshToken: nextRefresh.token,
      },
    });
  })
);

router.post(
  '/logout',
  authenticate,
  asyncHandler(async (req, res) => {
    const deviceToken = typeof req.body?.deviceToken === 'string' ? req.body.deviceToken : null;
    await User.updateOne({ _id: req.user!.id }, { $pull: { refreshTokens: { sid: req.user!.sid } } });
    disconnectUser(req.user!.id, req.user!.sid);

    await DeviceToken.updateMany({ userId: req.user!.id,
      $or: [{ sid: req.user!.sid }, ...(deviceToken ? [{ token: deviceToken }] : [])],
    }, { $set: { active: false } });

    await logAudit({
      req,
      action: 'AUTH_LOGOUT',
      entityType: 'User',
      entityId: req.user!.id,
      summary: `${req.user!.empId} signed out`,
    });

    res.json({ success: true, data: { loggedOut: true } });
  })
);

router.post(
  '/revoke-all',
  authenticate,
  asyncHandler(async (req, res) => {
    await User.updateOne(
      { _id: req.user!.id },
      { $inc: { tokenVersion: 1 }, $set: { refreshTokens: [] } }
    );
    disconnectUser(req.user!.id);
    await DeviceToken.updateMany({ userId: req.user!.id }, { $set: { active: false } });
    await logAudit({
      req,
      action: 'AUTH_REVOKE_ALL_SESSIONS',
      entityType: 'User',
      entityId: req.user!.id,
      summary: `${req.user!.empId} revoked all active sessions`,
    });
    res.json({ success: true, data: { revoked: true } });
  })
);

router.get(
  '/me',
  authenticate,
  asyncHandler(async (req, res) => {
    const profile = await sanitizeUserResponse(req.user!.id);
    if (!profile) throw new AppError(404, 'User not found', 'NOT_FOUND');
    res.json({ success: true, data: profile });
  })
);

router.patch(
  '/me',
  authenticate,
  validate(updateProfileSchema),
  asyncHandler(async (req, res) => {
    const allowed: Record<string, unknown> = {};
    if (req.body.fullName !== undefined) allowed.fullName = req.body.fullName.trim();
    if (req.body.phone !== undefined) allowed.phone = req.body.phone.trim();
    if (req.body.themePreference !== undefined) allowed.themePreference = req.body.themePreference;

    await User.findByIdAndUpdate(req.user!.id, { $set: allowed });
    const profile = await sanitizeUserResponse(req.user!.id);
    res.json({ success: true, data: profile });
  })
);

router.post(
  '/change-password',
  authenticate,
  validate(changePasswordSchema),
  asyncHandler(async (req, res) => {
    const user = await User.findById(req.user!.id).select('+passwordHash +refreshTokens');
    if (!user) throw new AppError(404, 'User not found', 'NOT_FOUND');

    const matches = await verifyPassword(req.body.currentPassword, user.passwordHash);
    if (!matches) {
      throw new AppError(400, 'Current password is incorrect', 'INVALID_CURRENT_PASSWORD');
    }

    if (req.body.currentPassword === req.body.newPassword) {
      throw new AppError(400, 'New password must be different from current password', 'PASSWORD_REUSE');
    }

    user.passwordHash = await hashPassword(req.body.newPassword);
    user.mustChangePassword = false;
    user.passwordChangedAt = new Date();
    user.tokenVersion += 1;

    // Issue fresh session tokens after password change
    const nextRefresh = signRefreshToken({
      id: String(user._id),
      tokenVersion: user.tokenVersion,
    });
    user.refreshTokens = [
      {
        sid: nextRefresh.jti,
        jti: nextRefresh.jti,
        tokenHash: sha256Hex(nextRefresh.token),
        deviceLabel: 'PasswordChangeSession',
        expiresAt: nextRefresh.expiresAt,
        createdAt: new Date(),
      },
    ];
    const changed = await User.updateOne(
      { _id: user._id, status: 'ACTIVE', tokenVersion: req.user!.tokenVersion },
      { $inc: { tokenVersion: 1 }, $set: { passwordHash: user.passwordHash, mustChangePassword: false,
        passwordChangedAt: user.passwordChangedAt, refreshTokens: user.refreshTokens } });
    if (!changed.matchedCount) throw new AppError(401, 'Sign in again', 'SESSION_REVOKED');
    disconnectUser(req.user!.id);
    await DeviceToken.updateMany({ userId: user._id }, { $set: { active: false } });

    const accessToken = signAccessToken({
      sid: nextRefresh.jti,
      id: String(user._id),
      empId: user.empId,
      role: user.role as Role,
      tokenVersion: user.tokenVersion,
    });

    await logAudit({
      req,
      action: 'AUTH_PASSWORD_CHANGED',
      entityType: 'User',
      entityId: String(user._id),
      summary: `${user.empId} updated their password`,
    });

    const profile = await sanitizeUserResponse(String(user._id));
    res.json({
      success: true,
      data: {
        accessToken,
        refreshToken: nextRefresh.token,
        user: profile,
      },
    });
  })
);

export const authRouter = router;
