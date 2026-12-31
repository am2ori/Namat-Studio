import { describe, expect, it } from 'vitest';
import { LONGEST_SIDE, needsCleaning, plainDataUrl } from '../../src/services/cleanPicture';
import { withGps } from '../gpsPicture';

const segment = (marker: number, body: number[]) => [0xff, marker, 0, body.length + 2, ...body];
const jpeg = (width: number, height: number, ...extra: number[][]) =>
  Buffer.from([
    0xff,
    0xd8,
    ...segment(0xe0, [0x4a, 0x46, 0x49, 0x46, 0]),
    ...extra.flat(),
    ...segment(0xc0, [8, height >> 8, height & 255, width >> 8, width & 255, 1, 1, 0x11, 0]),
    ...segment(0xda, [1, 1, 0, 0, 63, 0]),
    0xff,
    0xd9,
  ]);
const png = (...chunks: string[]) =>
  Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 13, 10, 26, 10]),
    ...chunks.map((type) => {
      const length = type === 'IHDR' ? 13 : 0;
      const chunk = Buffer.alloc(12 + length);
      chunk.writeUInt32BE(length, 0);
      chunk.write(type, 4, 'latin1');
      if (type === 'IHDR') {
        chunk.writeUInt32BE(10, 8);
        chunk.writeUInt32BE(10, 12);
      }
      return chunk;
    }),
  ]);
const url = (bytes: Buffer, type = 'jpeg') => `data:image/${type};base64,${bytes.toString('base64')}`;

describe('needsCleaning', () => {
  it('leaves a JPEG that holds only its picture', () => {
    expect(needsCleaning(url(jpeg(100, 50)))).toBe(false);
  });
  it('wants a JPEG with camera information, a comment or XMP drawn anew', () => {
    expect(needsCleaning(url(withGps(jpeg(100, 50))))).toBe(true);
    expect(needsCleaning(url(jpeg(100, 50, segment(0xfe, [65]))))).toBe(true);
    expect(needsCleaning(url(jpeg(100, 50, segment(0xed, [65]))))).toBe(true);
  });
  it('wants a picture that is larger than a page needs drawn anew', () => {
    expect(needsCleaning(url(jpeg(LONGEST_SIDE + 1, 50)))).toBe(true);
    expect(needsCleaning(url(jpeg(LONGEST_SIDE, 50)))).toBe(false);
  });
  it('leaves a plain PNG and wants one with text or EXIF drawn anew', () => {
    expect(needsCleaning(url(png('IHDR', 'IDAT', 'IEND'), 'png'))).toBe(false);
    expect(needsCleaning(url(png('IHDR', 'eXIf', 'IDAT', 'IEND'), 'png'))).toBe(true);
    expect(needsCleaning(url(png('IHDR', 'tEXt', 'IDAT', 'IEND'), 'png'))).toBe(true);
  });
  it('wants anything it does not know drawn anew', () => {
    expect(needsCleaning('data:image/webp;base64,UklGRg==')).toBe(true);
    expect(needsCleaning('data:image/svg+xml;base64,PHN2Zz4=')).toBe(true);
    expect(needsCleaning(url(Buffer.from('not a picture')))).toBe(true);
  });
});

const bytesOf = (dataUrl: string) => Buffer.from(dataUrl.split(',')[1], 'base64');
const ascii = (text: string) => [...Buffer.from(text, 'latin1')];

describe('what a canvas of WebKit writes, and what a phone adds', () => {
  const plain = jpeg(100, 50);

  it('takes an EXIF block out of a JPEG and leaves the picture as it was', () => {
    const webkit = jpeg(100, 50, segment(0xe1, ascii('Exif\0\0colour space and size')));
    expect(needsCleaning(url(webkit))).toBe(true);
    expect(bytesOf(plainDataUrl(url(webkit)))).toEqual(plain);
    expect(needsCleaning(plainDataUrl(url(webkit)))).toBe(false);
  });

  it('takes an eXIf chunk out of a PNG', () => {
    const webkit = url(png('IHDR', 'eXIf', 'IDAT', 'IEND'), 'png');
    expect(bytesOf(plainDataUrl(webkit))).toEqual(png('IHDR', 'IDAT', 'IEND'));
  });

  it('allows APP2 for a colour profile only', () => {
    expect(needsCleaning(url(jpeg(100, 50, segment(0xe2, ascii('ICC_PROFILE\0\x01\x01')))))).toBe(false);
    const further = url(jpeg(100, 50, segment(0xe2, ascii('MPF\0 a second picture'))));
    expect(needsCleaning(further)).toBe(true);
    expect(bytesOf(plainDataUrl(further))).toEqual(plain);
  });

  it('lets nothing follow the end of the picture', () => {
    for (const [type, bytes] of [
      ['jpeg', plain],
      ['png', png('IHDR', 'IDAT', 'IEND')],
    ] as const) {
      const more = url(Buffer.concat([bytes, withGps(plain)]), type);
      expect(needsCleaning(more), type).toBe(true);
      expect(bytesOf(plainDataUrl(more)), type).toEqual(bytes);
    }
  });

  it('leaves what it cannot take apart', () => {
    expect(plainDataUrl('data:image/svg+xml;base64,PHN2Zz4=')).toBe('data:image/svg+xml;base64,PHN2Zz4=');
  });
});
