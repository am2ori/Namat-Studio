import type { PageText, PageTextItem } from './pageText';

/** A place on the page, in parts of its width and height. */
export interface Box {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

/** What is needed to know where the text of a page is drawn. */
export interface TextOnPage {
  page: PageText;
  items: readonly PageTextItem[];
  /** The element of the text layer for each item. */
  elements: readonly HTMLElement[];
  /** From a point of the PDF to a point of the page before it is turned, in parts of its width and height. */
  toPage: (x: number, y: number) => [number, number];
  /** How far the page is turned on the screen: 0, 90, 180 or 270 degrees, clockwise. */
  rotation: number;
  /** Where a whole item is drawn. */
  boxOf: (index: number) => Box;
  /** `boxesOf` for this page. */
  boxesOf: (start: number, end: number) => Box[];
}

/** Letters reach about this far above and below their base line, in parts of their size. */
const ABOVE = 0.95;
const BELOW = 0.3;

/**
 * Where the letters `from` to `to` begin and end inside their element, as parts of its length (0 to 1, the way the base line
 * runs). Only this is measured on the screen: the element is set in another font, so its size says nothing.
 */
export function partOfLength(
  element: HTMLElement | undefined,
  from: number,
  to: number,
  screenAngle: number
) {
  const letters = element?.firstChild;
  const length = letters?.textContent?.length ?? 0;
  if (!element || !letters || (from === 0 && to >= length)) return [0, 1];
  const range = document.createRange();
  range.setStart(letters, Math.min(from, length));
  range.setEnd(letters, Math.min(to, length));
  const part = range.getBoundingClientRect();
  range.selectNodeContents(element);
  const whole = range.getBoundingClientRect();
  const quarter = ((Math.round(screenAngle / 90) % 4) + 4) % 4;
  const [start, end] = [
    [part.left - whole.left, part.right - whole.left],
    [part.top - whole.top, part.bottom - whole.top],
    [whole.right - part.right, whole.right - part.left],
    [whole.bottom - part.bottom, whole.bottom - part.top],
  ][quarter];
  const size = quarter % 2 ? whole.height : whole.width;
  return size ? [start / size, end / size] : [0, 1];
}

/** Where an item is drawn, or the part of its length that is given. */
export function boxOfItem(
  { items, toPage }: Pick<TextOnPage, 'items' | 'toPage'>,
  index: number,
  part: readonly number[] = [0, 1]
): Box {
  const { transform, width = 0 } = items[index];
  const [a, b, c, d, x, y] = transform ?? [1, 0, 0, 1, 0, 0];
  const length = width / (Math.hypot(a, b) || 1);
  const corners = part.flatMap((at) =>
    [ABOVE, -BELOW].map((up) => toPage(x + a * length * at + c * up, y + b * length * at + d * up))
  );
  const xs = corners.map(([px]) => px);
  const ys = corners.map(([, py]) => py);
  return { left: Math.min(...xs), top: Math.min(...ys), right: Math.max(...xs), bottom: Math.max(...ys) };
}

/**
 * Where the characters `start` to `end` of the page text are drawn: one box for each line they stand on, also when the
 * PDF holds the words in single letters.
 */
export function boxesOf(text: TextOnPage, start: number, end: number): Box[] {
  const { itemOf, fromOf, toOf } = text.page;
  const lines: { box: Box; upright: boolean }[] = [];
  for (let i = start; i < end;) {
    const index = itemOf[i];
    let from = fromOf[i];
    let to = toOf[i];
    for (i++; i < end && itemOf[i] === index; i++) {
      from = Math.min(from, fromOf[i]);
      to = Math.max(to, toOf[i]);
    }
    if (index < 0) continue;

    const [a, b] = text.items[index].transform ?? [1, 0];
    const angle = (Math.atan2(-b, a) * 180) / Math.PI + text.rotation;
    const box = boxOfItem(text, index, partOfLength(text.elements[index], from, to, angle));

    // the line runs from top to bottom or back
    const upright = Math.abs(b) > Math.abs(a);
    const across = (p: Box) => (upright ? [p.left, p.right] : [p.top, p.bottom]);
    const middle = (across(box)[0] + across(box)[1]) / 2;
    const line = lines[lines.length - 1];
    if (line && line.upright === upright && middle > across(line.box)[0] && middle < across(line.box)[1]) {
      line.box.left = Math.min(line.box.left, box.left);
      line.box.top = Math.min(line.box.top, box.top);
      line.box.right = Math.max(line.box.right, box.right);
      line.box.bottom = Math.max(line.box.bottom, box.bottom);
    } else {
      lines.push({ box, upright });
    }
  }
  return lines.map(({ box }) => box);
}
