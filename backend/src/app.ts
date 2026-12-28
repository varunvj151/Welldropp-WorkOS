import cors from 'cors';
import express from 'express';
import helmet from 'helmet';
import mongoose from 'mongoose';
import { corsOrigins, env } from './config/env';
import { isFirebaseReady } from './config/firebase';
import { getStorageStatus } from './config/storage';
import { errorHandler, notFoundHandler } from './middleware/errorHandler';
import { apiRateLimiter } from './middleware/rateLimit';
import { announcementsRouter } from './modules/announcements/announcements.routes';
import { authRouter } from './modules/auth/auth.routes';
import { departmentsRouter } from './modules/departments/departments.routes';
import { filesRouter } from './modules/files/files.routes';
import { leaderboardRouter } from './modules/leaderboard/leaderboard.routes';
import { notificationsRouter } from './modules/notifications/notifications.routes';
import { performanceRouter } from './modules/performance/performance.routes';
import { projectsRouter } from './modules/projects/projects.routes';
import { reportsRouter } from './modules/reports/reports.routes';
import { researchRouter } from './modules/research/research.routes';
import { sprintsRouter } from './modules/sprints/sprints.routes';
import { tasksRouter } from './modules/tasks/tasks.routes';
import { teamsRouter } from './modules/teams/teams.routes';
import { visionLabRouter } from './modules/visionlab/visionlab.routes';
import { workforceRouter } from './modules/workforce/workforce.routes';

export function createApp() {
  const app = express();

  app.set('trust proxy', 1);
  app.use(
    helmet({
      crossOriginResourcePolicy: { policy: 'cross-origin' },
    })
  );
  app.use(
    cors({
      origin: (origin, callback) => {
        // Native mobile apps send no Origin header
        if (!origin) return callback(null, true);
        if (corsOrigins.includes('*') || corsOrigins.includes(origin) || env.NODE_ENV !== 'production') {
          return callback(null, true);
        }
        return callback(new Error('CORS policy blocked origin'));
      },
      credentials: true,
    })
  );
  app.use(express.json({ limit: '5mb' }));
  app.use(express.urlencoded({ extended: true, limit: '5mb' }));

  app.get('/health', (_req, res) => {
    const dbReady = mongoose.connection.readyState === 1;
    res.status(dbReady ? 200 : 503).json({
      success: dbReady,
      service: 'WellDropp WorkOS API',
      version: '1.0.0',
      database: dbReady ? 'connected' : 'disconnected',
      fcmConfigured: isFirebaseReady(),
      storage: getStorageStatus(),
      timestamp: new Date().toISOString(),
    });
  });

  const api = express.Router();
  api.use(apiRateLimiter);
  api.use('/auth', authRouter);
  api.use('/workforce', workforceRouter);
  api.use('/departments', departmentsRouter);
  api.use('/teams', teamsRouter);
  api.use('/projects', projectsRouter);
  api.use('/sprints', sprintsRouter);
  api.use('/tasks', tasksRouter);
  api.use('/performance', performanceRouter);
  api.use('/leaderboard', leaderboardRouter);
  api.use('/notifications', notificationsRouter);
  api.use('/announcements', announcementsRouter);
  api.use('/research', researchRouter);
  api.use('/visionlab', visionLabRouter);
  api.use('/reports', reportsRouter);
  api.use('/files', filesRouter);

  app.use(env.API_PREFIX, api);
  app.use(notFoundHandler);
  app.use(errorHandler);

  return app;
}
