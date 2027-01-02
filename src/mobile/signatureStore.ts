/**
 * Phones: saved signatures live in the app's own files (`MobileShell.keep`), because the system may empty the web
 * view's storage. Those already in the web view's storage are moved over once, and removed there only after they were
 * written.
 *
 * One kept text holds at most 1 MB, so each signature has a key of its own, and one more holds their order. A key does
 * not change while its signature is kept: the new ones are written first, then the order, then what left it is removed.
 * Wherever the app ends in between, the order still names signatures that are there; one written and not yet named, or
 * let go of and not yet removed, is removed at the next reading: a signature nobody can see is not left on the device.
 */
import type { MobileShell } from '../platform/types';
import { cleanPicture, SIGNATURE_PICTURE } from '../services/cleanPicture';
import type { SignatureStore } from '../services/signatureList';

export const ORDER_KEY = 'signature.order';
/** Twice what is kept, so that new ones never need the place of one that the order still names. */
export const SIGNATURE_KEYS = [0, 1, 2, 3, 4, 5, 6, 7].map((i) => `signature.${i}`);
const MOST = 4;
const WEB_KEYS = ['namat_saved_signatures', 'uts_pdf_saved_signatures'];

function inWebStorage(): string[] {
  return WEB_KEYS.flatMap((key) => {
    try {
      const list: unknown = JSON.parse(localStorage.getItem(key) ?? '[]');
      return Array.isArray(list) ? list.filter((s): s is string => typeof s === 'string') : [];
    } catch {
      return [];
    }
  });
}

/** Small enough to be kept; null when it cannot be made so. */
async function fitted(signature: string): Promise<string | null> {
  if (signature.length <= SIGNATURE_PICTURE.maxLength) return signature;
  try {
    return await cleanPicture(signature, SIGNATURE_PICTURE);
  } catch (err) {
    console.warn('Could not make a signature smaller:', err);
    return null;
  }
}

export function signatureStore(shell: Pick<MobileShell, 'keep' | 'kept'>): SignatureStore {
  /** Which key holds which signature, as the order on the device says. */
  let keys = new Map<string, string>();

  const read = async () => {
    const order: unknown = JSON.parse((await shell.kept(ORDER_KEY)) ?? '[]');
    const found = new Map<string, string>();
    for (const key of Array.isArray(order) ? order : []) {
      const value = SIGNATURE_KEYS.includes(key) ? await shell.kept(key) : null;
      if (value) found.set(value, key);
    }
    keys = found;
    const named = new Set(found.values());
    for (const key of SIGNATURE_KEYS) {
      if (!named.has(key) && (await shell.kept(key)) !== null) await shell.keep(key, null);
    }
    return [...found.keys()];
  };

  const save = async (signatures: string[]) => {
    const next = new Map<string, string>();
    const taken = new Set(keys.values());
    for (const signature of signatures) {
      let key = keys.get(signature);
      if (!key) {
        key = SIGNATURE_KEYS.find((k) => !taken.has(k))!;
        taken.add(key);
        await shell.keep(key, signature);
      }
      next.set(signature, key);
    }
    await shell.keep(ORDER_KEY, JSON.stringify([...next.values()]));
    const gone = [...keys.values()].filter((key) => ![...next.values()].includes(key));
    keys = next;
    for (const key of gone) await shell.keep(key, null);
  };

  return {
    save,
    load: async () => {
      const kept = await read();
      const old = inWebStorage();
      if (old.length === 0) return kept;
      const moved = await Promise.all(old.map(fitted));
      const all = [...new Set([...kept, ...moved.filter((s) => s !== null)])].slice(0, MOST);
      await save(all);
      // One that could not be made small enough stays where it is.
      if (!moved.includes(null)) for (const key of WEB_KEYS) localStorage.removeItem(key);
      return all;
    },
  };
}
