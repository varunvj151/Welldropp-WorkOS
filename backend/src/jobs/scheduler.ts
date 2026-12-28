import cron, { ScheduledTask } from 'node-cron';
import { env } from '../config/env';
import { logger } from '../config/logger';
import { Milestone } from '../models/Milestone';
import { Task } from '../models/Task';
import { dispatchToAdmins, dispatchToUsers } from '../modules/notifications/notifications.service';
import { generateSequenceId } from '../utils/idGenerator';

let scheduledJobs: ScheduledTask[] = [];

export async function runDeadlineAndOverdueSweep(): Promise<{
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
        dedupeKey: `deadline_soon:${String(t._id)}:${t.deadline?.toISOString().slice(0, 10)}`,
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
        dedupeKey: `overdue:${String(t._id)}:${now.toISOString().slice(0, 10)}`,
      });
    }
    await dispatchToAdmins({
      type: 'TASK_OVERDUE',
      title: `Task Overdue: ${t.taskId}`,
      body: `"${t.title}" has passed its scheduled deadline.`,
      priority: 'HIGH',
      data: { screen: 'task', taskId: String(t._id) },
      dedupeKey: `overdue_admin:${String(t._id)}:${now.toISOString().slice(0, 10)}`,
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

export async function runRecurringTaskGenerator(): Promise<number> {
  const now = new Date();
  const templates = await Task.find({
    'recurrence.enabled': true,
    'recurrence.nextRunAt': { $lte: now },
  }).limit(50);

  let createdCount = 0;
  for (const tpl of templates) {
    const rec = tpl.recurrence!;
    if (rec.endDate && rec.endDate < now) {
      rec.enabled = false;
      await tpl.save();
      continue;
    }

    const newTaskId = await generateSequenceId('task', 'WD-TSK', 4);
    const nextRun = new Date(rec.nextRunAt || now);
    if (rec.frequency === 'DAILY') nextRun.setDate(nextRun.getDate() + (rec.interval || 1));
    else if (rec.frequency === 'WEEKLY') nextRun.setDate(nextRun.getDate() + 7 * (rec.interval || 1));
    else nextRun.setMonth(nextRun.getMonth() + (rec.interval || 1));

    await Task.create({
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
    });

    rec.nextRunAt = nextRun;
    await tpl.save();
    createdCount += 1;
  }

  return createdCount;
}

export function startScheduler(): void {
  if (!env.ENABLE_SCHEDULER) {
    logger.info('Background scheduler disabled via ENABLE_SCHEDULER=false');
    return;
  }

  const deadlineJob = cron.schedule('*/15 * * * *', async () => {
    try {
      const result = await runDeadlineAndOverdueSweep();
      if (result.remindersSent || result.overdueAlertsSent || result.milestoneAlertsSent) {
        logger.info('Deadline sweep completed', result);
      }
    } catch (err) {
      logger.error('Deadline sweep failed', {
        error: err instanceof Error ? err.message : String(err),
      });
    }
  });

  const recurringJob = cron.schedule('0 * * * *', async () => {
    try {
      const count = await runRecurringTaskGenerator();
      if (count > 0) logger.info('Recurring tasks generated', { count });
    } catch (err) {
      logger.error('Recurring task generator failed', {
        error: err instanceof Error ? err.message : String(err),
      });
    }
  });

  scheduledJobs = [deadlineJob, recurringJob];
  logger.info('Background scheduler started (deadline sweep every 15m, recurring tasks hourly)');
}

export function stopScheduler(): void {
  for (const job of scheduledJobs) {
    job.stop();
  }
  scheduledJobs = [];
}
