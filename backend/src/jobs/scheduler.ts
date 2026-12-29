import mongoose from 'mongoose';
import { randomUUID } from 'crypto';
import { withTransaction } from '../config/database';
import { StoredObject } from '../models/StoredObject';
import { retryCleanup } from '../modules/files/files.routes';
import cron, { ScheduledTask } from 'node-cron';
import { env } from '../config/env';
import { logger } from '../config/logger';
import { Milestone } from '../models/Milestone';
import { Task } from '../models/Task';
import { dispatchToAdmins, dispatchToUsers } from '../modules/notifications/notifications.service';
import { generateSequenceId } from '../utils/idGenerator';

let scheduledJobs: ScheduledTask[] = [];

async function sweep(): Promise<{
  remindersSent: number;
  overdueAlertsSent: number;
  milestoneAlertsSent: number;
}> {
  const now = new Date();
  const reminderCutoff = new Date(now.getTime() + env.DEADLINE_REMINDER_HOURS * 60 * 60 * 1000);
  let remindersSent = 0;
  let overdueAlertsSent = 0;
  let milestoneAlertsSent = 0;

  // 1. Approaching deadlines (excluding completed, cancelled, blocked, on hold, leave-protected)
  const approachingTasks = await Task.find({
    deadline: { $gt: now, $lte: reminderCutoff },
    deadlineReminderSent: { $ne: true },
    status: { $nin: ['COMPLETED', 'CANCELLED', 'BLOCKED', 'ON_HOLD', 'SUBMITTED_FOR_REVIEW'] },
    isApprovedLeaveProtected: { $ne: true },
  })
    .select('_id taskId title deadline assigneeIds')
    .limit(100);

  for (const t of approachingTasks) {
    const ids = (t.assigneeIds || []).map(String);
    if (ids.length) {
      await dispatchToUsers(ids, {
        type: 'DEADLINE_APPROACHING',
        title: `Due Soon: ${t.taskId}`,
        body: `"${t.title}" is due on ${t.deadline?.toISOString().slice(0, 10)}.`,
        priority: 'DEFAULT',
        data: { screen: 'task', taskId: String(t._id) },
        dedupeKey: `deadline_soon:${String(t._id)}:${t.deadline?.toISOString()}`,
      });
      remindersSent += 1;
    }
    t.deadlineReminderSent = true;
    await t.save();
  }

  // 2. Overdue tasks
  const overdueTasks = await Task.find({
    deadline: { $lt: now },
    overdueAlertSent: { $ne: true },
    status: { $nin: ['COMPLETED', 'CANCELLED', 'BLOCKED', 'ON_HOLD', 'SUBMITTED_FOR_REVIEW'] },
    isApprovedLeaveProtected: { $ne: true },
  })
    .select('_id taskId title deadline assigneeIds')
    .limit(100);

  for (const t of overdueTasks) {
    const ids = (t.assigneeIds || []).map(String);
    if (ids.length) {
      await dispatchToUsers(ids, {
        type: 'TASK_OVERDUE',
        title: `Overdue: ${t.taskId}`,
        body: `"${t.title}" passed its deadline. Update status or request an extension.`,
        priority: 'HIGH',
        data: { screen: 'task', taskId: String(t._id) },
        dedupeKey: `overdue:${String(t._id)}:${t.deadline?.toISOString()}`,
      });
    }
    await dispatchToAdmins({
      type: 'TASK_OVERDUE',
      title: `Task Overdue: ${t.taskId}`,
      body: `"${t.title}" has passed its scheduled deadline.`,
      priority: 'HIGH',
      data: { screen: 'task', taskId: String(t._id) },
      dedupeKey: `overdue_admin:${String(t._id)}:${t.deadline?.toISOString()}`,
    });
    t.overdueAlertSent = true;
    await t.save();
    overdueAlertsSent += 1;
  }

  // 3. Project milestones due within 48h
  const milestoneCutoff = new Date(now.getTime() + 48 * 60 * 60 * 1000);
  const dueMilestones = await Milestone.find({
    dueDate: { $lte: milestoneCutoff },
    status: { $nin: ['COMPLETED'] },
    alertSent: { $ne: true },
  })
    .populate('projectId', 'projectId name')
    .limit(50);

  for (const m of dueMilestones) {
    const proj = m.projectId as unknown as { _id: unknown; projectId?: string; name?: string } | null;
    await dispatchToAdmins({
      type: 'MILESTONE_ALERT',
      title: `Milestone Alert: ${m.title}`,
      body: `Project ${proj?.name || ''} milestone is due soon or overdue.`,
      priority: 'HIGH',
      data: { screen: 'project', projectId: proj ? String(proj._id) : '' },
      dedupeKey: `milestone:${String(m._id)}`,
    });
    m.alertSent = true;
    await m.save();
    milestoneAlertsSent += 1;
  }

  return { remindersSent, overdueAlertsSent, milestoneAlertsSent };
}

