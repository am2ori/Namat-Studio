/// <reference types="vite/client" />

// Injected at build time by vite.config.ts (single source of truth: package.json "version")
declare const __APP_VERSION__: string;
declare const __BUILD_DATE__: string;
/** True only in the Android and iPhone/iPad apps (vite.mobile.config.ts). Code behind it is left out of the other build. */
declare const __MOBILE__: boolean;
