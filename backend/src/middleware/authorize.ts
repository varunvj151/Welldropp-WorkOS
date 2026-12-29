import { User } from '../models/User';
import { NextFunction, Request, Response } from 'express';
import { Project } from '../models/Project';
import { ProjectMembership } from '../models/ProjectMembership';
import { Task } from '../models/Task';
import { Team } from '../models/Team';
import { TeamMembership } from '../models/TeamMembership';
import { Role } from '../utils/crypto';
import { isValidObjectId } from '../utils/pagination';
import { AppError } from './errorHandler';

export function requireRole(...roles: Role[]) {
  return (req: Request, _res: Response, next: NextFunction): void => {
    if (!req.user) {
      return next(new AppError(401, 'Authentication required', 'UNAUTHENTICATED'));
    }
    if (!roles.includes(req.user.role)) {
      return next(new AppError(403, 'Insufficient permissions for this operation', 'FORBIDDEN'));
    }
    next();
  };
}

export const requireAdmin = requireRole('ADMIN');

export async function getUserTeamIds(userId: string): Promise<string[]> {
  const memberships = await TeamMembership.find({ userId, active: true })
    .select('teamId')
    .lean();
  if (!memberships.length) return [];
  // A disabled team may retain memberships for later reactivation.
  const teams = await Team.find({ active: true, _id: { $in: memberships.map(m => m.teamId) } }).select('_id').lean();
  return teams.map(team => String(team._id));
}

export async function getUserProjectIds(userId: string): Promise<string[]> {
  const teamIds = await getUserTeamIds(userId);
  const [directMemberships, ownedOrContributorProjects, teamProjects] = await Promise.all([
    ProjectMembership.find({ userId, active: true }).select('projectId').lean(),
    Project.find({
      $or: [{ ownerId: userId }, { contributorIds: userId }],
    })
      .select('_id')
      .lean(),
    teamIds.length
      ? Project.find({ assignedTeamIds: { $in: teamIds } }).select('_id').lean()
      : Promise.resolve([]),
  ]);

  const set = new Set<string>();
  for (const m of directMemberships) set.add(String(m.projectId));
  for (const p of ownedOrContributorProjects) set.add(String(p._id));
  for (const p of teamProjects) set.add(String(p._id));
  return Array.from(set);
}

export async function canUserAccessProject(
  userId: string,
  role: Role,
  projectId: string
): Promise<boolean> {
  if (role === 'ADMIN') return true;
  if (!isValidObjectId(projectId)) return false;
  const projectIds = await getUserProjectIds(userId);
  return projectIds.includes(String(projectId));
}

export async function canUserAccessTask(
  userId: string,
  role: Role,
  taskId: string
): Promise<{ allowed: boolean; task: Record<string, unknown> | null }> {
  if (!isValidObjectId(taskId)) return { allowed: false, task: null };
  const task = await Task.findById(taskId).lean();
  if (!task) return { allowed: false, task: null };
  if (role === 'ADMIN') return { allowed: true, task: task as unknown as Record<string, unknown> };

  const uid = String(userId);
  const isAssignee = (task.assigneeIds || []).some((id: unknown) => String(id) === uid);
  const isPrimary = task.primaryAssigneeId ? String(task.primaryAssigneeId) === uid : false;
  const isReviewer = task.reviewerId ? String(task.reviewerId) === uid : false;
  if (isAssignee || isPrimary || isReviewer) {
    return { allowed: true, task: task as unknown as Record<string, unknown> };
  }

  return { allowed: false, task: task as unknown as Record<string, unknown> };
}

export async function projectScope(userId: string, role: string, projectId?: string): Promise<Record<string, unknown>> {
  if (projectId !== undefined && !isValidObjectId(projectId))
    throw new AppError(400, 'Invalid project', 'INVALID_ID');
  if (role === 'ADMIN') {
    if (projectId && !await Project.exists({ _id: projectId })) throw new AppError(404, 'Project not found', 'NOT_FOUND');
    return projectId ? { projectId } : {};
  }
  const allowed = await getUserProjectIds(userId);
  if (projectId && !allowed.includes(projectId)) throw new AppError(403, 'Project access denied', 'FORBIDDEN');
  return { projectId: projectId || { $in: allowed } };
}

export async function requireProjectParticipants(projectId: string, ids: string[]) {
  for (const id of new Set(ids)) {
    const user = isValidObjectId(id) && await User.findOne({ _id: id, status: 'ACTIVE' }).select('role').lean();
    if (!user || !await canUserAccessProject(id, user.role, projectId))
      throw new AppError(403, 'Invalid project participant', 'FORBIDDEN');
  }
}
