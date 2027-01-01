/**
 * The answers of a filled form, written where every program looks for them: the value in the field itself (`/V`, and
 * `/AS` of tick boxes and radio buttons), and for each of its boxes an appearance that shows the value as the screen
 * does, with joined Arabic, on the box's own background and frame. Part of the writer, like `pdfWriter.ts`.
 *
 * The fields are found from the widgets of the pages, not from the form's list of fields: a page that was copied or
 * merged has its boxes without being on that list.
 */
import type { PDFDict, PDFDocument, PDFName, PDFObject, PDFRef } from 'pdf-lib';
import type { PdfFormField } from '../types/pdf';
import type { DrawOverlay } from './pdfWriter';
import { comparableAnswer, viewBoxOf, visualBoxToPdfRect } from './editablePdf';

type Lib = typeof import('pdf-lib');

const PUSH_BUTTON = 1 << 16;
/** Widgets that are not shown: `Hidden` and `NoView`. */
const NOT_SHOWN = 2 | 32;

interface Widget {
  dict: PDFDict;
  page: number;
  /** The dictionary that holds the field's name and value: the widget itself, or a parent of it. */
  field: PDFDict;
  name: string;
  /** What the screen has for this box. */
  answer?: PdfFormField;
}

function tools(lib: Lib, doc: PDFDocument) {
  const { PDFArray, PDFDict, PDFHexString, PDFName, PDFNumber, PDFString } = lib;
  const name = (key: string) => PDFName.of(key);
  const dictOf = (value: unknown) => {
    const found = doc.context.lookup(value as PDFRef);
    return found instanceof PDFDict ? found : undefined;
  };
  const listOf = (value: unknown) => {
    const found = doc.context.lookup(value as PDFRef);
    return found instanceof PDFArray ? found : undefined;
  };
  /** A value of a field or of the parents it takes it from. */
  const inherited = (start: PDFDict, key: string) => {
    for (let at: PDFDict | undefined = start, depth = 0; at && depth < 32; depth++) {
      const value = at.lookup(name(key));
      if (value !== undefined) return value;
      at = dictOf(at.get(name('Parent')));
    }
    return undefined;
  };
  const textOf = (value: unknown): string => {
    if (value instanceof PDFString || value instanceof PDFHexString) return value.decodeText();
    if (value instanceof PDFName) return value.decodeText();
    if (value instanceof PDFArray) return value.size() > 0 ? textOf(value.lookup(0)) : '';
    return '';
  };
  const numberOf = (value: unknown) => (value instanceof PDFNumber ? value.asNumber() : 0);
  const numbersOf = (value: unknown): number[] =>
    value instanceof PDFArray ? value.asArray().map((_, i) => numberOf(value.lookup(i))) : [];
  return { name, dictOf, listOf, inherited, textOf, numberOf, numbersOf };
}

/** The widgets of all pages, each with the field it belongs to. */
function widgetsOf(lib: Lib, doc: PDFDocument): Widget[] {
  const t = tools(lib, doc);
  const widgets: Widget[] = [];
  doc.getPages().forEach((page, index) => {
    const annots = t.listOf(page.node.get(t.name('Annots')));
    for (let i = 0; i < (annots?.size() ?? 0); i++) {
      const dict = t.dictOf(annots!.get(i));
      if (!dict || dict.lookup(t.name('Subtype'))?.toString() !== '/Widget') continue;
      const names: string[] = [];
      let field: PDFDict | undefined;
      for (let at: PDFDict | undefined = dict, depth = 0; at && depth < 32; depth++) {
        const part = at.lookup(t.name('T'));
        if (part !== undefined) {
          field ??= at;
          names.unshift(t.textOf(part));
        }
        at = t.dictOf(at.get(t.name('Parent')));
      }
      if (field) widgets.push({ dict, page: index + 1, field, name: names.join('.') });
    }
  });
  return widgets;
}

const rectOf = (lib: Lib, doc: PDFDocument, widget: PDFDict) => {
  const [a = 0, b = 0, c = 0, d = 0] = tools(lib, doc).numbersOf(widget.lookup(lib.PDFName.of('Rect')));
  return { x: Math.min(a, c), y: Math.min(b, d), width: Math.abs(c - a), height: Math.abs(d - b) };
};