async function generate(): Promise<number> {
  const now = new Date();
  const templates = await Task.find({
    'recurrence.enabled': true,
    'recurrence.nextRunAt': { $lte: now },
  }).limit(50);

  let createdCount = 0;
  for (const template of templates) {
    const created = await withTransaction(async session => {
      if (!session) throw new Error('Recurring tasks require transactions');
      const tpl = await Task.findOne({ _id: template._id, 'recurrence.enabled': true,
        'recurrence.nextRunAt': template.recurrence!.nextRunAt }).session(session);
      if (!tpl) return false;
      const rec = tpl.recurrence!;
      if (rec.endDate && rec.endDate < rec.nextRunAt!) {
        rec.enabled = false;
        await tpl.save({ session });
        return false;
      }

      const newTaskId = await generateSequenceId('task', 'WD-TSK', 4, session);
      const nextRun = new Date(rec.nextRunAt || now);
      if (rec.frequency === 'DAILY') nextRun.setDate(nextRun.getDate() + (rec.interval || 1));
      else if (rec.frequency === 'WEEKLY') nextRun.setDate(nextRun.getDate() + 7 * (rec.interval || 1));
      else nextRun.setMonth(nextRun.getMonth() + (rec.interval || 1));

      await Task.create([{
        taskId: newTaskId,
        title: tpl.title,
        description: tpl.description,
        projectId: tpl.projectId,
        sprintId: tpl.sprintId,
        category: tpl.category,
        priority: tpl.priority,
        status: tpl.assigneeIds.length ? 'ASSIGNED' : 'BACKLOG',
        assigneeIds: tpl.assigneeIds,
        primaryAssigneeId: tpl.primaryAssigneeId,
        reviewerId: tpl.reviewerId,
        deadline: nextRun,
        complexity: tpl.complexity,
        estimatedHours: tpl.estimatedHours,
        basePoints: tpl.basePoints,
        checklist: (tpl.checklist || []).map((c: { text: string }) => ({ text: c.text, completed: false })),
        parentTemplateTaskId: tpl._id,
        createdBy: tpl.createdBy,
      }], { session });

      rec.nextRunAt = nextRun;
      await tpl.save({ session });
      return true;
    });
    if (created) createdCount += 1;
  }

  return createdCount;
}

// _id is the lock. A crash releases ownership at expiry. A late owner cannot release its successor.
export const JobLease = mongoose.model('JobLease', new mongoose.Schema({
  _id: String, owner: String, until: Date, lastSuccess: Date, lastFailure: Date, failures: Number,
}, { collection: 'job_leases' }));

export async function runClaimed<T>(name: string, work: () => Promise<T>): Promise<T | undefined> {
  if (mongoose.connection.readyState !== 1) throw new Error('Database unavailable');
  const owner = randomUUID();
  const now = new Date();
  try {
    await JobLease.findOneAndUpdate({ _id: name, until: { $lte: now } }, {
      $set: { owner, until: new Date(now.getTime() + 300000) },
    }, { upsert: true });
  } catch (err) {
    if ((err as { code?: number }).code === 11000) return;
    throw err;
  }
  const filter = { _id: name, owner };
  try {
    const result = await work();
    await JobLease.updateOne(filter, { $set: { lastSuccess: new Date(), until: new Date(0), failures: 0 } });
    return result;
  } catch (error) {
    await JobLease.updateOne(filter, {
      $inc: { failures: 1 }, $set: { lastFailure: new Date(), until: new Date(0) },
    });
    throw error;
  }
}

export const runDeadlineAndOverdueSweep = () => runClaimed('deadlines', sweep);
export const runRecurringTaskGenerator = () => runClaimed('recurrence', generate);
export const runCleanup = () => runClaimed('upload-cleanup', async () => {
  const rows = await StoredObject.find({ status: 'cleanup', taskId: null }).limit(25);
  for (const row of rows) await retryCleanup(String(row._id));
});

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
