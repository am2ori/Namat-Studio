/**
 * A mark on a page for those who do not point at it: it can be focused, has a name, and is chosen with Enter or Space
 * (a double tap of a screen reader is a click). A chosen mark is moved with the arrows and taken away with Delete; Escape
 * lets go of it. Being focused alone changes nothing: the arrows still scroll. Fingers and the mouse go through it.
 */
import type { AppLanguage, PdfAnnotation } from '../types/pdf';
import { markName } from '../services/markName';

/** What a screen reader says after the name: what the keys do now. */
const HINTS = {
  ar: [
    'اضغط Enter للاختيار، ثم الأسهم للتحريك وDelete للحذف',
    'الأسهم للتحريك، وDelete للحذف، وEscape لإلغاء الاختيار',
  ],
  en: [
    'Enter to choose, then arrows to move, Delete to remove',
    'Arrows move it, Delete removes it, Escape lets go',
  ],
};

/** A step of the arrows, and with Shift, as parts of the page. */
const STEP = 0.005;
const LARGE_STEP = 0.03;
const ARROWS: Record<string, [number, number]> = {
  ArrowLeft: [-1, 0],
  ArrowRight: [1, 0],
  ArrowUp: [0, -1],
  ArrowDown: [0, 1],
};

export interface MarkButtonProps {
  mark: PdfAnnotation;
  lang: AppLanguage;
  chosen: boolean;
  /** False while reading or locked: then the mark only says what it is. */
  operable: boolean;
  onChoose: (byKey: boolean) => void;
  onRelease: () => void;
  /** How far, as parts of the page. */
  onMove: (dx: number, dy: number) => void;
  onDelete: () => void;
}

export default function MarkButton(props: MarkButtonProps) {
  const { mark, lang, chosen, operable, onChoose, onRelease, onMove, onDelete } = props;
  const hintId = `mark-keys-${mark.id}`;
  if (!operable) {
    // The words of a text or note are there to be read as they are.
    if (mark.type === 'text' || mark.type === 'note') return null;
    return <span role="img" aria-label={markName(mark, lang)} className="sr-only" />;
  }
  return (
    <>
      <button
        type="button"
        data-mark-button
        aria-label={markName(mark, lang)}
        aria-describedby={hintId}
        aria-pressed={chosen}
        // Without a press it comes from the keyboard or a screen reader.
        onClick={(e) => onChoose(e.detail === 0)}
        onKeyDown={(e) => {
          if (e.ctrlKey || e.metaKey || e.altKey) return;
          const arrow = ARROWS[e.key];
          const remove = e.key === 'Delete' || e.key === 'Backspace';
          if (arrow && chosen) {
            const step = e.shiftKey ? LARGE_STEP : STEP;
            onMove(arrow[0] * step, arrow[1] * step);
          } else if (remove && chosen) {
            const button = e.currentTarget;
            const all = [...document.querySelectorAll<HTMLElement>('[data-mark-button]')];
            const next = all[all.indexOf(button) + 1] ?? all[all.indexOf(button) - 1];
            const area = button.closest<HTMLElement>('[tabindex="0"]:not([data-mark-button])');
            onDelete();
            (next ?? area)?.focus();
          } else if (e.key === 'Escape' && chosen) {
            onRelease();
          } else if (e.key === 'Tab' && !e.shiftKey && chosen) {
            // The bar of the chosen mark comes next, where it does not stand inside the mark.
            const first = document.querySelector<HTMLElement>('#mark-bar button');
            if (!first) return;
            first.focus();
          } else if (!remove) return;
          // Delete on a mark that is not chosen does nothing, also not to one chosen elsewhere.
          e.preventDefault();
          e.stopPropagation(); // the keys of the app do not act on it as well
        }}
        className="absolute inset-0 w-full h-full pointer-events-none rounded-sm focus-visible:outline focus-visible:outline-[3px] focus-visible:outline-offset-2 focus-visible:outline-rose-600"
      />
      <span id={hintId} hidden>
        {HINTS[lang][chosen ? 1 : 0]}
      </span>
    </>
  );
}