/** Gives each widget what the screen has for it: the field of that name whose box is nearest. */
function match(lib: Lib, doc: PDFDocument, widgets: Widget[], formFields: PdfFormField[]): void {
  const free = new Set(formFields);
  for (const widget of widgets) {
    const page = doc.getPage(widget.page - 1);
    const seen = viewBoxOf(page);
    const angle = page.getRotation().angle;
    const rect = rectOf(lib, doc, widget.dict);
    let nearest: PdfFormField | undefined;
    let least = Infinity;
    for (const field of free) {
      if (field.pageNumber !== widget.page || field.fieldName !== widget.name) continue;
      const [x1, y1, x2, y2] = visualBoxToPdfRect(
        field.x,
        field.y,
        field.width,
        field.height,
        seen.width,
        seen.height,
        angle
      );
      const distance = Math.hypot(
        (x1 + x2) / 2 + seen.x - (rect.x + rect.width / 2),
        (y1 + y2) / 2 + seen.y - (rect.y + rect.height / 2)
      );
      if (distance < least) [nearest, least] = [field, distance];
    }
    if (nearest) {
      free.delete(nearest);
      widget.answer = nearest;
    }
  }
}

/**
 * How far the words in a box are turned on the page, counterclockwise: as the box says itself (`/MK /R`), whatever the
 * page is turned by. So other programs write them, along the page as it was made.
 */
function turnOf(lib: Lib, doc: PDFDocument, widget: Widget): 0 | 90 | 180 | 270 {
  const t = tools(lib, doc);
  const own = t.numberOf(t.dictOf(widget.dict.get(t.name('MK')))?.lookup(t.name('R')));
  return (((own % 360) + 360) % 360) as 0 | 90 | 180 | 270;
}

const TURNS = {
  0: [1, 0, 0, 1],
  90: [0, 1, -1, 0],
  180: [-1, 0, 0, -1],
  270: [0, -1, 1, 0],
} as const;

const colourOperator = (parts: number[], stroke: boolean): string | null => {
  const operator = parts.length === 1 ? 'g' : parts.length === 3 ? 'rg' : parts.length === 4 ? 'k' : null;
  if (!operator) return null;
  return `${parts.join(' ')} ${stroke ? operator.toUpperCase() : operator}`;
};

const NO_MARKS = {
  watermark: { enabled: false, text: '', color: '#000', opacity: 0, fontSize: 1, diagonal: false },
  numbers: { enabled: false, position: 'bottom-center', format: 'numeric' },
} as const;

/** The picture of one box: its background and frame, and the answer on them. */
async function appearance(
  lib: Lib,
  doc: PDFDocument,
  widget: Widget,
  shown: PdfFormField,
  drawOverlay: DrawOverlay
): Promise<PDFRef> {
  const t = tools(lib, doc);
  const rect = rectOf(lib, doc, widget.dict);
  const turn = turnOf(lib, doc, widget);
  const [width, height] = turn % 180 ? [rect.height, rect.width] : [rect.width, rect.height];
  const look = t.dictOf(widget.dict.get(t.name('MK')));
  const style = t.dictOf(widget.dict.get(t.name('BS')));

  const operators: string[] = [];
  const background = colourOperator(t.numbersOf(look?.lookup(t.name('BG'))), false);
  if (background) operators.push(`q ${background} 0 0 ${width} ${height} re f Q`);
  const frame = colourOperator(t.numbersOf(look?.lookup(t.name('BC'))), true);
  const thickness = style?.lookup(t.name('W')) !== undefined ? t.numberOf(style.lookup(t.name('W'))) : 1;
  if (frame && thickness > 0) {
    const kind = t.textOf(style?.lookup(t.name('S')));
    const half = thickness / 2;
    const path =
      kind === 'U'
        ? `0 ${half} m ${width} ${half} l`
        : `${half} ${half} ${width - thickness} ${height - thickness} re`;
    operators.push(`q ${frame} ${thickness} w ${kind === 'D' ? '[3] 0 d ' : ''}${path} S Q`);
  }

  // The answer is drawn by the canvas that draws the page's other words: a box as large as the field's.
  const picture = await drawOverlay(
    width,
    height,
    [],
    [{ ...shown, x: 0, y: 0, width: 1, height: 1, turn: 0 }], // upright in its own box
    NO_MARKS.watermark,
    NO_MARKS.numbers,
    widget.page,
    doc.getPageCount()
  );
  const resources: Record<string, PDFRef> = {};
  if (picture && picture.tiles.length > 0) {
    operators.push('/Tx BMC');
    for (const [n, tile] of picture.tiles.entries()) {
      resources[`Answer${n}`] = (await doc.embedPng(tile.png)).ref;
      const bottom = height - tile.y - tile.height;
      operators.push(`q ${tile.width} 0 0 ${tile.height} ${tile.x} ${bottom} cm /Answer${n} Do Q`);
    }
    operators.push('EMC');
  }
  return doc.context.register(
    doc.context.flateStream(operators.join('\n'), {
      Type: 'XObject',
      Subtype: 'Form',
      BBox: [0, 0, width, height],
      Matrix: [...TURNS[turn], 0, 0],
      Resources: { XObject: resources },
    })
  );
}

