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

export default defineConfig({
  plugins: [react(), serviceWorkerPrecachePlugin()],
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
    host: true,
  },
});
