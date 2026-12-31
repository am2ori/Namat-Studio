/**
 * Phones: saved signatures live in the app's own files (`MobileShell.keep`), because the system may empty the web
 * view's storage. Those already in the web view's storage are moved over once, and removed there only after they were
 * written. Each has a key of its own: one kept text holds at most 1 MB.
 */
import type { SignatureStore } from '../hooks/useSignature';
import type { MobileShell } from '../platform/types';

export const SIGNATURE_KEYS = [0, 1, 2, 3].map((i) => `signature.${i}`);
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

export function signatureStore(shell: Pick<MobileShell, 'keep' | 'kept'>): SignatureStore {
  const save = async (signatures: string[]) => {
    for (const [i, key] of SIGNATURE_KEYS.entries()) await shell.keep(key, signatures[i] ?? null);
  };
  return {
    save,
    load: async () => {
      const kept: string[] = [];
      for (const key of SIGNATURE_KEYS) {
        const value = await shell.kept(key);
        if (value) kept.push(value);
      }
      const old = inWebStorage();
      if (old.length === 0) return kept;
      const all = [...new Set([...kept, ...old])].slice(0, SIGNATURE_KEYS.length);
      await save(all);
      for (const key of WEB_KEYS) localStorage.removeItem(key);
      return all;
    },
  };
}