/** The names of the appearances a tick box or radio button has for being on. */
function onStateOf(lib: Lib, doc: PDFDocument, widget: PDFDict): PDFName | undefined {
  const t = tools(lib, doc);
  const normal = t.dictOf(t.dictOf(widget.get(t.name('AP')))?.get(t.name('N')));
  return normal?.keys().find((key) => key.decodeText() !== 'Off');
}

/**
 * Writes what the screen has into the form of `doc`. Only a value that differs from what the file holds is written, so
 * a box nobody touched keeps the appearance its maker gave it.
 *
 * Returns the fields with what the file now holds for each, and in `written` those that are in the file: the others have
 * no box on their page that could be found, and are left to the picture of the page.
 */
export async function writeFormAnswers(
  doc: PDFDocument,
  formFields: PdfFormField[],
  drawOverlay: DrawOverlay
): Promise<{ fields: PdfFormField[]; written: Set<string> }> {
  const lib = await import('pdf-lib');
  const { PDFBool, PDFDict, PDFHexString, PDFName } = lib;
  const t = tools(lib, doc);
  const widgets = widgetsOf(lib, doc);
  match(lib, doc, widgets, formFields);

  const form = doc.catalog.lookupMaybe(PDFName.of('AcroForm'), PDFDict);
  const needed = form?.lookup(t.name('NeedAppearances'));
  const redrawAll = needed instanceof PDFBool && needed.asBoolean();

  const groups = new Map<PDFDict, Widget[]>();
  for (const widget of widgets) {
    const group = groups.get(widget.field);
    if (group) group.push(widget);
    else groups.set(widget.field, [widget]);
  }

  const written = new Set<string>();
  const inFile = new Map<string, string | boolean>();
  let valuesChanged = false;
  let appearancesMade = false;

  for (const [field, group] of groups) {
    const type = t.textOf(t.inherited(group[0].dict, 'FT'));
    const flags = t.numberOf(t.inherited(group[0].dict, 'Ff'));
    const answered = group.filter((w) => w.answer);

    if (type === 'Btn') {
      if (flags & PUSH_BUTTON) continue;
      let value = t.textOf(t.inherited(group[0].dict, 'V')) || 'Off';
      let on: PDFName | undefined;
      const isOn = (w: Widget) => onStateOf(lib, doc, w.dict)?.decodeText() === value;
      const turnedOn = answered.find((w) => w.answer!.value === true && !isOn(w));
      const turnedOff = answered.find((w) => w.answer!.value === false && isOn(w));
      if (turnedOn || turnedOff) {
        on = turnedOn ? onStateOf(lib, doc, turnedOn.dict) : undefined;
        // A box that its maker gave no appearance: it gets one, with the usual name.
        if (turnedOn && !on) on = PDFName.of('Yes');
        value = on?.decodeText() ?? 'Off';
        field.set(t.name('V'), on ?? PDFName.of('Off'));
        valuesChanged = true;
      }
      for (const widget of group) {
        let state = onStateOf(lib, doc, widget.dict);
        if (!state && widget.answer) {
          state = PDFName.of('Yes');
          const ticked = { ...widget.answer, value: true };
          const blank = { ...widget.answer, value: false };
          const normal = doc.context.obj({});
          normal.set(state, await appearance(lib, doc, widget, ticked, drawOverlay));
          normal.set(PDFName.of('Off'), await appearance(lib, doc, widget, blank, drawOverlay));
          widget.dict.set(t.name('AP'), doc.context.obj({ N: normal }));
          appearancesMade = true;
        }
        const chosen = state && state.decodeText() === value ? state : PDFName.of('Off');
        if (turnedOn || turnedOff || appearancesMade) widget.dict.set(t.name('AS'), chosen);
        if (widget.answer) {
          written.add(widget.answer.id);
          inFile.set(widget.answer.id, chosen.decodeText() !== 'Off');
        }
      }
      continue;
    }

    if (type !== 'Tx' && type !== 'Ch') continue;
    // A list that takes several holds its choices in an array; here they stand one to a line.
    const valueInFile = () => {
      const held = t.inherited(group[0].dict, 'V');
      return held instanceof lib.PDFArray
        ? held
            .asArray()
            .map((_, n) => t.textOf(held.lookup(n)))
            .join('\n')
        : t.textOf(held);
    };
    const current = comparableAnswer(valueInFile());
    // Several boxes of one field show one value: the one that was typed, in whichever box.
    const typed = answered.find((w) => comparableAnswer(w.answer!.value) !== current)?.answer;
    const value = typed ? String(typed.value ?? '') : valueInFile();
    if (typed) {
      valuesChanged = true;
      field.delete(t.name('I'));
      field.delete(t.name('RV')); // the old rich text would be shown instead
      const options = t.inherited(group[0].dict, 'Opt');
      const indexOf = (chosen: string) =>
        options instanceof lib.PDFArray
          ? options.asArray().findIndex((_, n) => t.textOf(options.lookup(n)) === chosen)
          : -1;
      const chosen = typed.multiple ? value.split('\n').filter(Boolean) : [value].filter(Boolean);
      if (type === 'Ch' && chosen.length === 0) field.delete(t.name('V'));
      else if (typed.multiple)
        field.set(t.name('V'), doc.context.obj(chosen.map((c) => PDFHexString.fromText(c))));
      else field.set(t.name('V'), PDFHexString.fromText(value));
      const indices = chosen.map(indexOf).filter((index) => index >= 0);
      if (type === 'Ch' && indices.length > 0) {
        field.set(t.name('I'), doc.context.obj(indices.sort((a, b) => a - b)));
      }
    }
    for (const widget of group) {
      if (!widget.answer) continue;
      written.add(widget.answer.id);
      inFile.set(widget.answer.id, value);
      const has = t.dictOf(widget.dict.get(t.name('AP')))?.has(t.name('N'));
      if (!typed && !redrawAll && has) continue;
      const shown = { ...widget.answer, value };
      const drawn = await appearance(lib, doc, widget, shown, drawOverlay);
      widget.dict.set(t.name('AP'), doc.context.obj({ N: drawn }));
      appearancesMade = true;
    }
  }

  // No other program is to draw over these with a font of its own, which may not know Arabic.
  if (form && (valuesChanged || appearancesMade)) form.delete(t.name('NeedAppearances'));
  // An XFA form keeps its answers twice, and programs that know XFA would show the old ones.
  if (form && valuesChanged) form.delete(t.name('XFA'));

  return {
    fields: formFields.map((f) => (written.has(f.id) ? { ...f, value: inFile.get(f.id)! } : f)),
    written,
  };
}

