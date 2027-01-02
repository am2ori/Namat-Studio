/**
 * Phones: a document that stays in the app's own storage and is read from there in parts, so that no page holds all of
 * it. A copy never changes. It is let go of when nothing stands on it any more (`releaseUnused`).
 */

export interface NativeContent {
  /** Where the copy is read, whole or with `Range`. */
  readonly url: string;
  readonly byteLength: number;
  /** Of the whole content, in hex. */
  readonly sha256: string;
  release(): Promise<void>;
}

/** The same form as `fingerprintBytes` gives, from the hash the native side made. */
export const fingerprintOfCopy = (copy: { byteLength?: number; size?: number; sha256: string }) =>
  `${copy.byteLength ?? copy.size}-${copy.sha256.slice(0, 12)}`;

export const isNativeContent = (content: object): content is NativeContent => 'url' in content;

/** Bytes `from` up to, not including, `to`. Rejects when the copy cannot give them. */
export async function readPart(url: string, from: number, to: number): Promise<Uint8Array> {
  const response = await fetch(url, { headers: { Range: `bytes=${from}-${to - 1}` } });
  // A whole file as the answer to a request for a part is a fault of the app, not data.
  if (response.status !== 206) throw new Error(`Could not read a part of a copy (${response.status})`);
  // Android answers with everything from `from` to the end of the file. Only the part is taken in; reading the whole
  // answer would load the file again for every part.
  const part = new Uint8Array(to - from);
  const reader = response.body!.getReader();
  let filled = 0;
  while (filled < part.length) {
    const { value, done } = await reader.read();
    if (done) throw new Error('A part of a copy arrived short');
    const wanted = value.subarray(0, part.length - filled);
    part.set(wanted, filled);
    filled += wanted.length;
  }
  void reader.cancel().catch(() => {});
  return part;
}

export async function readWhole({ url, byteLength }: NativeContent): Promise<Uint8Array> {
  const response = await fetch(url);
  if (!response.ok) throw new Error(`Could not read a copy (${response.status})`);
  const bytes = new Uint8Array(await response.arrayBuffer());
  if (bytes.length !== byteLength) throw new Error(`A copy has ${bytes.length} of ${byteLength} bytes`);
  return bytes;
}

/** Copies that a document on the screen has stood on. */
const adopted = new Set<NativeContent>();
export const adoptCopy = (content: NativeContent) => void adopted.add(content);

/** Lets go of the copies that had a document and have none any more. */
export function releaseUnused(inUse: Set<object>): void {
  for (const content of adopted) {
    if (inUse.has(content)) continue;
    adopted.delete(content);
    void content.release();
  }
}

/** A copy that was handed over and became no document: opened already, locked and left, or broken. */
export function releaseIfNeverUsed(content: NativeContent): void {
  if (!adopted.has(content)) void content.release();
}
