import type { TextOnPage } from './searchMarks';
import { selectedText } from './selectedText';
import { placeAt, type Place } from './textPlace';

/**
 * Keeps the selected text steady while the pointer is not exactly over a word.
 *
 * The words of a page lie on it one by one, with nothing in between. Past the end of a line or between two lines the web
 * view finds no text under the pointer: the selection then vanishes (WebKit) or jumps over half of the page (Chromium).
 * So while something is being selected, an invisible sheet lies behind the words, placed right after the word the
 * selection has reached. This is how the viewer of PDF.js does it (`TextLayerBuilder`), which this app does not use.
 */
const layers = new Map<HTMLElement, HTMLElement>();
const texts = new Map<HTMLElement, TextOnPage>();
let stopListening: AbortController | null = null;

const layerOf = (node: Node): HTMLElement | null => {
  const element = node instanceof Element ? node : node.parentElement;
  return element?.closest<HTMLElement>('.textLayer') ?? null;
};

function putAway(sheet: HTMLElement, layer: HTMLElement): void {
  if (layer.lastElementChild !== sheet) layer.append(sheet);
  layer.classList.remove('selecting');
  letSelect(sheet, false);
}

/** Next to the word that was reached, the sheet takes part in the selection: then the word is selected to its end. */
function letSelect(sheet: HTMLElement, yes: boolean): void {
  sheet.style.userSelect = sheet.style.webkitUserSelect = yes ? 'text' : '';
}

const putAllAway = () => layers.forEach(putAway);

/** The characters of an element that lie inside the range, as [from, to]. */
function partInside(range: Range, element: HTMLElement): [number, number] {
  const length = element.textContent?.length ?? 0;
  const before = (node: Node, offset: number) => {
    const part = document.createRange();
    part.selectNodeContents(element);
    part.setEnd(node, offset);
    return part.toString().length;
  };
  return [
    element.contains(range.startContainer) ? before(range.startContainer, range.startOffset) : 0,
    element.contains(range.endContainer) ? before(range.endContainer, range.endOffset) : length,
  ];
}

/**
 * The selected text of the pages as a person reads it: whole words in the right order, whatever the order and the shapes in
 * which the PDF holds their letters. Empty when no text of a page is selected.
 */
export function selectedPageText(selection: Selection | null = document.getSelection()): string {
  if (!selection || selection.isCollapsed || !selection.rangeCount) return '';
  const range = selection.getRangeAt(0);
  const pages = [...texts].filter(([layer]) => range.intersectsNode(layer));
  pages.sort(([a], [b]) => (a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING ? -1 : 1));
  return pages
    .map(([, { page, elements }]) => {
      const parts = new Map<number, [number, number]>();
      for (const index of page.order) {
        if (range.intersectsNode(elements[index])) parts.set(index, partInside(range, elements[index]));
      }
      let out = '';
      let separator = '';
      for (let i = 0; i < page.text.length; i++) {
        const part = parts.get(page.itemOf[i]);
        if (part && page.toOf[i] > part[0] && page.fromOf[i] < part[1]) {
          out += out ? separator + page.text[i] : page.text[i];
          separator = '';
        } else if (page.itemOf[i] < 0 || page.text[i] === ' ') {
          separator = page.text[i];
        }
      }
      return out;
    })
    .filter(Boolean)
    .join('\n');
}

selectedText.of = selectedPageText;

/** The place in the text of the page that lies at this point of the screen. */
function placeOnPage(x: number, y: number): Place | null {
  for (const [layer, text] of texts) {
    const { left, top, right, bottom } = layer.getBoundingClientRect();
    if (x >= left && x <= right && y >= top && y <= bottom) return placeAt(text, layer, x, y);
  }
  return null;
}