/** Draws the shown boxes of the pages onto the pages themselves, as they look. */
async function stampWidgets(doc: PDFDocument, goes: (widget: PDFDict) => boolean): Promise<void> {
  const lib = await import('pdf-lib');
  const { PDFName, PDFStream, PDFRef } = lib;
  const t = tools(lib, doc);
  for (const page of doc.getPages()) {
    const annots = t.listOf(page.node.get(PDFName.of('Annots')));
    for (let i = 0; i < (annots?.size() ?? 0); i++) {
      const widget = t.dictOf(annots!.get(i));
      if (!widget || widget.lookup(t.name('Subtype'))?.toString() !== '/Widget' || !goes(widget)) continue;
      if (t.numberOf(widget.lookup(t.name('F'))) & NOT_SHOWN) continue;
      let ref = t.dictOf(widget.get(t.name('AP')))?.get(t.name('N'));
      let stream = ref && doc.context.lookup(ref);
      if (stream && !(stream instanceof PDFStream)) {
        const states = t.dictOf(ref);
        const state = widget.lookup(t.name('AS'));
        ref = states?.get(state instanceof PDFName ? state : PDFName.of('Off'));
        stream = ref && doc.context.lookup(ref);
      }
      if (!(stream instanceof PDFStream) || !(ref instanceof PDFRef)) continue;
      const box = t.numbersOf(stream.dict.lookup(t.name('BBox')));
      if (box.length < 4) continue;
      const matrix = t.numbersOf(stream.dict.lookup(t.name('Matrix')));
      const [a = 1, b = 0, c = 0, d = 1, e = 0, f = 0] = matrix;
      const corners = [
        [box[0], box[1]],
        [box[2], box[1]],
        [box[0], box[3]],
        [box[2], box[3]],
      ].map(([x, y]) => [a * x + c * y + e, b * x + d * y + f]);
      const xs = corners.map((p) => p[0]);
      const ys = corners.map((p) => p[1]);
      const [left, bottom] = [Math.min(...xs), Math.min(...ys)];
      const [wide, high] = [Math.max(...xs) - left, Math.max(...ys) - bottom];
      if (wide <= 0 || high <= 0) continue;
      const rect = rectOf(lib, doc, widget);
      const [sx, sy] = [rect.width / wide, rect.height / high];
      stream.dict.set(t.name('Type'), PDFName.of('XObject'));
      stream.dict.set(t.name('Subtype'), PDFName.of('Form'));
      const name = page.node.newXObject('Field', ref);
      page.pushOperators(
        lib.pushGraphicsState(),
        lib.concatTransformationMatrix(sx, 0, 0, sy, rect.x - left * sx, rect.y - bottom * sy),
        lib.drawObject(name),
        lib.popGraphicsState()
      );
    }
  }
}

