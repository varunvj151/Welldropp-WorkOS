import { Server as HttpServer } from 'http';
import { Server, Socket } from 'socket.io';
import { Task } from '../models/Task';
import { corsOrigins, env } from '../config/env';
import { logger } from '../config/logger';
import { getUserProjectIds, getUserTeamIds } from '../middleware/authorize';
import { User } from '../models/User';
import { Role, verifyAccessToken } from '../utils/crypto';

export interface SocketUser {
  id: string;
  empId: string;
  role: Role;
  fullName: string;
}

let ioInstance: Server | null = null;

export function initSocketServer(httpServer: HttpServer): Server {
  const io = new Server(httpServer, {
    allowRequest: (req, done) => done(null, env.NODE_ENV !== 'production' ||
      !req.headers.origin || corsOrigins.includes(req.headers.origin)),
    cors: {
      origin: corsOrigins,
      credentials: true,
    },
    transports: ['websocket', 'polling'],
  });

  // Strict JWT authentication handshake middleware
  io.use(async (socket: Socket, next) => {
    try {
      const rawToken =
        (socket.handshake.auth?.token as string | undefined) ||
        (socket.handshake.headers.authorization?.startsWith('Bearer ')
          ? socket.handshake.headers.authorization.slice(7)
          : undefined);

      if (!rawToken) {
        return next(new Error('UNAUTHENTICATED'));
      }

      const payload = verifyAccessToken(rawToken);
      const user = await User.findOne({
        _id: payload.sub, mustChangePassword: false,
        refreshTokens: { $elemMatch: { sid: payload.sid, expiresAt: { $gt: new Date() } } },
      })
        .select('_id empId role fullName status tokenVersion mustChangePassword')
        .lean();

      if (!user || user.status !== 'ACTIVE' || user.tokenVersion !== payload.tokenVersion) {
        return next(new Error('SESSION_INVALID'));
      }

      socket.data.session = payload;
      socket.data.user = {
        id: String(user._id),
        empId: user.empId,
        role: user.role as Role,
        fullName: user.fullName,
      } satisfies SocketUser;

      next();
    } catch {
      next(new Error('INVALID_TOKEN'));
    }
  });

  io.on('connection', async (socket: Socket) => {
    const user = socket.data.user as SocketUser;
    if (!user) {
      socket.disconnect(true);
      return;
    }

    const expiry = setTimeout(() => socket.disconnect(true),
      Math.max(0, socket.data.session.exp * 1000 - Date.now()));
    socket.once('disconnect', () => clearTimeout(expiry));
    socket.use(([event, , ack], next) => {
      if (!['subscribe:project','subscribe:team','subscribe:user'].includes(event) ||
          (ack !== undefined && typeof ack !== 'function')) {
        if (typeof ack === 'function') ack({ ok: false });
        return;
      }
      void active(socket).then(ok => { if (ok) next(); else socket.disconnect(true); })
        .catch(() => socket.disconnect(true));
    });

    // Install handlers synchronously. A client can subscribe as soon as it sees connect.
    // Authorized room join requests (never allow subscribing to another user's private room)
    socket.on('subscribe:project', async (projectId: string, ack?: (res: { ok: boolean }) => void) => {
      try {
        if (typeof projectId !== 'string' || !/^[0-9a-fA-F]{24}$/.test(projectId)) {
          ack?.({ ok: false });
          return;
        }
        if (user.role === 'ADMIN') {
          await socket.join(`project:${projectId}`);
          ack?.({ ok: true });
          return;
        }
        const allowed = await getUserProjectIds(user.id);
        if (allowed.includes(projectId)) {
          await socket.join(`project:${projectId}`);
          ack?.({ ok: true });
        } else {
          ack?.({ ok: false });
        }
      } catch {
        ack?.({ ok: false });
      }
    });

    socket.on('subscribe:team', async (teamId: string, ack?: (res: { ok: boolean }) => void) => {
      try {
        if (typeof teamId !== 'string' || !/^[0-9a-fA-F]{24}$/.test(teamId)) {
          ack?.({ ok: false });
          return;
        }
        if (user.role === 'ADMIN') {
          await socket.join(`team:${teamId}`);
          ack?.({ ok: true });
          return;
        }
        const allowed = await getUserTeamIds(user.id);
        if (allowed.includes(teamId)) {
          await socket.join(`team:${teamId}`);
          ack?.({ ok: true });
        } else {
          ack?.({ ok: false });
        }
      } catch {
        ack?.({ ok: false });
      }
    });

    // Explicitly block attempts to join arbitrary user rooms
    socket.on('subscribe:user', (_targetUserId: string, ack?: (res: { ok: boolean; error?: string }) => void) => {
      ack?.({ ok: false, error: 'FORBIDDEN' });
    });

    socket.on('disconnect', () => {
      logger.debug('Socket disconnected', { userId: user.id, socketId: socket.id });
    });

    // Automatically subscribe ONLY to authorized server-validated rooms
    await socket.join(`user:${user.id}`);
    await socket.join('company:announcements');
    if (user.role === 'ADMIN') {
      await socket.join('role:admin');
    }

    try {
      const [teamIds, projectIds] = await Promise.all([
        getUserTeamIds(user.id),
        getUserProjectIds(user.id),
      ]);
      for (const tid of teamIds) {
        await socket.join(`team:${tid}`);
      }
      for (const pid of projectIds) {
        await socket.join(`project:${pid}`);
      }
    } catch (err) {
      logger.warn('Failed to join dynamic socket rooms', {
        userId: user.id,
        error: err instanceof Error ? err.message : String(err),
      });
    }

    logger.debug('Socket connected', { userId: user.id, role: user.role, socketId: socket.id });
  });

  ioInstance = io;
  return io;
}

