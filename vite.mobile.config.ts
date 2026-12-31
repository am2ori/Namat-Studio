import { readdirSync, rmSync } from 'node:fs';
import { resolve } from 'node:path';
import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import { APP_DEFINES, contentSecurityPolicyPlugin, manualChunks } from './vite.config';

/** All that the phone apps need of `public/`. The rest belongs to the web app: service worker, manifest, its icons. */
const KEPT_OF_PUBLIC = ['pdfjs', 'licenses'];

function onlyWhatPhonesNeedPlugin(): Plugin {
  const publicDir = resolve(__dirname, 'public');
  const outDir = resolve(__dirname, 'dist-mobile');
  return {
    name: 'namat-mobile-public',
    apply: 'build',
    closeBundle() {
      for (const name of readdirSync(publicDir)) {
        if (!KEPT_OF_PUBLIC.includes(name)) rmSync(resolve(outDir, name), { recursive: true, force: true });
      }
    },
  };
}

// The interface inside the Android and iPhone/iPad apps: `npm run build:mobile` writes dist-mobile/.
export default defineConfig({
  root: resolve(__dirname, 'mobile/web'),
  publicDir: resolve(__dirname, 'public'),
  plugins: [react(), contentSecurityPolicyPlugin(), onlyWhatPhonesNeedPlugin()],
  define: { ...APP_DEFINES, __MOBILE__: 'true' },
  // postcss.config.js lies above this build's root and is not found from there: without it no style is generated.
  css: { postcss: __dirname },
  build: {
    outDir: resolve(__dirname, 'dist-mobile'),
    emptyOutDir: true,
    // The oldest web views that the apps accept (docs/mobile-plan.md, section 1).
    target: ['chrome119', 'safari17.4'],
    chunkSizeWarningLimit: 800,
    rollupOptions: { output: { manualChunks } },
  },
  server: { port: 5174, host: '127.0.0.1', fs: { allow: [__dirname] } },
  preview: { host: '127.0.0.1' },
});