/**
 * Makes a form part of its pages, for a copy: all of it, or only the signatures already made, which a copy with other
 * contents would show as broken. What the boxes look like stays.
 */
export async function formIntoPages(doc: PDFDocument, what: 'all' | 'signatures'): Promise<boolean> {
  const lib = await import('pdf-lib');
  const t = tools(lib, doc);
  const { catalog, context } = doc;
  const isSignature = (widget: PDFDict) =>
    t.inherited(widget, 'FT')?.toString() === '/Sig' && t.inherited(widget, 'V') !== undefined;
  const goes = what === 'all' ? () => true : isSignature;
  await stampWidgets(doc, goes);

  let signatures = false;
  for (const page of doc.getPages()) {
    const annots = t.listOf(page.node.get(t.name('Annots')));
    const stays = annots?.asArray().filter((item) => {
      const widget = t.dictOf(item);
      if (widget?.lookup(t.name('Subtype'))?.toString() !== '/Widget' || !goes(widget)) return true;
      signatures ||= isSignature(widget);
      return false;
    });
    if (!annots || !stays || stays.length === annots.size()) continue;
    if (stays.length === 0) page.node.delete(t.name('Annots'));
    else page.node.set(t.name('Annots'), context.obj(stays));
  }

  const form = t.dictOf(catalog.get(t.name('AcroForm')));
  if (what === 'all') catalog.delete(t.name('AcroForm'));
  else if (form && signatures) {
    const without = (list: PDFObject[], depth = 0): PDFObject[] =>
      list.filter((item) => {
        const field = t.dictOf(item);
        const kids = field && depth < 32 ? t.listOf(field.get(t.name('Kids')))?.asArray() : undefined;
        if (!field || !kids) return !field || !isSignature(field);
        const stay = without(kids, depth + 1);
        if (stay.length < kids.length) field.set(t.name('Kids'), context.obj(stay));
        return stay.length > 0 || kids.length === 0;
      });
    form.set(t.name('Fields'), context.obj(without(t.listOf(form.get(t.name('Fields')))?.asArray() ?? [])));
    form.delete(t.name('SigFlags'));
  }
  // What a signature allowed to be done with the file goes with it.
  if (what === 'all' || signatures) catalog.delete(t.name('Perms'));
  return signatures;
}
