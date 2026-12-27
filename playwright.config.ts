import { defineConfig } from '@playwright/test';

// End-to-end tests run against the production build served by `vite preview`.
// Build first: `npm run build && npm run test:e2e`
export default defineConfig({
  testDir: 'tests/e2e',
  timeout: 60_000,
  // How long a check may wait for its condition. Playwright's 5 s is too short for saving a PDF or caching a whole build
  // while other tests keep the computer busy; a condition that never comes true still fails.
  expect: { timeout: 15_000 },
  fullyParallel: true,
  // One retry on CI: a timing hiccup on a shared runner is reported as "flaky" instead of failing the release.
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? [['github'], ['list']] : 'list',
  use: {
    baseURL: 'http://127.0.0.1:4173',
    viewport: { width: 1400, height: 900 },
    launchOptions: process.env.PW_CHROMIUM_PATH ? { executablePath: process.env.PW_CHROMIUM_PATH } : {},
  },
  webServer: {
    command: 'npm run preview -- --host 127.0.0.1 --port 4173 --strictPort',
    url: 'http://127.0.0.1:4173',
    reuseExistingServer: !process.env.CI,
    timeout: 60_000,
  },
});
