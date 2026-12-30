import { current } from './database';
import { User } from '../src/models/User';
import { canUserAccessProject, canUserAccessTask, getUserTeamIds } from '../src/middleware/authorize';
import { verifyAccessToken, type Role } from '../src/utils/crypto';

export interface Session { id: string; role: Role; sid: string; version: number; expiry: number }
export type Event = { kind: 'user'|'admins'|'project'|'team'|'task'|'revoke';
  ids: string[]; event: string; payload?: unknown; sid?: string };
export function session(token: string): Session {
  const c = verifyAccessToken(token);
  return { id: c.sub, role: c.role, sid: c.sid, version: c.tokenVersion, expiry: c.exp! * 1000 };
}
export async function active(s: Session) {
  return Date.now() < s.expiry && !!await User.exists({
    _id: s.id, tokenVersion: s.version, role: s.role, mustChangePassword: false, status: 'ACTIVE',
    refreshTokens: { $elemMatch: { sid: s.sid, expiresAt: { $gt: new Date() } } }
  });
}
export async function permitted(s: Session, e: Event) {
  if (e.kind === 'user') {
    if (!e.ids.includes(s.id)) return false;
    if (e.event !== 'task:assigned') return true;
    return (await canUserAccessTask(s.id, s.role, (e.payload as {taskId:string}).taskId)).allowed;
  }
  if (s.role === 'ADMIN') return true;
  switch (e.kind) {
    case 'project': return canUserAccessProject(s.id, s.role, e.ids[0]);
    case 'team': return (await getUserTeamIds(s.id)).includes(e.ids[0]);
    case 'task': return e.ids.includes(s.id) && (e.event === 'task:deleted' ||
      (await canUserAccessTask(s.id, s.role, (e.payload as { taskId: string }).taskId)).allowed);
    default: return false;
  }
}
type Task = { assigneeIds?: unknown[]; primaryAssigneeId?: unknown; reviewerId?: unknown };
export function taskAudience(task: Task) {
  return [...new Set([...(task.assigneeIds || []), task.primaryAssigneeId, task.reviewerId].filter(Boolean).map(String))];
}
export function disconnectUser(id: string, sid?: string) {
  current().publish({kind:'revoke', ids:[id], sid, event:'disconnect'});
}
export function emitTask(task: Task, event: string, payload: unknown) {
  current().publish({kind:'task', ids:taskAudience(task), event, payload});
}
export function emitToAdmins(event: string, payload: unknown) {
  current().publish({kind:'admins', ids:[], event, payload});
}
function target(kind: 'user'|'project'|'team') {
  return (id: string, event: string, payload: unknown) =>
    current().publish({kind, ids:[id], event, payload});
}
export const emitToProject = target('project');
export const emitToTeam = target('team');
export const emitToUser = target('user');
