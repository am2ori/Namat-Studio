// What the tests of this folder share: a saved file on disk, for the tools that are not ours to judge it.
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

export function onDisk(bytes: Buffer, name = 'file.pdf') {
  const file = join(mkdtempSync(join(tmpdir(), 'namat-try-')), name);
  writeFileSync(file, bytes);
  return file;
}
