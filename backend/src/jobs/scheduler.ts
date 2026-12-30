import mongoose from 'mongoose';
import cron, { ScheduledTask } from 'node-cron';
import { env } from '../config/env';
import { logger } from '../config/logger';
import { runCleanup, runDeadlineAndOverdueSweep, runRecurringTaskGenerator } from './work';
export * from './work';

let scheduledJobs: ScheduledTask[] = [];
const running = new Set<Promise<void>>();
function trigger(name: string, action: () => Promise<unknown>) {
  const job = action().then(() => {}).catch(() => logger.error('Scheduled job failed', { job: name }));
  running.add(job);
  void job.finally(() => running.delete(job));
}
function deadlines() {
  trigger('deadlines', runDeadlineAndOverdueSweep);
  trigger('upload-cleanup', runCleanup);
}
function recurrence() { trigger('recurrence', runRecurringTaskGenerator); }
export function recoverJobs() { deadlines(); recurrence(); }

export function startScheduler(): void {
  if (!env.ENABLE_SCHEDULER || scheduledJobs.length) return;
  scheduledJobs = [
    cron.schedule('*/15 * * * *', deadlines, { noOverlap: true }),
    cron.schedule('0 * * * *', recurrence, { noOverlap: true }),
  ];
  mongoose.connection.on('reconnected', recoverJobs);
  recoverJobs();
}

export async function stopScheduler() {
  mongoose.connection.off('reconnected', recoverJobs);
  for (const job of scheduledJobs) {
    job.stop();
  }
  scheduledJobs = [];
  await Promise.allSettled(running);
}
