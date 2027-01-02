import { plainDataUrl } from './cleanPicture';
import { drawFitted, fitText } from './fitText';
import { withEvenLetters } from './markLayout';
import { detectTextDirection } from './textLayout';

const font = (size: number) => `italic 800 ${size}px "Cairo", "Tajawal", cursive, sans-serif`;

/** A name as a signature, with a line under it: a picture as large as the pad. A long name is smaller, never cut. */
export function typedSignature(name: string, color: string): string {
  const canvas = document.createElement('canvas');
  canvas.width = 600;
  canvas.height = 220;
  const ctx = withEvenLetters(canvas.getContext('2d')!);
  const middle = canvas.width / 2;

  // Leaning letters reach further than they are wide.
  const fitted = fitText(name, { width: 550, height: 136, size: 58, twoLinesBelow: 34 }, font);
  ctx.fillStyle = color;
  ctx.direction = detectTextDirection(name);
  ctx.font = font(fitted.size);
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  drawFitted(ctx, fitted, middle, fitted.lines.length > 1 ? 78 : 100);

  ctx.strokeStyle = color;
  ctx.lineWidth = 3.5;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(140, 152);
  ctx.quadraticCurveTo(middle, 172, 460, 144);
  ctx.stroke();

  return plainDataUrl(canvas.toDataURL('image/png'));
}
