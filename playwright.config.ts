import { defineConfig } from '@playwright/test';

/**
 * Playwright configuration for the end-to-end suite.
 *
 * The dev server is started by the workflow (or manually) before the tests run; these specs assume
 * it is already listening. `webServer` below starts it automatically when running locally so
 * `pnpm run test:e2e` works without a separate step.
 */
export default defineConfig({
  testDir: './test/e2e',
  timeout: 120_000,
  expect: { timeout: 15_000 },
  fullyParallel: false,
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? [['list'], ['html', { open: 'never' }]] : [['list']],
  use: {
    baseURL: 'http://127.0.0.1:5173/atc-game-v3/',
    viewport: { width: 1440, height: 900 },
    trace: 'retain-on-failure',
    launchOptions: {
      args: ['--mute-audio'],
    },
  },
  webServer: {
    command: 'pnpm run dev --port 5173 --strictPort --host 127.0.0.1',
    url: 'http://127.0.0.1:5173/atc-game-v3/',
    reuseExistingServer: true,
    // Vite can take a while to cold-start on a CI runner; 60 s was not enough on the first run.
    timeout: 180_000,
  },
});
