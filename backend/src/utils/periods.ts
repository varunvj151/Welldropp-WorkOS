export type LeaderboardPeriod = 'DAILY' | 'WEEKLY' | 'MONTHLY' | 'QUARTERLY' | 'YEARLY' | 'ALL_TIME';

export function getPeriodBounds(period: LeaderboardPeriod, referenceDate: Date = new Date()): {
  start: Date | null;
  end: Date;
  label: string;
} {
  const now = new Date(referenceDate);
  const end = new Date(now);
  end.setUTCHours(23, 59, 59, 999);

  if (period === 'ALL_TIME') {
    return { start: null, end, label: 'All Time' };
  }

  const start = new Date(now);
  if (period === 'DAILY') {
    start.setUTCHours(0, 0, 0, 0);
    return { start, end, label: start.toISOString().slice(0, 10) };
  }

  if (period === 'WEEKLY') {
    // ISO week starting Monday (UTC)
    const day = start.getUTCDay();
    const diff = day === 0 ? 6 : day - 1;
    start.setUTCDate(start.getUTCDate() - diff);
    start.setUTCHours(0, 0, 0, 0);
    return { start, end, label: `Week of ${start.toISOString().slice(0, 10)}` };
  }

  if (period === 'MONTHLY') {
    start.setUTCDate(1);
    start.setUTCHours(0, 0, 0, 0);
    return { start, end, label: start.toISOString().slice(0, 7) };
  }

  if (period === 'QUARTERLY') {
    const quarter = Math.floor(start.getUTCMonth() / 3);
    start.setUTCMonth(quarter * 3, 1);
    start.setUTCHours(0, 0, 0, 0);
    return { start, end, label: `Q${quarter + 1} ${start.getUTCFullYear()}` };
  }

  // YEARLY
  start.setUTCMonth(0, 1);
  start.setUTCHours(0, 0, 0, 0);
  return { start, end, label: String(start.getUTCFullYear()) };
}
