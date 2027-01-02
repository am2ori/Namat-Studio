/**
 * Fields that a form calculates from others. No script of a file is ever run: the two standard forms, which most forms
 * with totals use, are read as text and calculated here. `AFSimple_Calculate` says what, `AFNumber_Format` how the
 * number is written.
 */
import type { PdfFormField } from '../types/pdf';

export interface Calculation {
  op: 'SUM' | 'PRD' | 'AVG' | 'MIN' | 'MAX';
  /** Names of fields; a name of a parent stands for all fields under it. */
  of: string[];
}

/** As `AFNumber_Format` has it: how many decimals, and which of its four ways of separating. */
export interface NumberFormat {
  decimals: number;
  /** 0: 1,234.56 · 1: 1234.56 · 2: 1.234,56 · 3: 1234,56 */
  style: number;
}

const CALL =
  /^\s*AFSimple_Calculate\s*\(\s*"(SUM|PRD|AVG|MIN|MAX)"\s*,\s*(?:new\s+Array\s*\(([^()]*)\)|\[([^\]]*)\]|("[^"]*"))\s*\)\s*;?\s*$/;

/** Null for any other script: its result is not guessed. */
export function readCalculation(script: string): Calculation | null {
  const found = CALL.exec(script);
  if (!found) return null;
  const [, op, array, list, text] = found;
  const quoted = [...(array ?? list ?? '').matchAll(/"([^"]*)"|'([^']*)'/g)].map((m) => m[1] ?? m[2]);
  const of = text ? text.slice(1, -1).split(/\s*,\s*/) : quoted;
  return of.length ? { op: op as Calculation['op'], of } : null;
}

export function readNumberFormat(script: string): NumberFormat | undefined {
  const found = /AFNumber_Format\s*\(\s*(\d+)\s*,\s*([0-3])\b/.exec(script);
  return found ? { decimals: Number(found[1]), style: Number(found[2]) } : undefined;
}

/** The number a person typed, also in Arabic digits; what is no number counts as nothing, as other programs do. */
export function numberIn(text: string, style = 0): number {
  const plain = text
    .replace(/[\u0660-\u0669\u06f0-\u06f9]/g, (digit) => String(digit.charCodeAt(0) & 0xf))
    .replace(/\u066b/g, '.')
    .replace(/\u066c/g, '');
  const kept = plain.replace(/[^0-9.,-]/g, '');
  const dotted = style >= 2 ? kept.replace(/\./g, '').replace(',', '.') : kept.replace(/,/g, '');
  const value = Number.parseFloat(dotted);
  return Number.isFinite(value) ? value : 0;
}

export function writeNumber(value: number, format?: NumberFormat): string {
  if (!format) return String(Number(value.toPrecision(12)));
  const [whole, part] = Math.abs(value).toFixed(format.decimals).split('.');
  const thousands = format.style === 0 ? ',' : format.style === 2 ? '.' : '';
  const grouped = whole.replace(/\B(?=(\d{3})+(?!\d))/g, thousands);
  const sign = value < 0 && /[1-9]/.test(`${whole}${part ?? ''}`) ? '-' : '';
  return `${sign}${grouped}${part ? `${format.style >= 2 ? ',' : '.'}${part}` : ''}`;
}

const resultOf = (op: Calculation['op'], values: number[]): number => {
  if (values.length === 0) return 0;
  if (op === 'PRD') return values.reduce((a, b) => a * b, 1);
  if (op === 'MIN') return Math.min(...values);
  if (op === 'MAX') return Math.max(...values);
  const sum = values.reduce((a, b) => a + b, 0);
  return op === 'AVG' ? sum / values.length : sum;
};

/** The fields with every calculated one worked out anew, in the form's order of calculation. */
export function recalculate(fields: PdfFormField[]): PdfFormField[] {
  const targets = fields.filter((f) => f.calculation);
  if (targets.length === 0) return fields;
  let out = fields;
  const done = new Set<string>();
  for (const target of [...targets].sort(
    (a, b) => (a.calculationOrder ?? 1e9) - (b.calculationOrder ?? 1e9)
  )) {
    if (done.has(target.fieldName)) continue;
    done.add(target.fieldName);
    const { op, of } = target.calculation!;
    // One value for each field, however many boxes it has.
    const sources = new Map<string, PdfFormField>();
    for (const field of out) {
      if (of.some((name) => field.fieldName === name || field.fieldName.startsWith(`${name}.`))) {
        sources.set(field.fieldName, field);
      }
    }
    const values = [...sources.values()].map((f) =>
      numberIn(typeof f.value === 'string' ? f.value : '', f.numberFormat?.style)
    );
    const value = writeNumber(resultOf(op, values), target.numberFormat);
    out = out.map((f) => (f.fieldName === target.fieldName ? { ...f, value } : f));
  }
  return out;
}
