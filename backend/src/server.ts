import http from 'http';
import { createApp } from './app';
import { connectDatabase, disconnectDatabase } from './config/database';
import { env } from './config/env';
import { initFirebaseAdmin } from './config/firebase';
import { logger } from './config/logger';
import { startScheduler, stopScheduler } from './jobs/scheduler';
import './models';
import { initSocketServer } from './realtime/socket';

async function bootstrap() {
  initFirebaseAdmin();
  await connectDatabase();

  const app = createApp();
  const server = http.createServer(app);
  initSocketServer(server);
  startScheduler();

  server.listen(env.PORT, '0.0.0.0', () => {
    logger.info(`WellDropp WorkOS API listening on port ${env.PORT}`, {
      env: env.NODE_ENV,
      prefix: env.API_PREFIX,
    });
  });

  const shutdown = async (signal: string) => {
    logger.info(`Received ${signal}, shutting down gracefully...`);
    stopScheduler();
    server.close(async () => {
      await disconnectDatabase();
      process.exit(0);
    });
    setTimeout(() => process.exit(1), 10000);
  };

  process.on('SIGINT', () => void shutdown('SIGINT'));
  process.on('SIGTERM', () => void shutdown('SIGTERM'));
}

bootstrap().catch((err) => {
  logger.error('Fatal startup error', { error: err instanceof Error ? err.message : String(err) });
  process.exit(1);
});
