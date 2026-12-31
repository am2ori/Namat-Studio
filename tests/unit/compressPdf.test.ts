import { describe, expect, it } from 'vitest';
import {
  PDFDocument,
  PDFName,
  PDFNumber,
  PDFRawStream,
  concatTransformationMatrix,
  drawObject,
  popGraphicsState,
  pushGraphicsState,
  type PDFRef,
} from 'pdf-lib';
import {
  compressPdfBytes,
  readJpegInfo,
  targetImageSize,
  type ImageSource,
  type Rasterizer,
} from '../../src/services/compressPdf';
import { formatFileSize, percentSaved } from '../../src/services/fileSize';

/** Bytes that do not compress, so a test picture is as big in the file as it is in memory. */
function noise(length: number): Uint8Array {
  const out = new Uint8Array(length);
  let seed = 12345;
  for (let i = 0; i < length; i++) {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    out[i] = seed >>> 24;
  }
  return out;
}

/** A JPEG-looking file: only the headers the tool reads, followed by padding. */
function fakeJpeg(opts: {
  width: number;
  height: number;
  components: number;
  orientation?: number;
}): Uint8Array {
  const parts: number[] = [0xff, 0xd8];
  if (opts.orientation !== undefined) {
    // APP1 "Exif" big-endian TIFF with one entry: Orientation
    const tiff = [
      0x4d,
      0x4d,
      0x00,
      0x2a,
      0,
      0,
      0,
      8,
      0,
      1,
      0x01,
      0x12,
      0,
      3,
      0,
      0,
      0,
      1,
      0,
      opts.orientation,
      0,
      0,
    ];
    const body = [0x45, 0x78, 0x69, 0x66, 0, 0, ...tiff];
    const length = body.length + 2;
    parts.push(0xff, 0xe1, length >> 8, length & 0xff, ...body);
  }
  const sof = [8, opts.height >> 8, opts.height & 0xff, opts.width >> 8, opts.width & 0xff, opts.components];
  for (let c = 0; c < opts.components; c++) sof.push(c + 1, 0x11, 0);
  const sofLength = sof.length + 2;
  parts.push(0xff, 0xc0, sofLength >> 8, sofLength & 0xff, ...sof);
  const head = Uint8Array.from(parts);
  const out = new Uint8Array(head.length + 30_000);
  out.set(head);
  out.set(noise(30_000), head.length);
  return out;
}

interface ImageSpec {
  width: number;
  height: number;
  /** Extra dictionary entries (strings become names, numbers numbers, `true`/`false` booleans). */
  extra?: Record<string, unknown>;
  filter?: 'Flate' | 'DCT';
  data?: Uint8Array;
  components?: number;
}

async function pdfWithImage(spec: ImageSpec): Promise<{ bytes: Uint8Array; ref: PDFRef }> {
  const doc = await PDFDocument.create();
  const page = doc.addPage([300, 300]);
  const components = spec.components ?? 3;
  const entries = {
    Type: 'XObject',
    Subtype: 'Image',
    Width: spec.width,
    Height: spec.height,
    ColorSpace: components === 1 ? 'DeviceGray' : components === 4 ? 'DeviceCMYK' : 'DeviceRGB',
    BitsPerComponent: 8,
    ...spec.extra,
  } as Record<string, never>;
  const data = spec.data ?? noise(spec.width * spec.height * components);
  const stream =
    spec.filter === 'DCT'
      ? doc.context.stream(data, { ...entries, Filter: 'DCTDecode' } as Record<string, never>)
      : doc.context.flateStream(data, entries);
  const ref = doc.context.register(stream);
  page.node.setXObject(PDFName.of('Im1'), ref);
  page.pushOperators(
    pushGraphicsState(),
    concatTransformationMatrix(200, 0, 0, 200, 10, 10),
    drawObject('Im1'),
    popGraphicsState()
  );
  return { bytes: await doc.save(), ref };
}

