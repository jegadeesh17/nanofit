import { defineConfig, devices } from '@playwright/test';

// End-to-end specs run against the fake build (`vite --mode fake`): scripted models, no Firebase, no credentials.
// Set E2E_PORT when 5174 is taken by another dev server.
const PORT = Number(process.env.E2E_PORT ?? 5174);
const BASE_URL = `http://localhost:${PORT}`;

export default defineConfig({
  testDir: 'e2e',
  outputDir: 'test-results',
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
  timeout: 60_000,
  expect: { timeout: 10_000 },
  reporter: [['list'], ['html', { outputFolder: 'playwright-report', open: 'never' }]],
  use: {
    baseURL: BASE_URL,
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
  },
  projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'] } }],
  webServer: {
    command: `npm run dev:fake -- --port ${PORT} --strictPort`,
    url: BASE_URL,
    // Never adopt a server already on this port: it may be a live-mode dev server that would call real models.
    reuseExistingServer: false,
    timeout: 120_000,
  },
});
