import { setTimeout as sleep } from 'node:timers/promises';

/** Waits until `probe` gives something, and says what was missing when it never does. */
export async function until(what, seconds, probe) {
  const end = Date.now() + seconds * 1000;
  let last;
  do {
    try {
      const value = await probe();
      if (value) return value;
      last = undefined;
    } catch (error) {
      last = error;
    }
    await sleep(200);
  } while (Date.now() < end);
  throw new Error(`waited ${seconds}s for ${what}${last ? ` (${last.message})` : ''}`);
}