/** Rasteriser stand-in: records what it was asked and answers with a small "JPEG". */
function fakeRasterizer(answer: Uint8Array | null | Error = new Uint8Array(1000).fill(0xab)) {
  const calls: { source: ImageSource; target: { width: number; height: number }; quality: number }[] = [];
  const rasterize: Rasterizer = async (source, target, quality) => {
    calls.push({ source, target, quality });
    if (answer instanceof Error) throw answer;
    return answer;
  };
  return { rasterize, calls };
}

async function onlyImage(bytes: Uint8Array): Promise<PDFRawStream> {
  const doc = await PDFDocument.load(bytes);
  const images: PDFRawStream[] = [];
  for (const [, object] of doc.context.enumerateIndirectObjects()) {
    if (object instanceof PDFRawStream && object.dict.lookup(PDFName.of('Subtype')) === PDFName.of('Image')) {
      images.push(object);
    }
  }
  expect(images).toHaveLength(1);
  return images[0];
}

describe('compressPdfBytes', () => {
  it('replaces a large picture by the lighter JPEG, scaled down with its shape kept', async () => {
    const { bytes } = await pdfWithImage({ width: 3000, height: 40 });
    const { rasterize, calls } = fakeRasterizer();
    const result = await compressPdfBytes(bytes, 'small', rasterize);

    expect(calls).toHaveLength(1);
    expect(calls[0].source.kind).toBe('raw');
    expect(calls[0].target).toEqual({ width: 1100, height: 15 }); // longest side 1100, shape kept
    expect(calls[0].quality).toBe(0.55);
    expect(result.imagesFound).toBe(1);
    expect(result.imagesShrunk).toBe(1);
    expect(result.after).toBeLessThan(result.before / 10);
    expect(result.before).toBe(bytes.length);

    const image = await onlyImage(result.bytes);
    const get = (key: string) => image.dict.lookup(PDFName.of(key));
    expect(get('Filter')).toBe(PDFName.of('DCTDecode'));
    expect(get('ColorSpace')).toBe(PDFName.of('DeviceRGB'));
    expect((get('Width') as PDFNumber).asNumber()).toBe(1100);
    expect((get('Height') as PDFNumber).asNumber()).toBe(15);
    expect(get('DecodeParms')).toBeUndefined();
    expect(image.contents).toHaveLength(1000);
    // still a PDF with the same page
    expect((await PDFDocument.load(result.bytes)).getPageCount()).toBe(1);
  });

  it('does not enlarge: a picture already smaller than the limit keeps its size', async () => {
    const { bytes } = await pdfWithImage({ width: 200, height: 150 });
    const { rasterize, calls } = fakeRasterizer();
    await compressPdfBytes(bytes, 'balanced', rasterize);
    expect(calls[0].target).toEqual({ width: 200, height: 150 });
    expect(calls[0].quality).toBe(0.72);
  });

  it('hands grey pictures over as grey samples', async () => {
    const { bytes } = await pdfWithImage({ width: 200, height: 150, components: 1 });
    const { rasterize, calls } = fakeRasterizer();
    const result = await compressPdfBytes(bytes, 'high', rasterize);
    expect(calls[0].source).toMatchObject({ kind: 'raw', components: 1, width: 200, height: 150 });
    expect(result.imagesShrunk).toBe(1);
  });

  it('hands JPEG pictures over as the original file', async () => {
    const jpeg = fakeJpeg({ width: 400, height: 300, components: 3 });
    const { bytes } = await pdfWithImage({ width: 400, height: 300, filter: 'DCT', data: jpeg });
    const { rasterize, calls } = fakeRasterizer();
    const result = await compressPdfBytes(bytes, 'balanced', rasterize);
    expect(calls[0].source.kind).toBe('jpeg');
    expect(result.imagesShrunk).toBe(1);
  });

  it.each([
    ['a stencil mask', { width: 200, height: 150, extra: { ImageMask: true, BitsPerComponent: 1 } }],
    ['16 bits per channel', { width: 200, height: 150, extra: { BitsPerComponent: 16 } }],
    ['an inverted range', { width: 200, height: 150, extra: { Decode: [1, 0, 1, 0, 1, 0] } }],
    ['CMYK colours', { width: 200, height: 150, components: 4 }],
    ['a picture too small to matter', { width: 40, height: 30 }],
  ] as [string, ImageSpec][])('leaves %s alone', async (_name, spec) => {
    const { bytes } = await pdfWithImage(spec);
    const { rasterize, calls } = fakeRasterizer();
    const result = await compressPdfBytes(bytes, 'small', rasterize);
    expect(calls).toHaveLength(0);
    expect(result.imagesFound).toBe(0);
    expect(result.bytes).toBe(bytes); // the very same file, not re-written
  });

  it('leaves a picture that needs a soft mask (transparency) alone, but may still lighten the mask itself', async () => {
    const doc = await PDFDocument.create();
    const page = doc.addPage([300, 300]);
    const picture = (extra: Record<string, unknown>, components: number) =>
      doc.context.flateStream(noise(200 * 150 * components), {
        Type: 'XObject',
        Subtype: 'Image',
        Width: 200,
        Height: 150,
        ColorSpace: components === 1 ? 'DeviceGray' : 'DeviceRGB',
        BitsPerComponent: 8,
        ...extra,
      } as Record<string, never>);
    const mask = doc.context.register(picture({}, 1));
    const base = doc.context.register(picture({ SMask: mask }, 3));
    page.node.setXObject(PDFName.of('Im1'), base);
    const bytes = await doc.save();

    const { rasterize, calls } = fakeRasterizer();
    const result = await compressPdfBytes(bytes, 'small', rasterize);
    // only the grey mask was offered; the colour picture that depends on it was not
    expect(calls).toHaveLength(1);
    expect(calls[0].source).toMatchObject({ kind: 'raw', components: 1 });
    expect(result.imagesFound).toBe(1);
  });

  it('skips JPEGs that browsers and PDF viewers would draw differently or cannot decode', async () => {
    const cases = [
      fakeJpeg({ width: 400, height: 300, components: 3, orientation: 6 }), // rotated by EXIF
      fakeJpeg({ width: 400, height: 300, components: 4 }), // CMYK
      fakeJpeg({ width: 500, height: 300, components: 3 }), // header disagrees with the dictionary
    ];
    for (const data of cases) {
      // the dictionary says "colour picture, 400 x 300" in all three cases
      const { bytes } = await pdfWithImage({ width: 400, height: 300, filter: 'DCT', data });
      const { rasterize, calls } = fakeRasterizer();
      const result = await compressPdfBytes(bytes, 'balanced', rasterize);
      expect(calls).toHaveLength(0);
      expect(result.bytes).toBe(bytes);
    }
  });

  it('keeps the original picture when the new one is not clearly smaller, is missing, or fails', async () => {
    const { bytes } = await pdfWithImage({ width: 200, height: 150 }); // ~90 KB of data
    for (const answer of [
      new Uint8Array(200_000).fill(1), // bigger
      new Uint8Array(85_000).fill(1), // smaller, but by less than 10 %
      new Uint8Array(0), // empty
      null, // could not
      new Error('decode failed'), // threw
    ]) {
      const { rasterize, calls } = fakeRasterizer(answer);
      const result = await compressPdfBytes(bytes, 'balanced', rasterize);
      expect(calls).toHaveLength(1);
      expect(result.imagesFound).toBe(1);
      expect(result.imagesShrunk).toBe(0);
      expect(result.bytes).toBe(bytes);
      expect(result.after).toBe(result.before);
    }
  });

  it('reports progress from 0 to the number of pictures', async () => {
    const { bytes } = await pdfWithImage({ width: 200, height: 150 });
    const seen: [number, number][] = [];
    await compressPdfBytes(bytes, 'balanced', fakeRasterizer().rasterize, (done, total) =>
      seen.push([done, total])
    );
    expect(seen[0]).toEqual([0, 1]);
    expect(seen[seen.length - 1]).toEqual([1, 1]);
  });

  it('a file without pictures comes back untouched', async () => {
    const doc = await PDFDocument.create();
    doc.addPage([200, 200]);
    const bytes = await doc.save();
    const result = await compressPdfBytes(bytes, 'small', fakeRasterizer().rasterize);
    expect(result).toMatchObject({
      imagesFound: 0,
      imagesShrunk: 0,
      before: bytes.length,
      after: bytes.length,
    });
    expect(result.bytes).toBe(bytes);
  });
});

