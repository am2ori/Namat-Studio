import { readContent, type PdfContent } from './pdfContent';

/**
 * A short identity for a PDF's bytes, so two different files that happen to have the same name
 * (`document.pdf`, `scan.pdf`...) get separate entries in "Recent files" instead of overwriting each other,
 * while opening the very same file again finds its existing entry.
 */

const toHex = (buf: ArrayBuffer): string =>
  Array.from(new Uint8Array(buf), (b) => b.toString(16).padStart(2, '0')).join('');

/** FNV-1a over up to ~2 MB sampled across the file: only used where `crypto.subtle` is unavailable. */
function sampledHash(bytes: Uint8Array): string {
  const SAMPLE = 4096;
  const chunks = 512;
  let h = 0x811c9dc5;
  const feed = (from: number, to: number) => {
    for (let i = from; i < to; i++) {
      h ^= bytes[i];
      h = Math.imul(h, 0x01000193) >>> 0;
    }
  };
  if (bytes.length <= SAMPLE * 2) {
    feed(0, bytes.length);
  } else {
    const stride = Math.floor((bytes.length - SAMPLE) / chunks) || 1;
    feed(0, SAMPLE);
    for (let c = 1; c < chunks; c++) feed(c * stride, Math.min(bytes.length, c * stride + 64));
    feed(bytes.length - SAMPLE, bytes.length);
  }
  return h.toString(16).padStart(8, '0');
}

/** `<size>-<hash>`: SHA-256 (first 12 hex chars) of the whole file, or a sampled hash without Web Crypto. */
export async function fingerprintBytes(bytes: PdfContent): Promise<string> {
  // The native side made the hash while it copied: the same form, without reading the file.
  if (__MOBILE__ && 'sha256' in bytes) return `${bytes.byteLength}-${bytes.sha256.slice(0, 12)}`;
  if (!(bytes instanceof Uint8Array)) return fingerprintBytes(await readContent(bytes));
  const subtle = typeof crypto !== 'undefined' ? crypto.subtle : undefined;
  if (subtle) {
    try {
      const digest = await subtle.digest('SHA-256', bytes as unknown as BufferSource);
      return `${bytes.length}-${toHex(digest).slice(0, 12)}`;
    } catch {
      // fall through to the sampled hash
    }
  }
  return `${bytes.length}-${sampledHash(bytes)}`;
}

/**
 * The key of a file in the Recent files list: its path on disk when the desktop host knows it (unique
 * already), otherwise its name plus a fingerprint of its bytes.
 */
export async function makeRecentFileId(opts: {
  desktopFilePath?: string;
  fileName: string;
  bytes: PdfContent;
}): Promise<string> {
  if (opts.desktopFilePath) return opts.desktopFilePath;
  return `file_${opts.fileName}_${await fingerprintBytes(opts.bytes)}`;
}
