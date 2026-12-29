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


  const app = createApp();
  const server = http.createServer(app);
  const io = initSocketServer(server);
  let stopping = false;

  server.listen(env.PORT, '0.0.0.0', () => {
    logger.info(`WellDropp WorkOS API listening on port ${env.PORT}`, {
      env: env.NODE_ENV,
      prefix: env.API_PREFIX,
    });
  });

  const shutdown = async (signal: string) => {
    if (stopping) return;
    stopping = true;
    logger.info(`Received ${signal}, shutting down gracefully...`);
    setTimeout(() => process.exit(1), 10000).unref();
    await Promise.all([stopScheduler(), io.close()]);
    await disconnectDatabase();
    process.exit(0);
  };

  process.on('SIGINT', () => void shutdown('SIGINT'));
  process.on('SIGTERM', () => void shutdown('SIGTERM'));
  for (let attempt = 1; !stopping; attempt++) {
    try {
      await connectDatabase();
      if (!stopping) startScheduler();
      break;
    } catch {
      logger.warn('Retrying database connection', { attempt });
      await new Promise(resolve => setTimeout(resolve, Math.min(30000, 1000 * 2 ** attempt)));
    }
  }
}

bootstrap().catch((err) => {
  logger.error('Fatal startup error', { error: err instanceof Error ? err.message : String(err) });
  process.exit(1);
});
