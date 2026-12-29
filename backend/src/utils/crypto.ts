import bcrypt from 'bcryptjs';
import crypto from 'crypto';
import jwt, { SignOptions } from 'jsonwebtoken';
import { env } from '../config/env';

export type Role = 'ADMIN' | 'WORKER';

export interface AccessTokenPayload {
  sub: string;
  empId: string;
  role: Role;
  tokenVersion: number;
  sid: string;
  exp?: number;
  type: 'access';
}

export interface RefreshTokenPayload {
  sub: string;
  jti: string;
  tokenVersion: number;
  type: 'refresh';
}

export async function hashPassword(password: string): Promise<string> {
  return bcrypt.hash(password, env.BCRYPT_ROUNDS);
}

export async function verifyPassword(password: string, hash: string): Promise<boolean> {
  return bcrypt.compare(password, hash);
}

export function sha256Hex(value: string): string {
  return crypto.createHash('sha256').update(value).digest('hex');
}

export function generateTemporaryPassword(): string {
  // 14-char high-entropy temporary password with guaranteed character classes
  const upper = 'ABCDEFGHJKLMNPQRSTUVWXYZ';
  const lower = 'abcdefghijkmnpqrstuvwxyz';
  const digits = '23456789';
  const symbols = '!@#$%&*';
  const all = upper + lower + digits + symbols;
  const pick = (charset: string) => charset[crypto.randomInt(charset.length)];
  const chars = [pick(upper), pick(lower), pick(digits), pick(symbols)];
  for (let i = 4; i < 14; i++) {
    chars.push(pick(all));
  }
  for (let i = chars.length - 1; i > 0; i--) {
    const j = crypto.randomInt(i + 1);
    [chars[i], chars[j]] = [chars[j], chars[i]];
  }
  return chars.join('');
}

export function signAccessToken(user: {
  sid: string;
  id: string;
  empId: string;
  role: Role;
  tokenVersion: number;
}): string {
  const payload: AccessTokenPayload = {
    sub: user.id,
    sid: user.sid,
    empId: user.empId,
    role: user.role,
    tokenVersion: user.tokenVersion,
    type: 'access',
  };
  return jwt.sign(payload, env.JWT_ACCESS_SECRET, {
    expiresIn: env.JWT_ACCESS_EXPIRES_IN as SignOptions['expiresIn'],
    issuer: 'welldropp-workos',
    audience: 'welldropp-workos-mobile',
  });
}

export function signRefreshToken(user: {
  id: string;
  tokenVersion: number;
}): { token: string; jti: string; expiresAt: Date } {
  const jti = crypto.randomUUID();
  const payload: RefreshTokenPayload = {
    sub: user.id,
    jti,
    tokenVersion: user.tokenVersion,
    type: 'refresh',
  };
  const token = jwt.sign(payload, env.JWT_REFRESH_SECRET, {
    expiresIn: env.JWT_REFRESH_EXPIRES_IN as SignOptions['expiresIn'],
    issuer: 'welldropp-workos',
    audience: 'welldropp-workos-mobile',
  });
  const decoded = jwt.decode(token) as { exp?: number } | null;
  const expiresAt = decoded?.exp
    ? new Date(decoded.exp * 1000)
    : new Date(Date.now() + 30 * 24 * 60 * 60 * 1000);
  return { token, jti, expiresAt };
}

const uuid = /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/;
function validClaims(payload: AccessTokenPayload | RefreshTokenPayload) {
  return typeof payload.sub === 'string' && /^[a-f0-9]{24}$/.test(payload.sub) &&
    Number.isSafeInteger(payload.tokenVersion) && 'exp' in payload && Number.isSafeInteger(payload.exp);
}

export function verifyAccessToken(token: string): AccessTokenPayload {
  const decoded = jwt.verify(token, env.JWT_ACCESS_SECRET, {
    algorithms: ['HS256'],
    issuer: 'welldropp-workos',
    audience: 'welldropp-workos-mobile',
  }) as AccessTokenPayload;
  if (decoded.type !== 'access' || !validClaims(decoded) || !uuid.test(decoded.sid) || !['WORKER','ADMIN'].includes(decoded.role)) {
    throw new Error('Invalid token type');
  }
  return decoded;
}

export function verifyRefreshToken(token: string): RefreshTokenPayload {
  const decoded = jwt.verify(token, env.JWT_REFRESH_SECRET, {
    algorithms: ['HS256'],
    issuer: 'welldropp-workos',
    audience: 'welldropp-workos-mobile',
  }) as RefreshTokenPayload;
  if (decoded.type !== 'refresh' || !validClaims(decoded) || !uuid.test(decoded.jti)) {
    throw new Error('Invalid token type');
  }
  return decoded;
}
