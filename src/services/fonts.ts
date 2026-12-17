/**
 * The app draws Arabic text on <canvas> (stamps, signatures, watermarks, page numbers, annotations).
 * A canvas does not wait for web fonts: if Tajawal/Cairo have not loaded yet it silently paints the
 * fallback font, so the exported PDF would not match the screen. Call this before drawing.
 */
const FONT_FACES: Array<[weight: number, family: string]> = [
  [400, 'Tajawal'],
  [500, 'Tajawal'],
  [700, 'Tajawal'],
  [800, 'Tajawal'],
  [400, 'Cairo'],
  [600, 'Cairo'],
  [700, 'Cairo'],
  [800, 'Cairo'],
];

const SAMPLE_TEXT = 'أبجد abc 123';

let loading: Promise<void> | null = null;

export function ensureArabicFontsLoaded(): Promise<void> {
  if (typeof document === 'undefined' || !document.fonts) return Promise.resolve();
  if (!loading) {
    loading = Promise.all(
      FONT_FACES.map(([weight, family]) => document.fonts.load(`${weight} 16px "${family}"`, SAMPLE_TEXT))
    )
      .then(() => document.fonts.ready)
      .then(() => undefined)
      .catch(() => {
        loading = null; // allow a retry on the next call
      });
  }
  return loading;
}
