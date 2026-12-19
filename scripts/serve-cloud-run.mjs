import { createServer } from 'node:http';
import { existsSync, readFileSync, statSync } from 'node:fs';
import { extname, join, normalize, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { gzipSync } from 'node:zlib';

const rootDir = resolve(fileURLToPath(new URL('..', import.meta.url)));
const distDir = join(rootDir, 'dist');

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
  '.woff': 'font/woff',
  '.ttf': 'font/ttf',
  '.wasm': 'application/wasm',
  '.pdf': 'application/pdf',
};

const COMPRESSIBLE = new Set(['.html', '.js', '.mjs', '.css', '.json', '.svg']);

const SECURITY_HEADERS = {
  'X-Content-Type-Options': 'nosniff',
  'X-Frame-Options': 'DENY',
  'Referrer-Policy': 'no-referrer',
  'Permissions-Policy': 'camera=(), microphone=(), geolocation=(), payment=()',
};

function cacheControlFor(urlPath) {
  if (urlPath === '/' || urlPath === '/index.html' || urlPath === '/sw.js' || urlPath === '/version.json') {
    return 'no-cache, no-store, must-revalidate';
  }
  if (urlPath.startsWith('/assets/')) {
    return 'public, max-age=31536000, immutable';
  }
  return 'public, max-age=3600';
}

function contentTypeFor(urlPath, ext) {
  if (urlPath === '/manifest.json') return 'application/manifest+json; charset=utf-8';
  return MIME_TYPES[ext] || 'application/octet-stream';
}

const server = createServer((req, res) => {
  if (req.method !== 'GET' && req.method !== 'HEAD') {
    res.writeHead(405, SECURITY_HEADERS);
    res.end();
    return;
  }

  const rawUrl = (req.url || '/').split('?')[0];
  let decodedPath = '/';
  try {
    decodedPath = decodeURIComponent(rawUrl);
  } catch {
    res.writeHead(400, SECURITY_HEADERS);
    res.end('Bad Request');
    return;
  }

  if (decodedPath === '/_headers') {
    res.writeHead(404, SECURITY_HEADERS);
    res.end('Not Found');
    return;
  }

  const safeRel = normalize(decodedPath).replace(/^(\.\.(\/|\\|$))+/, '');
  let filePath = resolve(distDir, '.' + (safeRel.startsWith('/') ? safeRel : '/' + safeRel));
  if (!filePath.startsWith(distDir)) {
    res.writeHead(403, SECURITY_HEADERS);
    res.end('Forbidden');
    return;
  }

  if (existsSync(filePath) && statSync(filePath).isDirectory()) {
    filePath = join(filePath, 'index.html');
  }

  let effectiveUrlPath = decodedPath;
  if (!existsSync(filePath)) {
    // SPA fallback for client-side navigations without file extensions
    if (!extname(decodedPath)) {
      filePath = join(distDir, 'index.html');
      effectiveUrlPath = '/index.html';
    } else {
      res.writeHead(404, SECURITY_HEADERS);
      res.end('Not Found');
      return;
    }
  }

  const ext = extname(filePath).toLowerCase();
  let body = readFileSync(filePath);
  const headers = {
    ...SECURITY_HEADERS,
    'Content-Type': contentTypeFor(effectiveUrlPath, ext),
    'Cache-Control': cacheControlFor(effectiveUrlPath),
    Vary: 'Accept-Encoding',
  };

  const acceptEncoding = req.headers['accept-encoding'] || '';
  if (COMPRESSIBLE.has(ext) && body.length > 512 && acceptEncoding.includes('gzip')) {
    body = gzipSync(body);
    headers['Content-Encoding'] = 'gzip';
  }
  headers['Content-Length'] = String(body.length);

  res.writeHead(200, headers);
  if (req.method === 'HEAD') {
    res.end();
  } else {
    res.end(body);
  }
});

const port = Number(process.env.PORT) || 8080;
const host = process.env.K_SERVICE ? '0.0.0.0' : '127.0.0.1';

server.listen(port, host, () => {
  console.log(`Namat Studio PWA server listening on http://localhost:${port}`);
});
