import { defineConfig } from '@playwright/test';
import base from '../playwright.config';

// Failing tests of faults found by trying the phone app (docs/mobile/try.md). Not part of the normal run: a file moves
// out of this folder once its fault is mended. Needs `vite build --config vite.mobile.config.ts`, qpdf and poppler.
export default defineConfig({
  ...base,
  testDir: '.',
  testIgnore: [],
  outputDir: '../../../test-results/mobile-try',
  workers: 2,
  webServer: { ...(base.webServer as object), cwd: '../../..' } as never,
});
