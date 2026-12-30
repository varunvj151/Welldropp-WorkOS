import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    environment: 'node',
    env: { NODE_ENV: 'test', BCRYPT_ROUNDS: '4', ENABLE_SCHEDULER: 'false', STORAGE_PROVIDER: 'local' },
    globals: true,
    testTimeout: 30000,
    hookTimeout: 60000,
    include: ['tests/**/*.test.ts'],
    fileParallelism: false,
  },
});
