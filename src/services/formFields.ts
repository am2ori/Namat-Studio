/** What an answer in one box of a form does to the others. */
import type { PdfFormField } from '../types/pdf';

const stateOf = (field: PdfFormField) => field.radioButtonValue ?? field.exportValue;
const isButton = (field: PdfFormField) => field.fieldType === 'checkbox' || field.fieldType === 'radio';

export function answerField(
  fields: PdfFormField[],
  fieldId: string,
  value: string | boolean
): PdfFormField[] {
  const target = fields.find((f) => f.id === fieldId);
  if (!target) return fields;
  const oneField = (f: PdfFormField) =>
    f.id === fieldId || (target.group !== undefined && f.group === target.group);
  return fields.map((f) => {
    if (!oneField(f)) {
      // Buttons of one name that were read before boxes had groups: one of them at a time.
      const sameButtons =
        target.fieldType === 'radio' && f.fieldType === 'radio' && f.fieldName === target.fieldName;
      return sameButtons && value === true && target.group === undefined ? { ...f, value: false } : f;
    }
    if (!isButton(target)) return { ...f, value };
    // Boxes that stand for the same choice are ticked together; another choice of the field gives way.
    const same = f.id === fieldId || stateOf(f) === stateOf(target);
    if (same) return { ...f, value };
    return value === true ? { ...f, value: false } : f;
  });
}

/** Each field once, for a list of fields; the boxes of buttons each keep their own line. */
export function oncePerField(fields: PdfFormField[]): PdfFormField[] {
  const seen = new Set<string>();
  return fields.filter((field) => {
    if (isButton(field) || field.group === undefined) return true;
    if (seen.has(field.group)) return false;
    seen.add(field.group);
    return true;
  });
}
