/**
 * Words drawn into room of a fixed size: a typed signature, one's own stamp, the watermark. They are as large as asked
 * for where they fit, otherwise smaller, and nothing of them is cut off.
 */
import type { WatermarkSettings } from '../types/pdf';
import { measureOnCanvas, type Measure } from './markLayout';

interface Room {
  width: number;
  height: number;
  size: number;
  /** One line gets no smaller than this while two would be larger. */
  twoLinesBelow?: number;
}

const LINE = 1.25;

/** One line, or two of about the same length, and how large. */
export function fitText(
  text: string,
  room: Room,
  font: (size: number) => string,
  measure: Measure = measureOnCanvas
): { lines: string[]; size: number } {
  const wide = (line: string) => measure(line, font(room.size));
  const sizeFor = (width: number) => (width > room.width ? (room.size * room.width) / width : room.size);
  const one = { lines: [text], size: sizeFor(wide(text)) };
  if (one.size >= (room.twoLinesBelow ?? 0)) return one;
  const words = text.split(/\s+/);
  let best = one;
  for (let first = 1; first < words.length; first += 1) {
    const lines = [words.slice(0, first).join(' '), words.slice(first).join(' ')];
    const size = Math.min(room.height / (2 * LINE), sizeFor(Math.max(...lines.map(wide))));
    if (size > best.size) best = { lines, size };
  }
  return best;
}

/** Draws the lines about (x, y), with the font, the colour and the alignment of the context. */
export function drawFitted(
  ctx: CanvasRenderingContext2D,
  { lines, size }: { lines: string[]; size: number },
  x: number,
  y: number
) {
  lines.forEach((line, i) => ctx.fillText(line, x, y + (i - (lines.length - 1) / 2) * size * LINE));
}

export const WATERMARK_TURN = -35;

export const watermarkFont = (size: number) => `800 ${size}px "Tajawal", "Cairo", sans-serif`;

/** How large the letters of the watermark are on a page of this size, in points: on the screen as in the file. */
export function watermarkSize(
  { text, fontSize, diagonal }: WatermarkSettings,
  width: number,
  height: number,
  measure: Measure = measureOnCanvas
): number {
  const turn = (Math.abs(WATERMARK_TURN) * Math.PI) / 180;
  const [cos, sin] = [Math.cos(turn), Math.sin(turn)];
  // The corners of the turned line stay on the page too.
  const room = diagonal ? Math.min((width - fontSize * sin) / cos, (height - fontSize * cos) / sin) : width;
  const wide = measure(text, watermarkFont(fontSize));
  const most = Math.max(room * 0.96, width * 0.3);
  return wide > most ? (fontSize * most) / wide : fontSize;
}
