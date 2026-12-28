import { Server as HttpServer } from 'http';
import { Server, Socket } from 'socket.io';
import { corsOrigins } from '../config/env';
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
    cors: {
      origin: corsOrigins.length ? corsOrigins : '*',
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
      const user = await User.findById(payload.sub)
        .select('_id empId role fullName status tokenVersion mustChangePassword')
        .lean();

      if (!user || user.status !== 'ACTIVE' || user.tokenVersion !== payload.tokenVersion) {
        return next(new Error('SESSION_INVALID'));
      }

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

    logger.debug('Socket connected', { userId: user.id, role: user.role, socketId: socket.id });
  });

  ioInstance = io;
  return io;
}

export function getIO(): Server | null {
  return ioInstance;
}

export function emitToUser(userId: string, event: string, payload: unknown): void {
  ioInstance?.to(`user:${userId}`).emit(event, payload);
}

export function emitToAdmins(event: string, payload: unknown): void {
  ioInstance?.to('role:admin').emit(event, payload);
}

export function emitToProject(projectId: string, event: string, payload: unknown): void {
  ioInstance?.to(`project:${projectId}`).to('role:admin').emit(event, payload);
}

export function emitToTeam(teamId: string, event: string, payload: unknown): void {
  ioInstance?.to(`team:${teamId}`).to('role:admin').emit(event, payload);
}

export function emitCompanyEvent(event: string, payload: unknown): void {
  ioInstance?.to('company:announcements').emit(event, payload);
}
