/**
 * Brings pages of one document into another, with what belongs to them: layers and which are off, links, bookmarks,
 * page labels, form fields and, for a whole file, its attachments. One copier takes pages and everything else, so
 * that each object arrives once and a link leads to the page that is there, not to a hidden copy of it.
 *
 * Nothing of a page that stays behind may come along: its place is taken by "null" before anything is copied.
 * `src` is changed on the way and must be thrown away afterwards.
 */
import type { PDFArray, PDFDict, PDFDocument, PDFName, PDFObject, PDFObjectCopier, PDFRef } from 'pdf-lib';
import { NAMAT_EDITS_FILENAME } from './editsMarker';

type Lib = typeof import('pdf-lib');

export interface Carried {
  /** Fields of the added file that had a name the document already used: their old full name and the new one. */
  renamed: Map<string, string>;
}

/** Hostile files can nest and loop. */
const MAX_DEPTH = 32;

export function carryPages(
  lib: Lib,
  dest: PDFDocument,
  src: PDFDocument,
  indices: number[],
  { attachments }: { attachments: boolean }
): Carried {
  const { PDFName, PDFDict, PDFArray, PDFRef, PDFString, PDFHexString, PDFNumber, PDFNull } = lib;
  const N = (name: string) => PDFName.of(name);
  const from = src.context;
  const to = dest.context;
  const srcPages = src.getPages();
  const before = dest.getPageCount();

  // A file can hold anything anywhere. What is not of the expected kind counts as not there: nothing is thrown.
  type Context = typeof from;
  const found = <T>(context: Context, object: PDFObject | undefined, kind: unknown): T | undefined => {
    const value: unknown = context.lookup(object);
    return value instanceof (kind as abstract new () => object) ? (value as T) : undefined;
  };
  const dictIn = (context: Context, object: PDFObject | undefined) =>
    found<PDFDict>(context, object, PDFDict);
  const listIn = (context: Context, object: PDFObject | undefined) =>
    found<PDFArray>(context, object, PDFArray);
  const numberIn = (context: Context, object: PDFObject | undefined) =>
    found<{ asNumber(): number }>(context, object, PDFNumber)?.asNumber();
  const dictOf = (object: PDFObject | undefined) => dictIn(from, object);
  const arrayOf = (object: PDFObject | undefined) => listIn(from, object);
  const textOf = (object: PDFObject | undefined): string | undefined => {
    const value = from.lookup(object);
    return value instanceof PDFString || value instanceof PDFHexString || value instanceof PDFName
      ? value.decodeText()
      : undefined;
  };

  const keptPages = new Set(indices.map((i) => srcPages[i].ref));
  const annotsOf = (index: number) => arrayOf(srcPages[index].node.get(N('Annots')))?.asArray() ?? [];
  const keptAnnots = new Set(indices.flatMap((i) => annotsOf(i)));

  /** Entries of a name tree or a number tree, in order. */
  const treeEntries = (root: PDFDict | undefined, leaf: 'Names' | 'Nums'): [PDFObject, PDFObject][] => {
    const entries: [PDFObject, PDFObject][] = [];
    const walk = (node: PDFDict | undefined, depth: number) => {
      if (!node || depth > MAX_DEPTH) return;
      const list = arrayOf(node.get(N(leaf)));
      for (let i = 0; list && i + 1 < list.size(); i += 2) entries.push([list.get(i), list.get(i + 1)]);
      for (const kid of arrayOf(node.get(N('Kids')))?.asArray() ?? []) walk(dictOf(kid), depth + 1);
    };
    walk(root, 0);
    return entries;
  };

  // --- Destinations: by name they would be lost, or mixed up with names of the other file. -------------------------
  const srcNames = dictOf(src.catalog.get(N('Names')));
  const named = new Map<string, PDFObject>();
  for (const [key, value] of dictOf(src.catalog.get(N('Dests')))?.entries() ?? [])
    named.set(key.decodeText(), value);
  for (const [key, value] of treeEntries(dictOf(srcNames?.get(N('Dests'))), 'Names')) {
    const name = textOf(key);
    if (name !== undefined) named.set(name, value);
  }

  /** A destination written out, if it leads to a page that comes along. */
  const destination = (object: PDFObject | undefined): PDFArray | undefined => {
    const name = textOf(object);
    let value = from.lookup(name === undefined ? object : named.get(name));
    if (value instanceof PDFDict) value = from.lookup(value.get(N('D')));
    if (!(value instanceof PDFArray) || value.size() === 0) return undefined;
    const page = value.get(0);
    return page instanceof PDFRef && keptPages.has(page) ? value : undefined;
  };

  /** Writes out where a "go to" of a link or a button leads, and takes it away if that page stays behind. */
  const settle = (holder: PDFDict, key: PDFName, depth = 0) => {
    const action = dictOf(holder.get(key));
    if (!action || depth > MAX_DEPTH) return;
    const next = action.get(N('Next'));
    if (next) {
      const list = arrayOf(next);
      if (!list) settle(action, N('Next'), depth + 1);
      else for (const step of list.asArray()) settleInside(dictOf(step));
    }
    if (action.get(N('S')) !== N('GoTo')) return;
    const target = destination(action.get(N('D')));
    if (target) action.set(N('D'), target);
    else holder.delete(key);
  };
  const settleInside = (action: PDFDict | undefined) => {
    if (action?.get(N('S')) !== N('GoTo')) return;
    const target = destination(action.get(N('D')));
    if (target) action.set(N('D'), target);
    else action.delete(N('D'));
  };
  const settleAll = (holder: PDFDict) => {
    if (holder.has(N('Dest'))) {
      const target = destination(holder.get(N('Dest')));
      if (target) holder.set(N('Dest'), target);
      else holder.delete(N('Dest'));
    }
    settle(holder, N('A'));
    const more = dictOf(holder.get(N('AA')));
    for (const key of more?.keys() ?? []) settle(more!, key);
  };

  // --- The form: only the fields that have a box on a page that comes along. ---------------------------------------
  const form = dictOf(src.catalog.get(N('AcroForm')));
  const whole = indices.length === srcPages.length && new Set(indices).size === srcPages.length;
  const droppedFields: PDFRef[] = [];
  const nodes: { ref: PDFRef; dict: PDFDict; name: string; root: boolean }[] = [];

  const topOf = (ref: PDFRef): PDFRef => {
    let top = ref;
    for (let depth = 0; depth < MAX_DEPTH; depth++) {
      const parent = dictOf(top)?.get(N('Parent'));
      if (!(parent instanceof PDFRef)) break;
      top = parent;
    }
    return top;
  };
  const listed = (arrayOf(form?.get(N('Fields')))?.asArray() ?? []).filter(
    (x): x is PDFRef => x instanceof PDFRef
  );
  const ofKeptBoxes = [...keptAnnots]
    .filter((x): x is PDFRef => x instanceof PDFRef && dictOf(x)?.get(N('Subtype')) === N('Widget'))
    .map(topOf);
  const seenFields = new Set<PDFRef>();

  /** True if the field stays; its list of kids is cut to those that stay. */
  const prune = (ref: PDFRef, prefix: string, depth: number): boolean => {
    const dict = dictOf(ref);
    if (!dict || depth > MAX_DEPTH || seenFields.has(ref)) return false;
    seenFields.add(ref);
    const partial = textOf(dict.get(N('T')));
    const name = partial === undefined ? prefix : prefix ? `${prefix}.${partial}` : partial;
    const kids = arrayOf(dict.get(N('Kids')));
    let stays: boolean;
    if (kids) {
      const left = kids.asArray().filter((kid) => kid instanceof PDFRef && prune(kid, name, depth + 1));
      stays = left.length > 0;
      if (left.length !== kids.size()) dict.set(N('Kids'), from.obj(left));
    } else {
      stays = whole || keptAnnots.has(ref);
    }
    if (stays) nodes.push({ ref, dict, name, root: depth === 0 });
    else if (!keptAnnots.has(ref)) droppedFields.push(ref);
    return stays;
  };
  const roots = [...new Set([...listed, ...ofKeptBoxes])].filter((ref) => prune(ref, '', 0));

  // --- A name the document already has: the added field gets a new one, and the sums that use it too. -------------
  const destForm = () => dictIn(to, dest.catalog.get(N('AcroForm')));
  const destText = (object: PDFObject | undefined) => {
    const value = to.lookup(object);
    return value instanceof PDFString || value instanceof PDFHexString ? value.decodeText() : undefined;
  };
  const taken = new Set(
    (listIn(to, destForm()?.get(N('Fields')))?.asArray() ?? []).map((ref) =>
      destText(dictIn(to, ref)?.get(N('T')))
    )
  );
  const ownNames = new Set(roots.map((ref) => textOf(dictOf(ref)?.get(N('T')))));
  const renamedRoots = new Map<string, string>();
  for (const ref of roots) {
    const dict = dictOf(ref)!;
    const name = textOf(dict.get(N('T')));
    if (name === undefined || !taken.has(name)) continue;
    let next = renamedRoots.get(name);
    for (let n = 2; next === undefined; n++) {
      const candidate = `${name}_${n}`;
      if (!taken.has(candidate) && !ownNames.has(candidate)) next = candidate;
    }
    renamedRoots.set(name, next);
    dict.set(N('T'), PDFHexString.fromText(next));
  }

  const renamed = new Map<string, string>();
  for (const { name } of nodes) {
    const [root, ...rest] = name.split('.');
    const next = renamedRoots.get(root);
    if (next !== undefined) renamed.set(name, [next, ...rest].join('.'));
  }

  /** What a stream holds; undefined where it is packed in a way that is not read here. */
  const decoded = (stream: PDFObject | undefined): Uint8Array | undefined => {
    if (!(stream instanceof lib.PDFRawStream)) return undefined;
    try {
      return lib.decodePDFRawStream(stream).decode();
    } catch {
      return undefined;
    }
  };
  const scriptOf = (action: PDFDict): string | undefined => {
    const js = from.lookup(action.get(N('JS')));
    if (js instanceof PDFString || js instanceof PDFHexString) return js.decodeText();
    if (!(js instanceof lib.PDFRawStream)) return undefined;
    const bytes = decoded(js);
    if (!bytes) return undefined;
    const wide = bytes[0] === 0xfe && bytes[1] === 0xff;
    return new TextDecoder(wide ? 'utf-16be' : 'latin1').decode(bytes);
  };
  const renameInScripts = (holder: PDFDict | undefined) => {
    for (const key of holder?.keys() ?? []) {
      const action = dictOf(holder!.get(key));
      const script = action && scriptOf(action);
      if (!script) continue;
      // The sums of Acrobat can also name their fields in one text, "a, b".
      const listed = script.replace(
        /(AFSimple_Calculate\s*\(\s*"\w+"\s*,\s*")([^"\\]*)"/g,
        (_, call: string, names: string) =>
          `${call}${names
            .split(/(\s*,\s*)/)
            .map((part) => renamed.get(part) ?? part)
            .join('')}"`
      );
      // A field is named in quotes, in the sums of Acrobat as in `getField`.
      const changed = listed.replace(
        /(["'])((?:\\.|(?!\1)[^\\\n])*)\1/g,
        (literal, quote: string, inside: string) => {
          const next = renamed.get(inside.replace(/\\(.)/g, '$1'));
          return next === undefined ? literal : quote + next.replace(/["'\\]/g, '\\$&') + quote;
        }
      );
      if (changed !== script) action.set(N('JS'), PDFHexString.fromText(changed));
    }
  };
  if (renamed.size > 0) for (const { dict } of nodes) renameInScripts(dictOf(dict.get(N('AA'))));

  // --- Fonts and other means of the form: one name, one thing. ------------------------------------------------------
  const srcDR = dictOf(form?.get(N('DR')));
  const destDR = () => dictIn(to, destForm()?.get(N('DR')));
  const newResourceNames = new Map<string, string>(); // "Font/Helv" → its name here
  const baseFont = (context: Context, object: PDFObject | undefined) =>
    dictIn(context, object)?.get(N('BaseFont'))?.toString();
  for (const [category, value] of srcDR?.entries() ?? []) {
    const theirs = dictOf(value);
    const ours = dictIn(to, destDR()?.get(category));
    for (const [key, entry] of theirs?.entries() ?? []) {
      const mine = ours?.get(key);
      if (!mine) continue;
      const font = baseFont(from, entry);
      if (font !== undefined && font === baseFont(to, mine)) continue;
      let n = 2;
      while (ours!.has(N(`${key.decodeText()}_${n}`)) || theirs!.has(N(`${key.decodeText()}_${n}`))) n++;
      newResourceNames.set(`${category.decodeText()}/${key.decodeText()}`, `${key.decodeText()}_${n}`);
    }
  }
  const ownLook = (dict: PDFDict) => {
    const look = textOf(dict.get(N('DA')));
    if (look === undefined) return;
    const changed = look.replace(/\/([^\s/]+)(?=\s+[\d.]+\s+Tf)/g, (whole, font: string) => {
      const next = newResourceNames.get(`Font/${font}`);
      return next === undefined ? whole : `/${next}`;
    });
    if (changed !== look) dict.set(N('DA'), PDFString.of(changed));
  };
  for (const { dict, root } of nodes) {
    // What the added form says for all its fields, it must now say on each.
    if (root) {
      for (const key of ['DA', 'Q']) {
        const all = form?.get(N(key));
        if (all && !dict.has(N(key))) dict.set(N(key), all);
      }
    }
    ownLook(dict);
  }

  // --- The pages. -------------------------------------------------------------------------------------------------
  for (const index of indices) {
    const node = srcPages[index].node;
    for (const ref of annotsOf(index)) {
      const annot = dictOf(ref);
      if (!annot) continue;
      settleAll(annot);
      annot.delete(N('StructParent')); // its tags stay behind
    }
    const more = dictOf(node.get(N('AA')));
    for (const key of more?.keys() ?? []) settle(more!, key);
    node.delete(N('StructParents'));
    node.delete(N('B'));
  }

  if (!whole) leaveOutResources();

  const copier: PDFObjectCopier = lib.PDFObjectCopier.for(from, to);
  const map = (copier as unknown as { traversedObjects: Map<PDFObject, PDFObject> }).traversedObjects;
  const newRefs = new Map<number, PDFRef>();
  for (const index of indices) if (!newRefs.has(index)) newRefs.set(index, to.nextRef());
  srcPages.forEach((page, index) => map.set(page.ref, newRefs.get(index) ?? PDFNull));
  for (let i = 0; i < srcPages.length; i++)
    if (!keptPages.has(srcPages[i].ref))
      for (const ref of annotsOf(i)) if (ref instanceof PDFRef && !keptAnnots.has(ref)) map.set(ref, PDFNull);
  // The tree the pages hang in would bring all of them.
  for (const page of srcPages) {
    let parent = page.node.get(N('Parent'));
    for (let depth = 0; parent instanceof PDFRef && !map.has(parent) && depth < MAX_DEPTH; depth++) {
      const next = dictOf(parent)?.get(N('Parent'));
      map.set(parent, PDFNull);
      parent = next;
    }
  }
  for (const ref of droppedFields) map.set(ref, PDFNull);

  const added = new Set<number>();
  for (const index of indices) {
    const node = copier.copy(srcPages[index].node) as (typeof srcPages)[number]['node'];
    let ref = newRefs.get(index)!;
    let leaf = node;
    if (added.has(index)) {
      // The same page asked for twice.
      leaf = node.clone(to) as typeof node;
      ref = to.nextRef();
    }
    added.add(index);
    to.assign(ref, leaf);
    dest.addPage(lib.PDFPage.of(leaf, ref, dest));
  }

  const copy = <T extends PDFObject>(object: T): T => copier.copy(object);
  /** Nothing is set for a reference that leads nowhere. */
  const give = (dict: PDFDict, key: string, value: PDFObject | undefined) => {
    if (value) dict.set(N(key), copy(value));
  };

  /** The dictionary under `key`, made if there is none. */
  const dictAt = (holder: PDFDict, key: string, fill: Record<string, string> = {}): PDFDict => {
    let dict = dictIn(to, holder.get(N(key)));
    if (!dict) {
      dict = to.obj(fill) as PDFDict;
      holder.set(N(key), to.register(dict));
    }
    return dict;
  };
  const listAt = (holder: PDFDict, key: string): PDFArray => {
    let list = listIn(to, holder.get(N(key)));
    if (!list) {
      list = to.obj([]) as PDFArray;
      holder.set(N(key), list);
    }
    return list;
  };

  // --- The fields go on the form's own list, so that other programs know them too. ---------------------------------
  if (roots.length > 0) {
    const mine = dictAt(dest.catalog, 'AcroForm');
    const list = listAt(mine, 'Fields');
    for (const ref of roots) list.push(copy(ref));
    const order = (arrayOf(form?.get(N('CO')))?.asArray() ?? []).filter(
      (ref) => ref instanceof PDFRef && nodes.some((node) => node.ref === ref)
    );
    if (order.length > 0) {
      const co = listAt(mine, 'CO');
      for (const ref of order) co.push(copy(ref));
    }
    for (const [category, value] of srcDR?.entries() ?? []) {
      const theirs = dictOf(value);
      if (!theirs) continue;
      const ours = dictAt(dictAt(mine, 'DR'), category.decodeText());
      for (const [key, entry] of theirs.entries()) {
        const name = N(
          newResourceNames.get(`${category.decodeText()}/${key.decodeText()}`) ?? key.decodeText()
        );
        if (!ours.has(name)) ours.set(name, copy(entry));
      }
    }
    for (const key of ['DA', 'Q'])
      if (form?.has(N(key)) && !mine.has(N(key))) mine.set(N(key), copy(form.get(N(key))!));
    if (from.lookup(form?.get(N('NeedAppearances'))) === lib.PDFBool.True)
      mine.set(N('NeedAppearances'), lib.PDFBool.True);
    const flags = numberIn(from, form?.get(N('SigFlags'))) ?? 0;
    if (flags) {
      const had = numberIn(to, mine.get(N('SigFlags'))) ?? 0;
      mine.set(N('SigFlags'), PDFNumber.of(had | flags));
    }
    // An XFA form describes the fields it was made with, and would hide the ones that came.
    mine.delete(N('XFA'));
  }

  carryLayers();
  carryBookmarks();
  carryLabels();
  if (attachments) carryAttachments();
  return { renamed };

  // --- What is not named does not come: pictures and fonts are often listed once for all pages, or for all forms. ---
  function leaveOutResources() {
    const KINDS = ['XObject', 'Font', 'Pattern', 'Shading', 'Properties', 'ExtGState'];
    /** The names a content stream uses; undefined if it cannot be read. */
    const namesIn = (content: PDFObject | undefined): string[] | undefined => {
      const bytes = decoded(content);
      if (!bytes) return undefined;
      const text = new TextDecoder('latin1').decode(bytes);
      // A name in a string counts too: too much is kept rather than too little.
      return [...text.matchAll(/\/([^\0\t\n\f\r ()<>[\]{}/%]*)/g)].map((m) => N(m[1]).decodeText());
    };
    /** A list of resources and the names taken from it. */
    interface List {
      all: PDFDict;
      used: Set<string>;
      readable: boolean;
      seen: Set<PDFObject>;
    }
    const listOf = (all: PDFDict): List => ({ all, used: new Set(), readable: true, seen: new Set() });
    /** What the form, pattern or font listed before it was cut down. */
    const listed = new Map<PDFDict, PDFDict>();

    /** The list cut down to what is used; a new dictionary, so that a shared one stays as it is for the others. */
    const cut = ({ all, used }: List): PDFDict => {
      const mine = from.obj({}) as PDFDict;
      for (const [key, value] of all.entries()) mine.set(key, value);
      for (const kind of KINDS) {
        const every = dictOf(all.get(N(kind)));
        if (!every) continue;
        const some = from.obj({}) as PDFDict;
        for (const [key, value] of every.entries()) if (used.has(key.decodeText())) some.set(key, value);
        mine.set(N(kind), some);
      }
      return mine;
    };

    for (const index of new Set(indices)) {
      const node = srcPages[index].node;
      const resources = dictOf(node.getInheritableAttribute(N('Resources')));
      const page = listOf(resources ?? (from.obj({}) as PDFDict));
      /** Forms, patterns and fonts with a list of their own that were gone through for this page. */
      const holders = new Set<PDFDict>();

      // `lists`: where the names of this content are looked up, the nearest last: a name is taken from the nearest list
      // that has it. Content without a list of its own looks in those of what draws it, and of the page.
      const scan = (content: PDFObject | undefined, lists: List[], depth: number, ownList = false) => {
        const names = namesIn(content);
        if (!names) {
          // What it may take cannot be told: a list of its own stays whole, otherwise all it could look in.
          for (const list of ownList ? lists.slice(-1) : lists) list.readable = false;
          return;
        }
        for (const name of names) {
          for (const kind of KINDS) {
            for (let i = lists.length - 1; i >= 0; i--) {
              const entry = dictOf(lists[i].all.get(N(kind)))?.get(N(name));
              if (!entry) continue;
              lists[i].used.add(name);
              follow(entry, lists, depth + 1);
              break;
            }
          }
        }
      };
      const follow = (object: PDFObject | undefined, lists: List[], depth: number) => {
        const value = from.lookup(object);
        const nearest = lists[lists.length - 1];
        if (!value || nearest.seen.has(value) || depth > MAX_DEPTH) return;
        nearest.seen.add(value);
        const stream = value instanceof lib.PDFStream ? value : undefined;
        const dict = stream?.dict ?? (value instanceof PDFDict ? value : undefined);
        if (!dict) return;
        // A soft mask is drawn by a form of its own.
        const mask = dictOf(dict.get(N('SMask')));
        if (mask && !stream) follow(mask.get(N('G')), lists, depth + 1);
        // So can be a graphics state inside a shading pattern.
        const state = dictOf(dict.get(N('ExtGState')));
        if (state && dict.get(N('PatternType'))) follow(state, lists, depth + 1);

        let contents: PDFObject[];
        if (dict.get(N('Subtype')) === N('Type3')) {
          const letters = dictOf(dict.get(N('CharProcs')));
          contents = (letters?.keys() ?? []).map((key) => from.lookup(letters!.get(key))!);
        } else if (stream && dict.get(N('Subtype')) !== N('Image')) {
          contents = [stream];
        } else {
          return;
        }

        const held = listed.get(dict) ?? dictOf(dict.get(N('Resources')));
        if (!held) {
          for (const content of contents) scan(content, lists, depth);
          return;
        }
        if (holders.has(dict)) return;
        holders.add(dict);
        listed.set(dict, held);
        const own = listOf(held);
        for (const content of contents) scan(content, [page, own], depth, true);
        // An unreadable stream keeps its whole list.
        dict.set(N('Resources'), own.readable ? cut(own) : held);
      };

      const contents = from.lookup(node.get(N('Contents')));
      for (const part of contents instanceof PDFArray ? contents.asArray() : [contents])
        if (part) scan(from.lookup(part), [page], 0);
      for (const ref of annotsOf(index)) {
        const looks = dictOf(dictOf(ref)?.get(N('AP')));
        for (const key of looks?.keys() ?? []) {
          const look = from.lookup(looks!.get(key));
          if (look instanceof lib.PDFStream) follow(look, [page], 0);
          else if (look instanceof PDFDict) for (const name of look.keys()) follow(look.get(name), [page], 0);
        }
      }
      if (resources && page.readable) node.set(N('Resources'), cut(page));
    }
  }

  // --- Layers: those that the pages use, each switched as it was. -------------------------------------------------
  function carryLayers() {
    const theirs = dictOf(src.catalog.get(N('OCProperties')));
    const groups = arrayOf(theirs?.get(N('OCGs')))?.asArray() ?? [];
    const came = groups.filter((group): group is PDFRef => group instanceof PDFRef && map.has(group));
    if (came.length === 0) return;
    const config = dictOf(theirs!.get(N('D')));
    const refs = (key: string) => new Set<PDFObject>(arrayOf(config?.get(N(key)))?.asArray() ?? []);
    const baseOff = config?.get(N('BaseState')) === N('OFF');
    const on = refs('ON');
    const off = refs('OFF');
    const isOff = (group: PDFRef) => (baseOff ? !on.has(group) : off.has(group));

    const mine = dictAt(dest.catalog, 'OCProperties');
    const all = listAt(mine, 'OCGs');
    const plan = dictAt(mine, 'D');
    const startsOff = plan.get(N('BaseState')) === N('OFF');
    for (const group of came) {
      const here = copy(group);
      all.push(here);
      if (isOff(group)) listAt(plan, 'OFF').push(here);
      else if (startsOff) listAt(plan, 'ON').push(here);
    }

    const stays = new Set<PDFObject>(came);
    /** The order of the panel: groups, and lists of them under a label. */
    const order = (list: PDFArray, depth: number): PDFObject[] => {
      const out: PDFObject[] = [];
      for (const item of list.asArray()) {
        if (stays.has(item)) out.push(copy(item));
        else if (depth < MAX_DEPTH && arrayOf(item)) {
          const inner = order(arrayOf(item)!, depth + 1);
          if (inner.some((x) => x instanceof PDFRef || x instanceof PDFArray)) out.push(to.obj(inner));
        } else if (item instanceof PDFString || item instanceof PDFHexString) out.push(item.clone());
      }
      return out;
    };
    const shownAs = arrayOf(config?.get(N('Order')));
    if (shownAs) for (const item of order(shownAs, 0)) listAt(plan, 'Order').push(item);
    for (const set of arrayOf(config?.get(N('RBGroups')))?.asArray() ?? []) {
      const some = (arrayOf(set)?.asArray() ?? []).filter((x) => stays.has(x));
      if (some.length > 1) listAt(plan, 'RBGroups').push(to.obj(some.map((x) => copy(x))));
    }
    const locked = arrayOf(config?.get(N('Locked')))?.asArray() ?? [];
    for (const group of locked) if (stays.has(group)) listAt(plan, 'Locked').push(copy(group));
    for (const rule of arrayOf(config?.get(N('AS')))?.asArray() ?? []) {
      const dict = dictOf(rule);
      const some = (arrayOf(dict?.get(N('OCGs')))?.asArray() ?? []).filter((x) => stays.has(x));
      if (!dict || some.length === 0) continue;
      const mineRule = to.obj({}) as PDFDict;
      for (const key of ['Event', 'Category']) give(mineRule, key, dict.get(N(key)));
      mineRule.set(N('OCGs'), to.obj(some.map((x) => copy(x))));
      listAt(plan, 'AS').push(mineRule);
    }
  }

  // --- Bookmarks: those that lead to a page that came, with the ones they stand under. ----------------------------
  function carryBookmarks() {
    const theirs = dictOf(src.catalog.get(N('Outlines')));
    const seen = new Set<PDFObject>();
    interface Mark {
      dict: PDFDict;
      kids: Mark[];
      open: boolean;
      dest?: PDFArray;
      action?: PDFDict;
    }
    const read = (first: PDFObject | undefined, depth: number): Mark[] => {
      const marks: Mark[] = [];
      for (let ref = first; ref && !seen.has(ref) && depth < MAX_DEPTH;) {
        seen.add(ref);
        const dict = dictOf(ref);
        if (!dict) break;
        const action = dictOf(dict.get(N('A')));
        const goes = action?.get(N('S')) === N('GoTo');
        const target = destination(goes ? action!.get(N('D')) : dict.get(N('Dest')));
        const kids = read(dict.get(N('First')), depth + 1);
        const count = numberIn(from, dict.get(N('Count'))) ?? 0;
        // An action of another kind, such as a web address, belongs to the file as a whole.
        const other = whole && action && !goes ? action : undefined;
        if (whole || target || kids.length > 0)
          marks.push({ dict, kids, open: count > 0, dest: target, action: other });
        ref = dict.get(N('Next'));
      }
      return marks;
    };
    const marks = read(theirs?.get(N('First')), 0);
    if (marks.length === 0) return;

    const root = dictAt(dest.catalog, 'Outlines', { Type: 'Outlines' });
    const held = dest.catalog.get(N('Outlines'));
    const rootRef = held instanceof PDFRef ? held : to.register(root);
    dest.catalog.set(N('Outlines'), rootRef);

    /** Hangs the marks under `parent`, after what it has; returns how many of them are in sight. */
    const write = (list: Mark[], parent: PDFDict, parentRef: PDFRef): number => {
      let shown = 0;
      for (const mark of list) {
        const ref = to.nextRef();
        const dict = to.obj({}) as PDFDict;
        to.assign(ref, dict);
        for (const key of ['Title', 'C', 'F']) give(dict, key, from.lookup(mark.dict.get(N(key))));
        dict.set(N('Parent'), parentRef);
        if (mark.dest) dict.set(N('Dest'), copy(mark.dest));
        if (mark.action) dict.set(N('A'), copy(mark.action));
        const last = parent.get(N('Last'));
        const lastMark = dictIn(to, last);
        if (last instanceof PDFRef && lastMark) {
          lastMark.set(N('Next'), ref);
          dict.set(N('Prev'), last);
        } else {
          parent.set(N('First'), ref);
        }
        parent.set(N('Last'), ref);
        const under = write(mark.kids, dict, ref);
        if (mark.kids.length > 0) dict.set(N('Count'), PDFNumber.of(mark.open ? under : -under));
        shown += 1 + (mark.open ? under : 0);
      }
      return shown;
    };
    const had = numberIn(to, root.get(N('Count'))) ?? 0;
    const shown = write(marks, root, rootRef);
    root.set(N('Count'), PDFNumber.of(Math.max(0, had) + shown));
  }

  // --- Page labels: each page keeps the number printed on it. -----------------------------------------------------
  function carryLabels() {
    const rangesOf = (document: PDFDocument): [number, PDFDict][] => {
      const context = document.context;
      const out: [number, PDFDict][] = [];
      const walk = (node: PDFDict | undefined, depth: number) => {
        if (!node || depth > MAX_DEPTH) return;
        const list = listIn(context, node.get(N('Nums')));
        for (let i = 0; list && i + 1 < list.size(); i += 2) {
          const start = numberIn(context, list.get(i));
          const label = dictIn(context, list.get(i + 1));
          if (start !== undefined && label) out.push([start, label]);
        }
        for (const kid of listIn(context, node.get(N('Kids')))?.asArray() ?? [])
          walk(dictIn(context, kid), depth + 1);
      };
      walk(dictIn(context, document.catalog.get(N('PageLabels'))), 0);
      return out.sort((a, b) => a[0] - b[0]);
    };
    const theirs = rangesOf(src);
    const ours = rangesOf(dest);
    if (theirs.length === 0 && ours.length === 0) return;

    const plain = () => to.obj({ S: 'D' }) as PDFDict;
    const out: [number, PDFDict][] =
      before === 0 ? [] : ours.length > 0 ? ours.filter(([start]) => start < before) : [[0, plain()]];
    let last: { range: number; index: number } | undefined;
    indices.forEach((index, k) => {
      let range = -1;
      while (range + 1 < theirs.length && theirs[range + 1][0] <= index) range++;
      if (last && last.range === range && last.index + 1 === index) {
        last.index = index;
        return;
      }
      last = { range, index };
      const label = to.obj({}) as PDFDict;
      if (range < 0) {
        label.set(N('S'), N('D'));
        label.set(N('St'), PDFNumber.of(index + 1));
      } else {
        const [start, dict] = theirs[range];
        for (const key of ['S', 'P']) give(label, key, from.lookup(dict.get(N(key))));
        const first = numberIn(from, dict.get(N('St'))) ?? 1;
        label.set(N('St'), PDFNumber.of(first + index - start));
      }
      out.push([before + k, label]);
    });
    dest.catalog.set(
      N('PageLabels'),
      to.obj({ Nums: out.flatMap(([start, label]) => [PDFNumber.of(start), label]) })
    );
  }

  // --- Attachments of a whole file that is added. -----------------------------------------------------------------
  function carryAttachments() {
    const theirs = treeEntries(dictOf(srcNames?.get(N('EmbeddedFiles'))), 'Names').filter(
      ([key]) => textOf(key) !== NAMAT_EDITS_FILENAME
    );
    if (theirs.length === 0) return;
    const names = dictAt(dest.catalog, 'Names');
    const mine: [string, PDFObject][] = [];
    const walk = (node: PDFDict | undefined, depth: number) => {
      if (!node || depth > MAX_DEPTH) return;
      const list = listIn(to, node.get(N('Names')));
      for (let i = 0; list && i + 1 < list.size(); i += 2) {
        const name = destText(list.get(i));
        if (name !== undefined) mine.push([name, list.get(i + 1)]);
      }
      for (const kid of listIn(to, node.get(N('Kids')))?.asArray() ?? []) walk(dictIn(to, kid), depth + 1);
    };
    walk(dictIn(to, names.get(N('EmbeddedFiles'))), 0);

    const used = new Set(mine.map(([name]) => name));
    for (const [key, value] of theirs) {
      const wanted = textOf(key);
      if (wanted === undefined) continue;
      let name = wanted;
      const dot = wanted.lastIndexOf('.') > 0 ? wanted.lastIndexOf('.') : wanted.length;
      for (let n = 2; used.has(name); n++) name = `${wanted.slice(0, dot)} (${n})${wanted.slice(dot)}`;
      used.add(name);
      const file = copy(value);
      if (name !== wanted) {
        const spec = dictIn(to, file);
        for (const field of ['F', 'UF'])
          if (spec?.has(N(field))) spec.set(N(field), PDFHexString.fromText(name));
      }
      mine.push([name, file]);
    }
    mine.sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0));
    names.set(
      N('EmbeddedFiles'),
      to.obj({ Names: mine.flatMap(([name, file]) => [PDFHexString.fromText(name), file]) })
    );
  }
}
