/**
 * Keeps the selected text steady while the pointer is not exactly over a word.
 *
 * The words of a page lie on it one by one, with nothing in between. Past the end of a line or between two lines the web
 * view finds no text under the pointer: the selection then vanishes (WebKit) or jumps over half of the page (Chromium).
 * So while something is being selected, an invisible sheet lies behind the words, placed right after the word the
 * selection has reached. This is how the viewer of PDF.js does it (`TextLayerBuilder`), which this app does not use.
 */
const layers = new Map<HTMLElement, HTMLElement>();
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
export function steadySelection(layer: HTMLElement): () => void {
  const sheet = document.createElement('div');
  sheet.className = 'endOfContent';
  layer.append(sheet);
  const onPress = () => layer.classList.add('selecting');
  layer.addEventListener('mousedown', onPress);
  layers.set(layer, sheet);
  if (!stopListening) {
    stopListening = new AbortController();
    listen(stopListening.signal);
  }
  return () => {
    layer.removeEventListener('mousedown', onPress);
    layer.classList.remove('selecting');
    sheet.remove();
    if (layers.get(layer) === sheet) layers.delete(layer);
    if (layers.size === 0) {
      stopListening?.abort();
      stopListening = null;
    }
  };
}
