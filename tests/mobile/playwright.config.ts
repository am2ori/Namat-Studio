import { defineConfig } from '@playwright/test';

// The phone and tablet interface, against its own build: `npm run test:mobile` builds and runs these.
export default defineConfig({
  testDir: '.',
  // Faults that are known and not mended yet: `npx playwright test -c tests/mobile/try/playwright.config.ts`.
  testIgnore: '**/try/**',
  outputDir: '../../test-results/mobile',
  timeout: 60_000,
  expect: { timeout: 10_000 },
  fullyParallel: true,
  workers: 4,
  retries: 0,
  reporter: 'line',
  use: {
    baseURL: 'http://127.0.0.1:4183',
    viewport: { width: 390, height: 844 },
    hasTouch: true,
    isMobile: true,
    launchOptions: process.env.PW_CHROMIUM_PATH ? { executablePath: process.env.PW_CHROMIUM_PATH } : {},
  },
  webServer: {
    command: 'npm run preview:mobile -- --port 4183 --strictPort',
    cwd: '../..',
    url: 'http://127.0.0.1:4183',
    reuseExistingServer: !process.env.CI,
    timeout: 60_000,
  },
});
