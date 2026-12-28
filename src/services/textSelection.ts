import type { TextOnPage } from './searchMarks';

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

function listen(signal: AbortSignal): void {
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
