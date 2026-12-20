import { mkdtempSync, readFileSync, readdirSync, existsSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
// @ts-expect-error plain .mjs script without type declarations
import { buildSite, normalizeSiteUrl } from '../../scripts/build-site.mjs';

const SITE = join(__dirname, '..', '..', 'site');
const read = (p: string) => readFileSync(join(SITE, p), 'utf8');
const tmp = mkdtempSync(join(tmpdir(), 'namat-site-'));
afterAll(() => rmSync(tmp, { recursive: true, force: true }));

describe('normalizeSiteUrl', () => {
  it('accepts a bare https address and drops the trailing slash', () => {
    expect(normalizeSiteUrl('https://namat.example.com/')).toBe('https://namat.example.com');
  });
  it('rejects missing, http and path addresses', () => {
    expect(() => normalizeSiteUrl('')).toThrow(/not set/);
    expect(() => normalizeSiteUrl('http://a.example.com')).toThrow(/https/);
    expect(() => normalizeSiteUrl('https://a.example.com/docs')).toThrow(/no path/);
    expect(() => normalizeSiteUrl('not a url')).toThrow(/valid/);
  });
});

describe('buildSite', () => {
  it('fills the address into every page, sitemap, robots and llms.txt', () => {
    const out = join(tmp, 'out');
    const { replaced } = buildSite({ src: SITE, out, siteUrl: 'https://namat.example.com' });
    expect(replaced).toBeGreaterThan(20);
    for (const f of ['index.html', 'en/index.html', 'sitemap.xml', 'robots.txt', 'llms.txt']) {
      const text = readFileSync(join(out, f), 'utf8');
      expect(text, f).not.toContain('__SITE_URL__');
      expect(text, f).toContain('https://namat.example.com');
    }
    expect(existsSync(join(out, 'fonts'))).toBe(true);
  });
});

describe.each([
  ['index.html', 'ar', '__SITE_URL__/', 'og-ar.png'],
  ['en/index.html', 'en', '__SITE_URL__/en/', 'og-en.png'],
])('%s search and sharing tags', (file, lang, canonical, ogImage) => {
  const html = read(file);
  it('has language, title and a description of sensible length', () => {
    expect(html).toContain(`<html lang="${lang}"`);
    const desc = /<meta name="description" content="([^"]+)"/.exec(html)?.[1] ?? '';
    expect(desc.length).toBeGreaterThan(70);
    expect(desc.length).toBeLessThanOrEqual(160);
    expect(/<title>([^<]{20,70})<\/title>/.test(html)).toBe(true);
  });
  it('has canonical, both hreflang alternates and x-default', () => {
    expect(html).toContain(`<link rel="canonical" href="${canonical}">`);
    for (const l of ['ar', 'en', 'x-default']) expect(html).toContain(`hreflang="${l}"`);
  });
  it('has Open Graph and Twitter tags with an image that exists', () => {
    for (const p of ['og:title', 'og:description', 'og:url', 'og:image', 'og:locale']) {
      expect(html, p).toContain(`property="${p}"`);
    }
    expect(html).toContain('name="twitter:card" content="summary_large_image"');
    expect(html).toContain(`__SITE_URL__/${ogImage}`);
    expect(existsSync(join(SITE, ogImage))).toBe(true);
  });
  it('has a favicon set that exists', () => {
    const root = file.startsWith('en/') ? '../' : '';
    for (const f of ['icon.svg', 'favicon-32.png', 'favicon.ico', 'apple-touch-icon.png']) {
      expect(html).toContain(`href="${root}${f}"`);
      expect(existsSync(join(SITE, f)), f).toBe(true);
    }
  });
  it('has valid structured data: app, website and FAQ', () => {
    const raw = /<script type="application\/ld\+json">([\s\S]*?)<\/script>/.exec(html)?.[1] ?? '';
    const types = (JSON.parse(raw)['@graph'] as { '@type': string }[]).map((n) => n['@type']);
    expect(types).toEqual(['WebSite', 'SoftwareApplication', 'FAQPage']);
  });
  it('loads only its own files and has no scripts of its own', () => {
    expect(html).not.toMatch(/<script(?![^>]*ld\+json)/);
    const local = [...html.matchAll(/(?:src|href)="(?!https?:|#|__SITE_URL__)([^"]+)"/g)].map((m) => m[1]);
    const base = file.startsWith('en/') ? join(SITE, 'en') : SITE;
    for (const rel of local) expect(existsSync(join(base, rel)), rel).toBe(true);
  });
});

describe('indexing files', () => {
  it('robots.txt points to the sitemap and the sitemap lists both pages', () => {
    expect(read('robots.txt')).toContain('Sitemap: __SITE_URL__/sitemap.xml');
    const sm = read('sitemap.xml');
    expect(sm).toContain('<loc>__SITE_URL__/</loc>');
    expect(sm).toContain('<loc>__SITE_URL__/en/</loc>');
  });
  it('keeps the address out of the repository', () => {
    const files = [...readdirSync(SITE), ...readdirSync(join(SITE, 'en')).map((f) => `en/${f}`)];
    for (const f of files.filter((x) => /\.(html|xml|txt)$/.test(x))) {
      expect(read(f), f).not.toMatch(
        /https?:\/\/(?!github\.com|www\.apache\.org|schema\.org|www\.sitemaps\.org|www\.w3\.org)[a-z0-9.-]+\.[a-z]{2,}/
      );
    }
  });
});
