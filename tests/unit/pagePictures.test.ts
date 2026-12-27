import { describe, expect, it } from 'vitest';
import { printResolution, printStyle } from '../../src/services/pagePictures';

describe('printing pages as pictures', () => {
  it('gives every paper size its own sheet, without margins', () => {
    const css = printStyle([
      { width: 595, height: 842 },
      { width: 842, height: 595 },
    ]);
    expect(css).toContain('@page { size: 595pt 842pt; margin: 0; }');
    expect(css).toContain('@page paper1 { size: 842pt 595pt; margin: 0; }');
    expect(css).toContain('img[data-paper="1"] { page: paper1; width: 842pt; height: calc(595pt - 1px); }');
  });

  it('hides the app on paper and the pages on the screen', () => {
    const css = printStyle([{ width: 595, height: 842 }]);
    expect(css.indexOf('#print-pages { display: none; }')).toBeLessThan(css.indexOf('@media print'));
    expect(css.slice(css.indexOf('@media print'))).toContain(
      'body > *:not(#print-pages) { display: none !important; }'
    );
  });

  it('starts a sheet before every page but the first, so no empty sheet comes out', () => {
    expect(printStyle([{ width: 595, height: 842 }])).toContain('img + img { break-before: page; }');
  });

  it('prints short documents in full quality and long ones within the memory', () => {
    expect(printResolution(1)).toBe(300);
    expect(printResolution(100)).toBe(200);
    expect(printResolution(400)).toBe(150);
  });
});
