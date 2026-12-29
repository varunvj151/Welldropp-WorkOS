import { describe, expect, it } from 'vitest';
import {
  generateTemporaryPassword,
  hashPassword,
  sha256Hex,
  signAccessToken,
  signRefreshToken,
  verifyAccessToken,
  verifyPassword,
  verifyRefreshToken,
} from '../src/utils/crypto';
import { buildCsv, escapeCsvCell } from '../src/utils/csv';
import { getPeriodBounds } from '../src/utils/periods';
import { calculateEarnedPoints, DEFAULT_BASE_POINTS, getBasePointsForComplexity } from '../src/utils/scoring';

describe('WellDropp WorkOS Core Unit Tests', () => {
  it('calculates earned points accurately across all quality factors', () => {
    expect(DEFAULT_BASE_POINTS).toEqual({
      VERY_LOW: 5,
      LOW: 10,
      MEDIUM: 25,
      HIGH: 50,
      VERY_HIGH: 100,
    });
    expect(calculateEarnedPoints(50, 'EXCELLENT')).toEqual({ qualityFactor: 1.1, earnedPoints: 55 });
    expect(calculateEarnedPoints(50, 'MEETS_EXPECTATIONS')).toEqual({ qualityFactor: 1.0, earnedPoints: 50 });
    expect(calculateEarnedPoints(100, 'MINOR_CORRECTIONS')).toEqual({ qualityFactor: 0.8, earnedPoints: 80 });
    expect(calculateEarnedPoints(100, 'NOT_ACCEPTED')).toEqual({ qualityFactor: 0.0, earnedPoints: 0 });
    expect(getBasePointsForComplexity('HIGH', 75)).toBe(75);
    expect(getBasePointsForComplexity('VERY_HIGH')).toBe(100);
  });

  it('computes period bounds cleanly for all 6 leaderboard windows', () => {
    const ref = new Date('2026-12-27T12:00:00Z');
    expect(getPeriodBounds('DAILY', ref).start?.toISOString().slice(0, 10)).toBe('2026-12-27');
    expect(getPeriodBounds('WEEKLY', ref).start?.toISOString().slice(0, 10)).toBe('2026-12-21'); // Monday
    expect(getPeriodBounds('MONTHLY', ref).start?.toISOString().slice(0, 10)).toBe('2026-12-01');
    expect(getPeriodBounds('QUARTERLY', ref).label).toBe('Q4 2026');
    expect(getPeriodBounds('YEARLY', ref).start?.toISOString().slice(0, 10)).toBe('2026-01-01');
    expect(getPeriodBounds('ALL_TIME', ref).start).toBeNull();
  });

  it('prevents CSV formula injection and escapes commas/quotes', () => {
    expect(escapeCsvCell('=CMD|calc')).toBe("'=CMD|calc");
    expect(escapeCsvCell('+1+1')).toBe("'+1+1");
    expect(escapeCsvCell('hello, "world"')).toBe('"hello, ""world"""');
    const csv = buildCsv(['Name', 'Note'], [['Alice', 'OK']]);
    expect(csv).toBe('Name,Note\r\nAlice,OK');
  });

  it('hashes/verifies bcrypt passwords and isolates JWT access vs refresh tokens', async () => {
    const temp = generateTemporaryPassword();
    expect(temp.length).toBeGreaterThanOrEqual(14);
    expect(/[A-Z]/.test(temp) && /[a-z]/.test(temp) && /[0-9]/.test(temp)).toBe(true);

    const hash = await hashPassword(temp);
    expect(await verifyPassword(temp, hash)).toBe(true);
    expect(await verifyPassword('WrongPass!', hash)).toBe(false);
    expect(sha256Hex('token')).toHaveLength(64);

    const access = signAccessToken({ sid: crypto.randomUUID(), id: '012345678901234567890abc', empId: 'WD-EMP-0001', role: 'WORKER', tokenVersion: 0 });
    const refresh = signRefreshToken({ id: '012345678901234567890abc', tokenVersion: 0 });

    expect(verifyAccessToken(access).sub).toBe('012345678901234567890abc');
    expect(verifyRefreshToken(refresh.token).sub).toBe('012345678901234567890abc');
    expect(() => verifyRefreshToken(access)).toThrow();
    expect(() => verifyAccessToken(refresh.token)).toThrow();
  });
});
