import { describe, expect, it } from 'vitest';
import { fitScaleForWidth, pinchScale } from '../../src/hooks/useViewport';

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
