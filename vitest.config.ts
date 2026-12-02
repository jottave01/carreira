import { defineConfig } from 'vitest/config';

export default defineConfig({
  resolve: {
    alias: {
      '@': import.meta.dirname,
    },
  },
  test: {
    include: ['src/**/*.vitest.ts', 'tests/**/*.test.ts'],
    environment: 'node',
  },
});
