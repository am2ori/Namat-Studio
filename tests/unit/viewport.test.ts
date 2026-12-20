import { describe, expect, it } from 'vitest';
import { fitScaleForPage, fitScaleForWidth, pinchScale } from '../../src/hooks/useViewport';

describe('fitScaleForWidth', () => {
  it('makes an A4 page (595pt) fill a wide reading area, up to the automatic maximum', () => {
    expect(fitScaleForWidth(595.28, 'continuous', 1000, 1400)).toBe(1.35); // 948 / 595 = 1.59 -> capped
    expect(fitScaleForWidth(595.28, 'single', 600, 1400)).toBe(0.92); // (600 - 52) / 595.28
  });

  it('fits two pages side by side in the two-page mode', () => {
    // two pages + the 24pt gap must fit in the width
    expect(fitScaleForWidth(400, 'two-page', 1000, 1400)).toBe(1.15); // 948 / 824
  });

  it('uses a smaller margin on phones', () => {
    expect(fitScaleForWidth(400, 'single', 420, 600)).toBe(1); // (420 - 20) / 400
    expect(fitScaleForWidth(400, 'single', 420, 800)).toBe(0.92); // (420 - 52) / 400
  });

  it('never goes below the minimum scale or below a 260px target width', () => {
    expect(fitScaleForWidth(5000, 'single', 300, 1400)).toBe(0.35);
    expect(fitScaleForWidth(300, 'single', 100, 1400)).toBe(0.87); // target is at least 260 -> 260 / 300
  });
});

describe('fitScaleForPage', () => {
  it('is limited by the height when the area is wider than the page is tall', () => {
    // A4 portrait: width allows 948 / 595.28 = 1.59, height allows (700 - 52) / 841.89 = 0.77
    expect(fitScaleForPage(595.28, 841.89, 'single', 1000, 700, 1400)).toBe(0.77);
    expect(fitScaleForPage(595.28, 841.89, 'continuous', 1000, 700, 1400)).toBe(0.77);
  });

  it('is limited by the width for a landscape page in a narrow area', () => {
    // 841.89 x 595.28: width allows 548 / 841.89 = 0.65, height allows 648 / 595.28 = 1.09
    expect(fitScaleForPage(841.89, 595.28, 'single', 600, 700, 1400)).toBe(0.65);
  });

  it('never fits less than the whole width fit would (the page is always fully visible)', () => {
    for (const [w, h, cw, ch] of [
      [595.28, 841.89, 1100, 650],
      [612, 792, 800, 900],
      [300, 400, 1500, 500],
    ]) {
      const page = fitScaleForPage(w, h, 'single', cw, ch, 1400);
      expect(page).toBeLessThanOrEqual(fitScaleForWidth(w, 'single', cw, 1400));
      expect(h * page).toBeLessThanOrEqual(ch - 52 + 1); // +1: the scale is rounded to 2 decimals
    }
  });

  it('accounts for the smaller two-page drawing and the gap between the pages', () => {
    // wide pages: the 2 x 400pt + 24pt gap limit the width: 948 / 824 = 1.15
    expect(fitScaleForPage(400, 600, 'two-page', 1000, 700, 1400)).toBe(1.15);
    // tall pages: pages are drawn at 0.78 of the zoom, so the height allows 648 / (1000 * 0.78) = 0.83
    expect(fitScaleForPage(400, 1000, 'two-page', 1000, 700, 1400)).toBe(0.83);
  });

  it('uses smaller margins on phones', () => {
    // width: 400 / 400 = 1, height: (700 - 36) / 800 = 0.83
    expect(fitScaleForPage(400, 800, 'single', 420, 700, 600)).toBe(0.83);
  });

  it('stays within the automatic limits', () => {
    expect(fitScaleForPage(100, 100, 'single', 3000, 3000, 3000)).toBe(1.35);
    expect(fitScaleForPage(600, 5000, 'single', 300, 300, 1400)).toBe(0.35);
  });
});

describe('pinchScale (mobile two-finger pinch-to-zoom)', () => {
  it('scales proportionally to finger spread and pinch', () => {
    expect(pinchScale(1, 100, 150)).toBe(1.5);
    expect(pinchScale(1.2, 200, 100)).toBe(0.6);
  });

  it('clamps to [0.35, 2.6] and guards zero distances', () => {
    expect(pinchScale(1, 100, 10)).toBe(0.35);
    expect(pinchScale(2, 100, 300)).toBe(2.6);
    expect(pinchScale(1.1, 0, 120)).toBe(1.1);
  });
});