describe('readJpegInfo', () => {
  it('reads size, channels and precision', () => {
    expect(readJpegInfo(fakeJpeg({ width: 640, height: 480, components: 3 }))).toEqual({
      width: 640,
      height: 480,
      components: 3,
      precision: 8,
      orientation: 1,
    });
    expect(readJpegInfo(fakeJpeg({ width: 10, height: 20, components: 1 }))?.components).toBe(1);
    expect(readJpegInfo(fakeJpeg({ width: 10, height: 20, components: 4 }))?.components).toBe(4);
  });

  it('reads the EXIF orientation (both byte orders)', () => {
    expect(readJpegInfo(fakeJpeg({ width: 8, height: 8, components: 3, orientation: 6 }))?.orientation).toBe(
      6
    );
    expect(readJpegInfo(fakeJpeg({ width: 8, height: 8, components: 3, orientation: 1 }))?.orientation).toBe(
      1
    );
    // little-endian ("II") variant of the same entry
    const little = fakeJpeg({ width: 8, height: 8, components: 3, orientation: 8 });
    const tiffAt = little.indexOf(0x4d); // "MM"
    const patched = Uint8Array.from(little);
    patched.set([0x49, 0x49, 0x2a, 0, 8, 0, 0, 0, 1, 0, 0x12, 0x01, 3, 0, 1, 0, 0, 0, 8, 0, 0, 0], tiffAt);
    expect(readJpegInfo(patched)?.orientation).toBe(8);
  });

  it('answers null for anything that is not a readable JPEG', () => {
    expect(readJpegInfo(new Uint8Array())).toBeNull();
    expect(readJpegInfo(new Uint8Array([1, 2, 3, 4, 5, 6]))).toBeNull();
    expect(readJpegInfo(new Uint8Array([0xff, 0xd8, 0xff, 0xd9]))).toBeNull();
    const truncated = fakeJpeg({ width: 8, height: 8, components: 3 }).slice(0, 8);
    expect(readJpegInfo(truncated)).toBeNull();
  });
});

describe('sizes', () => {
  it('scales the longest side down to the limit and never up', () => {
    expect(targetImageSize(3000, 2000, 1500)).toEqual({ width: 1500, height: 1000 });
    expect(targetImageSize(2000, 3000, 1500)).toEqual({ width: 1000, height: 1500 });
    expect(targetImageSize(800, 600, 1500)).toEqual({ width: 800, height: 600 });
    expect(targetImageSize(10000, 1, 1100)).toEqual({ width: 1100, height: 1 });
  });

  it('writes sizes and percentages people can read', () => {
    expect(formatFileSize(500)).toBe('1 KB');
    expect(formatFileSize(850 * 1024)).toBe('850 KB');
    expect(formatFileSize(2.4 * 1024 * 1024)).toBe('2.4 MB');
    expect(formatFileSize(48 * 1024 * 1024)).toBe('48 MB');
    expect(percentSaved(1000, 250)).toBe(75);
    expect(percentSaved(1000, 1000)).toBe(0);
    expect(percentSaved(1000, 1200)).toBe(0);
    expect(percentSaved(0, 0)).toBe(0);
  });
});
