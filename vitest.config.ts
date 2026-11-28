import { defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';

// Files named *.slow.test.ts(x) only run in `--mode full`.

export default defineConfig(({ mode }) => ({
  plugins: [react()],
  test: {
    environment: 'jsdom',
    globals: true,
    setupFiles: ['./src/test/setup.ts'],
    include: ['src/**/*.test.{ts,tsx}'],
    exclude: mode === 'full' ? [] : ['src/**/*.slow.test.{ts,tsx}'],
  },
}));
