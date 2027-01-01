import { MAX_CANVAS_PIXELS } from '../services/canvasLimit';
import type { ImageSource, Rasterizer } from '../services/compressPdf';

/** Draws the picture on a canvas of its own size (from raw samples) or decodes the JPEG into a bitmap. */
async function toDrawable(
  source: ImageSource
): Promise<{ draw: CanvasImageSource; width: number; height: number; close: () => void }> {
  if (source.kind === 'jpeg') {
    // EXIF rotation is ignored by PDF viewers, so the decoder must ignore it too (the caller already skips
    // files that carry a rotation, this is the second line of defence).
    const blob = new Blob([source.bytes as BlobPart], { type: 'image/jpeg' });
    const bitmap = await createImageBitmap(blob, { imageOrientation: 'none' });
    return { draw: bitmap, width: bitmap.width, height: bitmap.height, close: () => bitmap.close() };
  }
  const { samples, width, height, components } = source;
  const rgba = new Uint8ClampedArray(width * height * 4);
  for (let i = 0, p = 0, s = 0; i < width * height; i++) {
    if (components === 1) {
      const v = samples[s++];
      rgba[p++] = v;
      rgba[p++] = v;
      rgba[p++] = v;
    } else {
      rgba[p++] = samples[s++];
      rgba[p++] = samples[s++];
      rgba[p++] = samples[s++];
    }
    rgba[p++] = 255;
  }
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  canvas.getContext('2d')!.putImageData(new ImageData(rgba, width, height), 0, 0);
  return {
    draw: canvas,
    width,
    height,
    close: () => {
      canvas.width = 0;
      canvas.height = 0;
    },
  };
}

function newCanvas(width: number, height: number): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  return canvas;
}

/**
 * The browser's rasteriser for `compressPdfBytes`: scales a picture down (in halving steps, which keeps thin lines
 * and text in scanned pages readable) and saves it as a JPEG.
 */
export const browserRasterizer: Rasterizer = async (source, target, quality) => {
  // A picture that no canvas can hold stays as it is: an empty one must never take its place.
  const tooLarge = (width: number, height: number) => width * height > MAX_CANVAS_PIXELS;
  if (tooLarge(target.width, target.height)) return null;
  if (source.kind !== 'jpeg' && tooLarge(source.width, source.height)) return null;
  const drawable = await toDrawable(source);
  const scratch: HTMLCanvasElement[] = [];
  try {
    let current: CanvasImageSource = drawable.draw;
    let currentWidth = drawable.width;
    let currentHeight = drawable.height;
    // halve while the next step would still be at least the target size
    while (
      currentWidth / 2 >= target.width &&
      currentHeight / 2 >= target.height &&
      !tooLarge(currentWidth / 2, currentHeight / 2)
    ) {
      const half = newCanvas(Math.round(currentWidth / 2), Math.round(currentHeight / 2));
      scratch.push(half);
      const ctx = half.getContext('2d')!;
      ctx.imageSmoothingQuality = 'high';
      ctx.drawImage(current, 0, 0, half.width, half.height);
      current = half;
      currentWidth = half.width;
      currentHeight = half.height;
    }
    const out = newCanvas(target.width, target.height);
    scratch.push(out);
    const ctx = out.getContext('2d')!;
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, out.width, out.height);
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(current, 0, 0, out.width, out.height);
    const blob = await new Promise<Blob | null>((resolve) => out.toBlob(resolve, 'image/jpeg', quality));
    return blob ? new Uint8Array(await blob.arrayBuffer()) : null;
  } finally {
    drawable.close();
    for (const canvas of scratch) {
      canvas.width = 0;
      canvas.height = 0;
    }
  }
};
