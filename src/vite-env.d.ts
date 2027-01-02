/// <reference types="vite/client" />

// Injected at build time by vite.config.ts (single source of truth: package.json "version")
declare const __APP_VERSION__: string;
declare const __BUILD_DATE__: string;
/** True only in the Android and iPhone/iPad apps (vite.mobile.config.ts). Code behind it is left out of the other build. */
declare const __MOBILE__: boolean;
/** Only in the phone apps' build: their publisher and the address to write to, '' where the build was given none. */
declare const __APP_PUBLISHER__: string;
declare const __APP_SUPPORT_EMAIL__: string;
declare const __APP_YEAR__: number;
