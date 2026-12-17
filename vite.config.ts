import { defineConfig, Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import { readFileSync, writeFileSync, readdirSync, statSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';

const pkg = JSON.parse(readFileSync(resolve(__dirname, 'package.json'), 'utf8'));
const APP_VERSION: string = pkg.version;
const BUILD_DATE = new Date().toISOString();

// Generates dist/sw.js from public/sw.js with the app version and a full precache list,
// so the installed PWA (Android / iPhone / macOS / Windows browsers) works 100% offline
// and always updates cleanly to the newest version.
function serviceWorkerPrecachePlugin(): Plugin {
  let outDir = 'dist';
  return {
    name: 'uts-sw-precache',
    apply: 'build',
    configResolved(cfg) {
      outDir = resolve(cfg.root, cfg.build.outDir);
    },
    closeBundle() {
      const files: string[] = [];
      const walk = (dir: string) => {
        for (const name of readdirSync(dir)) {
          const full = join(dir, name);
          if (statSync(full).isDirectory()) walk(full);
          else files.push('/' + relative(outDir, full).split('\\').join('/'));
        }
      };
      walk(outDir);
      const precache = files.filter(
        (f) => f !== '/sw.js' && !f.endsWith('.map') && f !== '/version.json'
      );
      const swPath = join(outDir, 'sw.js');
      const template = readFileSync(swPath, 'utf8');
      writeFileSync(
        swPath,
        template
          .replace('__APP_VERSION__', APP_VERSION)
          .replace("'__PRECACHE_LIST__'", JSON.stringify(precache))
      );
      writeFileSync(
        join(outDir, 'version.json'),
        JSON.stringify({ version: APP_VERSION, buildDate: BUILD_DATE }, null, 2)
      );
    },
  };
}

// Content-Security-Policy for the production build (not injected in `vite dev`, whose HMR needs inline scripts).
// Nothing but the app's own files may run, and nothing may call out except to load the two fonts below.
//  - 'wasm-unsafe-eval' lets PDF.js compile WebAssembly image decoders; it does NOT allow JavaScript eval().
//  - style-src 'unsafe-inline' is needed for React inline styles; no inline *scripts* are allowed.
//  - fonts.googleapis.com / fonts.gstatic.com are temporary: remove them when the Arabic fonts are bundled (PLAN.md 1.4).
const CONTENT_SECURITY_POLICY = [
  "default-src 'self'",
  "script-src 'self' 'wasm-unsafe-eval'",
  "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
  "font-src 'self' data: blob: https://fonts.gstatic.com",
  "img-src 'self' data: blob:",
  "connect-src 'self'",
  "worker-src 'self' blob:",
  "manifest-src 'self'",
  "frame-src 'none'",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'none'",
].join('; ');

function contentSecurityPolicyPlugin(): Plugin {
  return {
    name: 'uts-csp',
    apply: 'build',
    transformIndexHtml() {
      return [
        {
          tag: 'meta',
          attrs: { 'http-equiv': 'Content-Security-Policy', content: CONTENT_SECURITY_POLICY },
          injectTo: 'head-prepend',
        },
      ];
    },
  };
}

export default defineConfig({
  plugins: [react(), contentSecurityPolicyPlugin(), serviceWorkerPrecachePlugin()],
  define: {
    __APP_VERSION__: JSON.stringify(APP_VERSION),
    __BUILD_DATE__: JSON.stringify(BUILD_DATE),
  },
  optimizeDeps: {
    include: ['pdfjs-dist', 'pdf-lib'],
  },
  build: {
    chunkSizeWarningLimit: 2000,
  },
  server: {
    port: 5173,
    // Local only by default. Use `npm run dev:lan` to test on a phone over the local network.
    host: '127.0.0.1',
  },
  preview: {
    host: '127.0.0.1',
  },
});
