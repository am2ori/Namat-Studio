import { readdirSync, rmSync } from 'node:fs';
import { resolve } from 'node:path';
import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import { APP_DEFINES, contentSecurityPolicyPlugin, manualChunks } from './vite.config';
// @ts-expect-error plain .mjs script without type declarations
import { appOwner } from './scripts/owner-values.mjs';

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

// Who publishes the apps and where to write: never in the repository, given when the apps are built (docs/mobile/).
const owner = appOwner(process.env) as { publisher: string; email: string };

/** Written into the package too, where the store gates look for it. */
function ownerFilePlugin(): Plugin {
  return {
    name: 'namat-mobile-owner',
    apply: 'build',
    generateBundle() {
      if (!owner.publisher && !owner.email) return;
      this.emitFile({ type: 'asset', fileName: 'publisher.json', source: JSON.stringify(owner) });
    },
  };
}

/**
 * The phone page holds no file input at all (docs/mobile-work.md). PDF.js has one in its stamp editor, which the app
 * never opens: in this build it is made a hidden field. A new PDF.js in which the line is gone fails the build, so
 * that somebody looks again.
 */
function noFileInputInPdfjsPlugin(): Plugin {
  const line = 'input.type = "file";';
  let patched = false;
  return {
    name: 'namat-mobile-no-file-input',
    apply: 'build',
    transform(code, id) {
      if (!id.endsWith('pdfjs-dist/build/pdf.mjs')) return;
      if (code.split(line).length !== 2) this.error('PDF.js changed: look for its file input again');
      patched = true;
      return { code: code.replace(line, 'input.type = "hidden";'), map: null };
    },
    buildEnd() {
      if (!patched) this.error('PDF.js was not found to take its file input out');
    },
  };
}

// The interface inside the Android and iPhone/iPad apps: `npm run build:mobile` writes dist-mobile/.
export default defineConfig({
  root: resolve(__dirname, 'mobile/web'),
  publicDir: resolve(__dirname, 'public'),
  plugins: [
    react(),
    contentSecurityPolicyPlugin(),
    onlyWhatPhonesNeedPlugin(),
    noFileInputInPdfjsPlugin(),
    ownerFilePlugin(),
  ],
  define: {
    ...APP_DEFINES,
    __MOBILE__: 'true',
    __APP_PUBLISHER__: JSON.stringify(owner.publisher),
    __APP_SUPPORT_EMAIL__: JSON.stringify(owner.email),
    __APP_YEAR__: JSON.stringify(new Date().getFullYear()),
  },
  // postcss.config.js lies above this build's root and is not found from there: without it no style is generated.
  css: { postcss: __dirname },
  // The PDF writer's worker loads pdf-lib when it needs it, as the page does: that takes module workers.
  // The same chunk names as the page's, so that what is looked at by name (libraries of others) is found.
  worker: { format: 'es', rollupOptions: { output: { manualChunks } } },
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
