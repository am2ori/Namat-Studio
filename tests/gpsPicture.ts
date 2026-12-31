/**
 * A photo as a phone takes it, for tests: a JPEG that says where it was taken (GPS), by what, and that it is to be shown
 * turned by a quarter. `SECRET` stands in its description, so that a test can look for it.
 */
export const SECRET = 'SECRET-PLACE';

function exifSegment(): Buffer {
  const tiff = Buffer.alloc(200);
  tiff.write('II', 0, 'latin1');
  tiff.writeUInt16LE(42, 2);
  tiff.writeUInt32LE(8, 4);
  const entry = (at: number, tag: number, type: number, count: number, value: number) => {
    tiff.writeUInt16LE(tag, at);
    tiff.writeUInt16LE(type, at + 2);
    tiff.writeUInt32LE(count, at + 4);
    tiff.writeUInt32LE(value, at + 8);
  };
  // IFD0: description, orientation (6: turn a quarter clockwise), where the GPS directory is
  tiff.writeUInt16LE(3, 8);
  entry(10, 0x010e, 2, SECRET.length + 1, 100);
  entry(22, 0x0112, 3, 1, 6);
  entry(34, 0x8825, 4, 1, 60);
  // GPS: north, 24 degrees
  tiff.writeUInt16LE(2, 60);
  entry(62, 1, 2, 2, 'N'.charCodeAt(0));
  entry(74, 2, 5, 3, 130);
  tiff.write(`${SECRET}\0`, 100, 'latin1');
  [24, 1, 43, 1, 0, 1].forEach((n, i) => tiff.writeUInt32LE(n, 130 + i * 4));
  const body = Buffer.concat([Buffer.from('Exif\0\0', 'latin1'), tiff]);
  const head = Buffer.from([0xff, 0xe1, 0, 0]);
  head.writeUInt16BE(body.length + 2, 2);
  return Buffer.concat([head, body]);
}

/** Puts the photo's information into a plain JPEG. */
export const withGps = (jpeg: Buffer): Buffer =>
  Buffer.concat([jpeg.subarray(0, 2), exifSegment(), jpeg.subarray(2)]);