/** Holds a selection that is made with the mouse to where the mouse was pressed and where it is now. */
function followMouse(signal: AbortSignal): () => void {
  let pressed: { place: Place; x: number; y: number } | null = null;
  let mouse: { x: number; y: number } | null = null; // once it has moved
  let reached: Place | null = null;
  let settled = '';

  const nodes: Node[] = [];
  const numberOf = (node: Node | null) => {
    if (!node) return -1;
    if (!nodes.includes(node)) nodes.push(node);
    return nodes.indexOf(node);
  };
  const stateOf = (s: Selection) =>
    [numberOf(s.anchorNode), s.anchorOffset, numberOf(s.focusNode), s.focusOffset].join();

  const hold = () => {
    const selection = document.getSelection();
    if (!pressed || !mouse || !selection) return;
    // Looked up each time: the page can also move under a mouse that rests at the edge of the window.
    const place = placeOnPage(mouse.x, mouse.y) ?? reached;
    if (!place) return;
    const isSame = place.node === reached?.node && place.offset === reached.offset;
    if (isSame && stateOf(selection) === settled) return;
    reached = place;
    selection.setBaseAndExtent(pressed.place.node, pressed.place.offset, place.node, place.offset);
    settled = stateOf(selection); // as the browser tells it, so that this does not go round in circles
  };
  const forget = () => {
    pressed = mouse = reached = null;
    settled = '';
    nodes.length = 0;
  };

  document.addEventListener(
    'mousedown',
    (event) => {
      forget();
      // A double click selects words, Shift goes on from before, and text that is selected already can be dragged away.
      const onText = event.target instanceof Element && layerOf(event.target);
      if (!onText || event.button !== 0 || event.detail !== 1 || event.shiftKey) return;
      const place = placeOnPage(event.clientX, event.clientY);
      const selection = document.getSelection();
      const isSelected =
        place &&
        selection &&
        !selection.isCollapsed &&
        selection.getRangeAt(0).isPointInRange(place.node, place.offset);
      if (place && !isSelected) pressed = { place, x: event.clientX, y: event.clientY };
    },
    { signal, capture: true }
  );
  document.addEventListener(
    'mousemove',
    (event) => {
      if (!pressed) return;
      if (!(event.buttons & 1)) return forget();
      if (!mouse && Math.hypot(event.clientX - pressed.x, event.clientY - pressed.y) < 3) return;
      mouse = { x: event.clientX, y: event.clientY };
      // After the browser is done with this movement: text that is selected before that counts as text to drag away.
      window.setTimeout(hold);
    },
    { signal, capture: true }
  );
  document.addEventListener(
    'mouseup',
    () => {
      hold();
      forget();
    },
    { signal, capture: true }
  );
  document.addEventListener('scroll', hold, { signal, capture: true });
  // Text that was not selected when the mouse was pressed is not dragged away.
  document.addEventListener('dragstart', (event) => pressed && event.preventDefault(), {
    signal,
    capture: true,
  });
  return hold;
}

function listen(signal: AbortSignal): void {
  const hold = followMouse(signal);
  let pointerIsDown = false;
  let previous: Range | null = null;
  const release = () => {
    pointerIsDown = false;
    putAllAway();
  };
  document.addEventListener('pointerdown', () => (pointerIsDown = true), { signal, capture: true });
  document.addEventListener('pointerup', release, { signal, capture: true });
  document.addEventListener('pointercancel', release, { signal, capture: true });
  window.addEventListener('blur', release, { signal });
  document.addEventListener(
    'copy',
    (event) => {
      const target = event.target instanceof Element ? event.target : null;
      const text = target?.closest('input, textarea') ? '' : selectedPageText();
      if (!text || !event.clipboardData) return;
      event.clipboardData.setData('text/plain', text);
      event.preventDefault();
    },
    { signal }
  );

  document.addEventListener(
    'selectionchange',
    () => {
      hold();
      const selection = document.getSelection();
      if (!pointerIsDown || !selection?.rangeCount) {
        previous = null;
        putAllAway();
        return;
      }
      const range = selection.getRangeAt(0);
      for (const [layer, sheet] of layers) {
        if (range.intersectsNode(layer)) layer.classList.add('selecting');
        else putAway(sheet, layer);
      }
      const movesStart =
        previous !== null &&
        (range.compareBoundaryPoints(Range.END_TO_END, previous) === 0 ||
          range.compareBoundaryPoints(Range.START_TO_END, previous) === 0);
      previous = range.cloneRange();

      const reached = movesStart ? range.startContainer : range.endContainer;
      const layer = layerOf(reached);
      const sheet = layer && layers.get(layer);
      if (!layer || !sheet || reached === layer || sheet.contains(reached)) return;
      let word: Node = reached;
      while (word.parentNode && word.parentNode !== layer) word = word.parentNode;
      const next = movesStart ? word : word.nextSibling;
      if (next !== sheet) layer.insertBefore(sheet, next);
      letSelect(sheet, true);
    },
    { signal }
  );
}

/** Call it when the words of a page are on it, and what it returns when they go away again. */
export function steadySelection(layer: HTMLElement, text: TextOnPage): () => void {
  const sheet = document.createElement('div');
  sheet.className = 'endOfContent';
  layer.append(sheet);
  const onPress = () => layer.classList.add('selecting');
  layer.addEventListener('mousedown', onPress);
  layers.set(layer, sheet);
  texts.set(layer, text);
  if (!stopListening) {
    stopListening = new AbortController();
    listen(stopListening.signal);
  }
  return () => {
    layer.removeEventListener('mousedown', onPress);
    layer.classList.remove('selecting');
    sheet.remove();
    if (layers.get(layer) === sheet) {
      layers.delete(layer);
      texts.delete(layer);
    }
    if (layers.size === 0) {
      stopListening?.abort();
      stopListening = null;
    }
  };
}