export function getIO(): Server | null {
  return ioInstance;
}

export function disconnectUser(userId: string, sid?: string) {
  for (const socket of ioInstance?.sockets.sockets.values() ?? []) {
    if (socket.data.user?.id === userId && (!sid || socket.data.session.sid === sid)) {
      socket.disconnect(true);
    }
  }
}

async function active(socket: Socket) {
  const { user, session } = socket.data;
  return session.exp * 1000 > Date.now() && Boolean(await User.exists({
    _id: user.id, role: user.role, status: 'ACTIVE', mustChangePassword: false,
    tokenVersion: session.tokenVersion,
    refreshTokens: { $elemMatch: { sid: session.sid, expiresAt: { $gt: new Date() } } },
  }));
}

// Rooms are routing hints. Check live permissions again before delivery.
function deliver(rooms: string[], event: string, payload: unknown,
  allowed?: (user: SocketUser) => Promise<boolean>) {
  const io = ioInstance;
  if (!io) return;
  const ids = new Set(rooms.flatMap(room => [...(io.sockets.adapter.rooms.get(room) ?? [])]));
  for (const id of ids) {
    const socket = io.sockets.sockets.get(id);
    if (!socket) continue;
    void (async () => {
      if (!await active(socket)) { socket.disconnect(true); return; }
      if (allowed && !await allowed(socket.data.user)) return;
      if (socket.connected) socket.emit(event, payload);
    })().catch(() => logger.warn('Realtime authorization unavailable'));
  }
}

export function emitToUser(userId: string, event: string, payload: unknown): void {
  deliver(['user:' + userId], event, payload);
}
export function emitToAdmins(event: string, payload: unknown): void {
  deliver(['role:admin'], event, payload);
}
export function emitToProject(projectId: string, event: string, payload: unknown): void {
  deliver(['project:' + projectId, 'role:admin'], event, payload, async user =>
    user.role === 'ADMIN' || (await getUserProjectIds(user.id)).includes(projectId));
}
export function emitToTeam(teamId: string, event: string, payload: unknown): void {
  deliver(['team:' + teamId, 'role:admin'], event, payload, async user =>
    user.role === 'ADMIN' || (await getUserTeamIds(user.id)).includes(teamId));
}

export function taskAudience(task: { assigneeIds?: unknown[]; primaryAssigneeId?: unknown; reviewerId?: unknown }) {
  return [...new Set([...(task.assigneeIds || []), task.primaryAssigneeId, task.reviewerId].filter(Boolean).map(String))];
}
export function emitTask(task: Parameters<typeof taskAudience>[0], event: string, payload: { taskId: string; [k: string]: unknown }) {
  deliver(['role:admin', ...taskAudience(task).map(id => 'user:' + id)], event, payload, async user =>
    user.role === 'ADMIN' || event === 'task:deleted' || Boolean(await Task.exists({
      _id: payload.taskId, $or: [{ assigneeIds: user.id }, { primaryAssigneeId: user.id }, { reviewerId: user.id }],
    })));
}
