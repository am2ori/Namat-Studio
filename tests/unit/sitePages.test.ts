import { mkdtempSync, readFileSync, readdirSync, existsSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, relative } from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
// @ts-expect-error plain .mjs script without type declarations
import { buildSite, normalizeSiteUrl } from '../../scripts/build-site.mjs';

const SITE = join(__dirname, '..', '..', 'site');
const read = (p: string) => readFileSync(join(SITE, p), 'utf8');
const VALUES = {
  SITE_URL: 'https://namat.example.com',
  SUPPORT_EMAIL: 'help@example.com',
  PUBLISHER: 'Sample & <Co>',
};
const walk = (dir: string): string[] =>
  readdirSync(dir, { withFileTypes: true }).flatMap((e) =>
    e.isDirectory() ? walk(join(dir, e.name)) : [join(dir, e.name)]
  );
const textFiles = (dir: string) => walk(dir).filter((f) => /\.(html|xml|txt)$/.test(f));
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
  it('fills the address, the support address and the publisher into every file', () => {
    const out = join(tmp, 'out');
    const { replaced } = buildSite({ src: SITE, out, values: VALUES });
    expect(replaced).toBeGreaterThan(90);
    for (const f of textFiles(out)) expect(readFileSync(f, 'utf8'), f).not.toMatch(/__[A-Z_]+__/);
    for (const f of ['index.html', 'en/index.html', 'sitemap.xml', 'robots.txt', 'llms.txt']) {
      expect(readFileSync(join(out, f), 'utf8'), f).toContain('https://namat.example.com');
    }
    const privacy = readFileSync(join(out, 'en/privacy/index.html'), 'utf8');
    expect(privacy).toContain('href="mailto:help@example.com"');
    expect(privacy).toContain('Sample &amp; &lt;Co&gt;');
    expect(existsSync(join(out, 'fonts'))).toBe(true);
  });
  it('names everything that is missing or wrong, and writes nothing', () => {
    const out = join(tmp, 'refused');
    const build = (values: Record<string, string>) => () => buildSite({ src: SITE, out, values });
    expect(build({})).toThrow(/SITE_URL is not set[^]*SUPPORT_EMAIL is not set[^]*PUBLISHER is not set/);
    expect(build({ ...VALUES, SUPPORT_EMAIL: 'nobody' })).toThrow(/SUPPORT_EMAIL is not a mail address/);
    expect(build({ ...VALUES, PUBLISHER: '  ' })).toThrow(/PUBLISHER is not set/);
    expect(existsSync(out)).toBe(false);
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

const SECOND_PAGES = ['privacy', 'support'];
/** The pages the phone and tablet apps lead to. */
const APP_PAGES = ['app/privacy', 'app/support'];
const ALL_PAGES = [
  'index.html',
  'en/index.html',
  ...[...SECOND_PAGES, ...APP_PAGES].flatMap((n) => [`${n}/index.html`, `en/${n}/index.html`]),
  '404.html',
];
/** Where a link of a page leads, as a file of the site; null for a link that leaves the site. */
const target = (page: string, href: string): string | null => {
  if (/^(https?:|mailto:)/.test(href)) return null;
  const path = href.replace('__SITE_URL__', '').split('#')[0];
  if (path === '') return page;
  const full = path.startsWith('/') ? join(SITE, path) : join(SITE, dirname(page), path);
  return relative(SITE, path.endsWith('/') || full === SITE ? join(full, 'index.html') : full);
};

describe('every page', () => {
  it('is in the list of pages here', () => {
    const found = walk(SITE).filter((f) => f.endsWith('.html'));
    expect(found.map((f) => relative(SITE, f)).sort()).toEqual([...ALL_PAGES].sort());
  });
  it.each(ALL_PAGES)('%s has no script, no dead link and no dead anchor', (page) => {
    const html = read(page);
    expect(html).not.toMatch(/<script(?![^>]*ld\+json)/);
    for (const [, href] of html.matchAll(/(?:src|href)="([^"]+)"/g)) {
      const file = target(page, href);
      if (file === null) continue;
      expect(existsSync(join(SITE, file)), `${page}: ${href}`).toBe(true);
      const anchor = href.split('#')[1];
      if (anchor) expect(read(file), `${page}: ${href}`).toContain(`id="${anchor}"`);
    }
  });
  it.each(ALL_PAGES.filter((p) => p !== '404.html'))(
    '%s leads to privacy and support from its footer',
    (page) => {
      const footer = /<footer>[^]*<\/footer>/.exec(read(page))![0];
      const links = [...footer.matchAll(/href="([^"]+)"/g)].map((m) => target(page, m[1]));
      const pre = page.startsWith('en/') ? 'en/' : '';
      // A page of the app leads to the app's own pages.
      const own = page.includes('app/') ? 'app/' : '';
      for (const name of SECOND_PAGES) expect(links).toContain(`${pre}${own}${name}/index.html`);
    }
  );
});

describe.each([...SECOND_PAGES, ...APP_PAGES])('the %s page', (name) => {
  const both = [
    [`${name}/index.html`, 'ar', `__SITE_URL__/${name}/`],
    [`en/${name}/index.html`, 'en', `__SITE_URL__/en/${name}/`],
  ] as const;
  it('has the same sections in both languages', () => {
    const [ar, en] = both.map(([file]) => [...read(file).matchAll(/<h[23] id="([^"]+)"/g)].map((m) => m[1]));
    expect(ar.length).toBeGreaterThan(3);
    expect(en).toEqual(ar);
  });
  it.each(both)('%s has what a search engine and the store gate read', (file, lang, canonical) => {
    const html = read(file);
    expect(html).toContain(`<html lang="${lang}"`);
    // the store gate takes a page for this one by its title
    const title = /<title>([^<]{20,70})<\/title>/.exec(html)?.[1] ?? '';
    const word = {
      privacy: { ar: 'سياسة الخصوصية', en: 'Privacy policy' },
      support: { ar: 'الدعم', en: 'Support' },
    };
    expect(title).toContain(word[name.replace('app/', '') as keyof typeof word][lang]);
    const desc = /<meta name="description" content="([^"]+)"/.exec(html)?.[1] ?? '';
    expect(desc.length).toBeGreaterThan(70);
    expect(desc.length).toBeLessThanOrEqual(160);
    expect(html).toContain(`<link rel="canonical" href="${canonical}">`);
    for (const l of ['ar', 'en', 'x-default']) expect(html).toContain(`hreflang="${l}"`);
    expect(html).toContain('mailto:__SUPPORT_EMAIL__');
  });
});

