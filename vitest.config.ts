import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    environment: 'node',
    include: ['src/**/*.test.ts', 'src/**/*.test.tsx', 'scripts/backtest/**/*.test.ts'],
    exclude: ['node_modules', 'dist'],
    maxWorkers: 1,
    maxConcurrency: 1,
  },
});


