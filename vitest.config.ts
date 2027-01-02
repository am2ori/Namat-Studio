import { defineConfig } from 'vitest/config';

export default defineConfig({
  define: { __MOBILE__: 'false' },
  test: {
    include: ['tests/unit/**/*.test.ts'],
    environment: 'node',
    // The default 5 s is too short where a test loads a large library (PDF encryption: 0.4 s alone, over 5 s while all
    // test files start at once on a busy computer).
    testTimeout: 20_000,
    coverage: {
      provider: 'v8',
      reporter: ['text', 'json-summary'],
      include: ['src/services/**/*.ts', 'src/state/**/*.ts'],
      exclude: ['**/*.d.ts'],
      thresholds: {
        // CI regression guardrails on core services and state (Phase 6.1).
        'src/services/**': {
          statements: 50,
          branches: 40,
          functions: 60,
          lines: 50,
        },
        'src/state/**': {
          statements: 45,
          branches: 70,
          functions: 40,
          lines: 45,
        },
        'src/state/history.ts': {
          statements: 95,
          branches: 90,
          functions: 95,
          lines: 95,
        },
      },
    },
  },
});
