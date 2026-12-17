import { describe, expect, it } from 'vitest';
import { MAX_FIT_SCALE, MIN_FIT_SCALE, fitScale } from '../../src/state/viewport';

const A4_WIDTH_PT = 595.28;

describe('fitScale', () => {
  it('makes a page fill the area, minus the side margins', () => {
    // 1052 px wide area, desktop margins 52 px => 1000 px for a 500 pt page => 2x, capped to the maximum
    expect(fitScale({ pageWidthPt: 500, mode: 'continuous', availableWidth: 1052, windowWidth: 1400 })).toBe(MAX_FIT_SCALE);
    // 652 px area => 600 px for a 595.28 pt page => ~1.01
    expect(fitScale({ pageWidthPt: A4_WIDTH_PT, mode: 'continuous', availableWidth: 652, windowWidth: 1400 })).toBe(1.01);
  });

  it('uses smaller margins on a phone-sized window', () => {
    const phone = fitScale({ pageWidthPt: A4_WIDTH_PT, mode: 'single', availableWidth: 400, windowWidth: 400 });
    const desktop = fitScale({ pageWidthPt: A4_WIDTH_PT, mode: 'single', availableWidth: 400, windowWidth: 1400 });
    expect(phone).toBeGreaterThan(desktop); // (400-20)/595.28 vs (400-52)/595.28
    expect(phone).toBe(0.64);
    expect(desktop).toBe(0.58);
  });

  it('fits two pages side by side in two-page mode', () => {
    const two = fitScale({ pageWidthPt: A4_WIDTH_PT, mode: 'two-page', availableWidth: 1300, windowWidth: 1400 });
    const one = fitScale({ pageWidthPt: A4_WIDTH_PT, mode: 'single', availableWidth: 1300, windowWidth: 1400 });
    expect(two).toBeLessThan(one);
    expect(two).toBe(1.03); // (1300-52) / (2*595.28+24)
  });

  it('never goes below the minimum or above the maximum, and never divides by nothing', () => {
    expect(fitScale({ pageWidthPt: 5000, mode: 'continuous', availableWidth: 300, windowWidth: 300 })).toBe(MIN_FIT_SCALE);
    expect(fitScale({ pageWidthPt: 10, mode: 'continuous', availableWidth: 1400, windowWidth: 1400 })).toBe(MAX_FIT_SCALE);
    expect(Number.isFinite(fitScale({ pageWidthPt: 0, mode: 'continuous', availableWidth: 800, windowWidth: 1400 }))).toBe(true);
  });

  it('an area narrower than 260 px is treated as 260 px, so the page never collapses', () => {
    expect(fitScale({ pageWidthPt: A4_WIDTH_PT, mode: 'continuous', availableWidth: 100, windowWidth: 1400 })).toBe(
      fitScale({ pageWidthPt: A4_WIDTH_PT, mode: 'continuous', availableWidth: 260 + 52, windowWidth: 1400 })
    );
  });
});
