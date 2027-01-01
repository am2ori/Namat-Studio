import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
// @ts-expect-error plain .mjs script without type declarations
import { appOwner } from '../../scripts/owner-values.mjs';
import { AboutOwner } from '../../src/mobile/sheets/AboutOwner';

describe('the owner as the phone build reads it', () => {
  it('is nothing where nothing is given', () => {
    expect(appOwner({})).toEqual({ publisher: '', email: '' });
    // A variable of a build machine that nobody set is there and empty.
    expect(appOwner({ PUBLISHER: '', SUPPORT_EMAIL: '' })).toEqual({ publisher: '', email: '' });
  });
  it('is taken as given, trimmed, and checked as for the site', () => {
    expect(appOwner({ PUBLISHER: ' Sample & Co ', SUPPORT_EMAIL: 'help@example.com' })).toEqual({
      publisher: 'Sample & Co',
      email: 'help@example.com',
    });
    expect(() => appOwner({ PUBLISHER: '  ', SUPPORT_EMAIL: 'nobody' })).toThrow(
      /PUBLISHER is not set[^]*SUPPORT_EMAIL is not a mail address/
    );
  });
});

describe('"About"', () => {
  const shown = (publisher: string, email: string) =>
    renderToStaticMarkup(
      createElement(AboutOwner, { publisher, email, year: 2027, label: 'Publisher', linkClass: 'link' })
    );

  it('shows the publisher, the year and an address that opens the mail app', () => {
    const html = shown('Sample Co', 'help@example.com');
    expect(html).toContain('Publisher: <bdi>Sample Co</bdi>');
    expect(html).toContain('© 2027');
    expect(html).toContain('href="mailto:help@example.com"');
  });
  it('has no empty line and no placeholder for what was not given', () => {
    expect(shown('', '')).toBe('');
    expect(shown('Sample Co', '')).not.toContain('mailto');
    expect(shown('', 'help@example.com')).not.toContain('©');
  });
});
