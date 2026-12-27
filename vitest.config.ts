import path from 'node:path';
import { defineConfig } from 'vitest/config';

export default defineConfig({
  resolve: {
    alias: {
      '@lunaria/db': path.resolve(__dirname, './packages/db/src/index.ts'),
      '@lunaria/types': path.resolve(__dirname, './packages/types/src/index.ts'),
    },
  },
  test: {
    include: ['tests/**/*.test.ts'],
  },
});
