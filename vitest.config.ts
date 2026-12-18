import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    include: ['tests/unit/**/*.test.ts'],
    environment: 'node',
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
