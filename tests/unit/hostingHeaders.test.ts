import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

/**
 * `public/_headers` is what Cloudflare Pages (and Netlify) read to add security and cache headers.
 * A typo there silently drops the whole file, so these checks pin its shape and keep its CSP identical
 * to the one the build also writes into index.html (vite.config.ts).
 */
const raw = readFileSync('public/_headers', 'utf8');

interface Rule {
  path: string;
  headers: Record<string, string>;
}

function parseHeaders(text: string): Rule[] {
  const rules: Rule[] = [];
  for (const line of text.split(/\r?\n/)) {
    if (!line.trim() || line.trim().startsWith('#')) continue;
    if (!/^\s/.test(line)) {
      rules.push({ path: line.trim(), headers: {} });
      continue;
    }
    const current = rules[rules.length - 1];
    expect(current, `header line before any path: "${line}"`).toBeDefined();
    const colon = line.indexOf(':');
    expect(colon, `header line without a colon: "${line}"`).toBeGreaterThan(0);
    current.headers[line.slice(0, colon).trim().toLowerCase()] = line.slice(colon + 1).trim();
  }
  return rules;
}

function viteCsp(): string {
  const source = readFileSync('vite.config.ts', 'utf8');
  const block = /const CONTENT_SECURITY_POLICY = \[([\s\S]*?)\]\.join\('; '\)/.exec(source);
  expect(block, 'CONTENT_SECURITY_POLICY array not found in vite.config.ts').not.toBeNull();
  return [...block![1].matchAll(/"([^"]+)"/g)].map((m) => m[1]).join('; ');
}

const rules = parseHeaders(raw);
const byPath = (path: string) => rules.find((r) => r.path === path)?.headers;

describe('public/_headers (Cloudflare Pages)', () => {
  it('respects the host limits: at most 100 rules, no line over 2000 characters', () => {
    expect(rules.length).toBeGreaterThan(0);
    expect(rules.length).toBeLessThanOrEqual(100);
    for (const line of raw.split(/\r?\n/)) expect(line.length).toBeLessThanOrEqual(2000);
  });

  it('every rule starts with a path and carries at least one header', () => {
    for (const rule of rules) {
      expect(rule.path.startsWith('/'), rule.path).toBe(true);
      expect(Object.keys(rule.headers).length, rule.path).toBeGreaterThan(0);
    }
  });

  it('the CSP header is the same policy the build writes into index.html', () => {
    expect(byPath('/*')?.['content-security-policy']).toBe(viteCsp());
  });

  it('keeps the security headers on every page', () => {
    const all = byPath('/*');
    expect(all?.['x-content-type-options']).toBe('nosniff');
    expect(all?.['x-frame-options']).toBe('DENY');
    expect(all?.['referrer-policy']).toBe('no-referrer');
    expect(all?.['permissions-policy']).toContain('camera=()');
  });

  it('never caches the files that decide whether an update exists', () => {
    for (const path of ['/sw.js', '/version.json']) {
      expect(byPath(path)?.['cache-control'], path).toContain('no-store');
    }
  });

  it('caches hashed build files for a year', () => {
    expect(byPath('/assets/*')?.['cache-control']).toBe('public, max-age=31536000, immutable');
  });

  it('serves the web manifest with its own content type', () => {
    expect(byPath('/manifest.json')?.['content-type']).toContain('application/manifest+json');
  });
});
