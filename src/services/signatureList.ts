/** Where saved signatures live, where that is not the web view's storage. */
export interface SignatureStore {
  load(): Promise<string[]>;
  save(signatures: string[]): Promise<void>;
}

export interface SignatureList {
  load(): Promise<string[]>;
  /** Saves what `make` turns the list into, and answers with it. */
  change(make: (current: string[]) => string[]): Promise<string[]>;
}

const lists = new WeakMap<SignatureStore, SignatureList>();

/**
 * The list of a store, one for all who show it. Changes follow one another, and nothing is written before the list was
 * read: a change to a list that only looks empty would remove what is kept.
 */
export function signatureList(store: SignatureStore): SignatureList {
  const known = lists.get(store);
  if (known) return known;
  let current: string[] | null = null;
  let turn: Promise<unknown> = Promise.resolve();
  const inTurn = <T>(job: () => Promise<T>): Promise<T> => {
    const done = turn.then(job);
    turn = done.catch(() => {}); // whoever asked hears of it, the next one still gets a turn
    return done;
  };
  const read = async () => (current ??= await store.load());
  const list: SignatureList = {
    load: () => inTurn(read),
    change: (make) =>
      inTurn(async () => {
        const next = make(await read());
        await store.save(next);
        current = next;
        return next;
      }),
  };
  lists.set(store, list);
  return list;
}
