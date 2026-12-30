import { connectDatabase, disconnectDatabase } from '../config/database';
import { logger } from '../config/logger';
import '../models';
import mongoose from 'mongoose';

async function ensureAllIndexes() {
  await connectDatabase();
  const modelNames = mongoose.modelNames();
  for (const name of modelNames) {
    const model = mongoose.model(name);
    await model.createIndexes();
    logger.info(`Ensured declared indexes for ${model.collection.name}`);
  }
  await disconnectDatabase();
}

ensureAllIndexes().catch((err) => {
  logger.error('Index sync failed', { error: err instanceof Error ? err.message : String(err) });
  process.exit(1);
});
