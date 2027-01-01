/**
 * Phones: the size from which writing a whole file anew may fail on this device. Reading has no limit. The figures are
 * from measured saves (Android emulators and an iPhone simulator), set lower than what passed there, since a real phone
 * has other apps beside ours.
 */
const GB = 1024 ** 3;
const MB = 1024 ** 2;

/** `memory` is what the system says the device has, in bytes; it says a little less than the number on the box. */
export function largeFileLimit(memory: number | null): number {
  if (!memory) return 150 * MB;
  const gigabytes = Math.round(memory / GB);
  if (gigabytes <= 2) return 100 * MB;
  if (gigabytes === 3) return 200 * MB;
  return (gigabytes < 6 ? 300 : 500) * MB;
}
