import { defineConfig, Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import { readFileSync, writeFileSync, readdirSync, statSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';

const pkg = JSON.parse(readFileSync(resolve(__dirname, 'package.json'), 'utf8'));
const APP_VERSION: string = pkg.version;
const BUILD_STAMP = Date.now();
const BUILD_DATE = new Date(BUILD_STAMP).toISOString();

// Generates dist/sw.js from public/sw.js with the app version and a full precache list,
// so the installed PWA (Android / iPhone / macOS / Windows browsers) works 100% offline
// and always updates cleanly to the newest version.
function serviceWorkerPrecachePlugin(): Plugin {
  let outDir = 'dist';
  return {
    name: 'namat-sw-precache',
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
        (f) => f !== '/sw.js' && !f.endsWith('.map') && f !== '/version.json' && f !== '/_headers'
      );
      const swPath = join(outDir, 'sw.js');
      const template = readFileSync(swPath, 'utf8');
      // Quoted placeholders only, so a mention in a comment can never be the one that gets replaced.
      const output = template
        .replace("'__APP_VERSION__'", JSON.stringify(APP_VERSION))
        .replace("'__BUILD_ID__'", JSON.stringify(String(BUILD_STAMP)))
        .replace("'__PRECACHE_LIST__'", JSON.stringify(precache));
      const leftover = output.match(/'__[A-Z_]+__'/);
      if (leftover) {
        throw new Error(`sw.js still contains the placeholder ${leftover[0]}: it was not injected`);
      }
      writeFileSync(swPath, output);
      writeFileSync(
        join(outDir, 'version.json'),
        JSON.stringify({ version: APP_VERSION, buildDate: BUILD_DATE }, null, 2)
      );
    },
  };
}

// Content-Security-Policy for the production build (not injected in `vite dev`, whose HMR needs inline scripts).
// Nothing but the app's own files may run or be loaded, and nothing may call out.
//  - 'wasm-unsafe-eval' lets PDF.js compile WebAssembly image decoders; it does NOT allow JavaScript eval().
//  - style-src 'unsafe-inline' is needed for React inline styles; no inline *scripts* are allowed.
//  - Fonts are self-hosted (src/fonts.css), so no third-party origin is allowed anywhere.
const CONTENT_SECURITY_POLICY = [
  "default-src 'self'",
  "script-src 'self' 'wasm-unsafe-eval'",
  "style-src 'self' 'unsafe-inline'",
  "font-src 'self' data: blob:",
  "img-src 'self' data: blob:",
  "connect-src 'self' ipc: http://ipc.localhost",
  "worker-src 'self' blob:",
  "manifest-src 'self'",
  "frame-src 'none'",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'none'",
].join('; ');

export function contentSecurityPolicyPlugin(): Plugin {
  return {
    name: 'namat-csp',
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

// Stable, separately cached vendor files: an app update re-downloads only the (small) app chunk.
// pdf-lib is imported on demand (see pdfWriter.ts), so its chunk is not loaded at start-up.
export function manualChunks(id: string): string | undefined {
  if (id.includes('node_modules/pdfjs-dist')) return 'vendor-pdfjs';
  if (id.includes('node_modules/pdf-lib') || id.includes('node_modules/@pdf-lib')) {
    return 'vendor-pdflib';
  }
  if (
    id.includes('node_modules/react-dom') ||
    id.includes('node_modules/react/') ||
    id.includes('node_modules/scheduler')
  ) {
    return 'vendor-react';
  }
  if (id.includes('node_modules/lucide-react')) return 'vendor-icons';
  return undefined;
}

export const APP_DEFINES = {
  __APP_VERSION__: JSON.stringify(APP_VERSION),
  __BUILD_DATE__: JSON.stringify(BUILD_DATE),
};

export default defineConfig({
  plugins: [react(), contentSecurityPolicyPlugin(), serviceWorkerPrecachePlugin()],
  // `true` only in vite.mobile.config.ts.
  define: { ...APP_DEFINES, __MOBILE__: 'false' },
  optimizeDeps: {
    include: ['pdfjs-dist', 'pdf-lib'],
  },
  build: {
    chunkSizeWarningLimit: 800,
    rollupOptions: {
      output: {
        manualChunks,
      },
    },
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
