// Apart from compressPdf, which is only loaded when a file is compressed: these are needed from the start.

/** `2.4 MB` / `850 KB`, with the Arabic digits left as Latin ones so the unit never jumps in RTL text. */
export function formatFileSize(bytes: number): string {
  if (bytes >= 1024 * 1024) {
    const mb = bytes / (1024 * 1024);
    return `${mb < 10 ? mb.toFixed(1) : Math.round(mb)} MB`;
  }
  return `${Math.max(1, Math.round(bytes / 1024))} KB`;
}

/** How much smaller, in whole percent (0 when it did not get smaller). */
export function percentSaved(before: number, after: number): number {
  if (before <= 0 || after >= before) return 0;
  return Math.round(((before - after) / before) * 100);
}