describe.each(APP_PAGES.flatMap((n) => [`${n}/index.html`, `en/${n}/index.html`]))(
  '%s, for the app',
  (page) => {
    const html = read(page);
    it('leads only to the other pages of the app, to its other language and to mail', () => {
      for (const [, href] of html.matchAll(/<a [^>]*href="([^"]+)"/g)) {
        if (href === 'mailto:__SUPPORT_EMAIL__') continue;
        expect(target(page, href), href).toMatch(/^(en\/)?app\/(privacy|support)\/index\.html$/);
      }
      // Nothing else leaves the site either: no address but the site's own.
      expect(html).not.toMatch(/https?:\/\//);
    });
    it('names the app alone, no program for computers and no source host', () => {
      expect(html).not.toMatch(/Namat Studio|ستوديو نمط|GitHub|Windows|macOS|Linux|Android|أندرويد/);
    });
  }
);

describe('indexing files', () => {
  it('robots.txt points to the sitemap; the sitemap lists every page but the one for a wrong address', () => {
    expect(read('robots.txt')).toContain('Sitemap: __SITE_URL__/sitemap.xml');
    const listed = [...read('sitemap.xml').matchAll(/<loc>([^<]+)<\/loc>/g)].map((m) =>
      target('index.html', m[1])
    );
    expect(listed.sort()).toEqual(ALL_PAGES.filter((p) => p !== '404.html').sort());
    expect(read('404.html')).toContain('content="noindex"');
  });
  it('keeps the addresses out of the repository', () => {
    for (const f of textFiles(SITE)) {
      const text = readFileSync(f, 'utf8');
      expect(text, f).not.toMatch(
        /https?:\/\/(?!github\.com|www\.apache\.org|schema\.org|www\.sitemaps\.org|www\.w3\.org)[a-z0-9.-]+\.[a-z]{2,}/
      );
      expect(text, f).not.toMatch(/[A-Za-z0-9._+-]+@[A-Za-z0-9-]+\.[a-z]{2,}/);
    }
  });
});
