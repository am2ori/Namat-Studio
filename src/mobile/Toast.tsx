/**
 * The message of the phone and tablet apps, at the top of the screen. It never lies over the head of a panel that comes
 * up from the bottom. Where such a panel covers its place, a message waits and has its full time once the panel is
 * closed; if the document is closed first it is dropped. A fault, and what answers a press inside the panel, is shown at
 * once where it covers neither the head nor what was pressed.
 *
 * The message that is seen is itself what a screen reader finds at its place, and it stands in the live region, so that
 * it is told as it comes. Each is told once: one that has to wait before it was ever seen is told by a region of its
 * own, and when it is shown after waiting it stands outside both.
 */
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { AlertTriangle, CheckCircle2 } from 'lucide-react';
import type { DocumentSession } from '../hooks/useDocumentSession';
import { showToast, useUiStore, type ToastTone } from '../state/uiStore';
import { useMobileStore } from './mobileStore';
import { useStrings } from './strings';
import { useShortLayout, useWideLayout } from './useLayout';

interface Waiting {
  message: string;
  tone: ToastTone;
  /** The document it was said of, if one was on the screen. */
  doc: string | undefined;
}

/** Panels that come up from the bottom and cover the screen; one beside the page covers nothing. */
const covering = () => [...document.querySelectorAll<HTMLElement>('[data-sheet][aria-modal="true"]')];

const overlaps = (top: number, height: number, other: DOMRect) =>
  top < other.bottom && top + height > other.top;

export function Toast({ session }: { session: DocumentSession }) {
  const t = useStrings();
  const message = useUiStore((s) => s.toastMessage);
  const tone = useUiStore((s) => s.toastTone);
  const seq = useUiStore((s) => s.toastSeq);
  const panels = useMobileStore((s) => s.sheets.map((x) => x.name).join(' '));
  const wide = useWideLayout();
  const short = useShortLayout();
  /** A panel comes up from the bottom and covers the screen, from the moment it is asked for. */
  const covered = panels !== '' && !wide && !short;

  const [waiting, setWaiting] = useState<Waiting[]>([]);
  /** The message that waits, so that it is not drawn meanwhile. */
  const [hidden, setHidden] = useState(-1);
  /** What is told of a message that waits and was never seen. */
  const [waitsSaid, setWaitsSaid] = useState<{ message: string; tone: ToastTone; seq: number } | null>(null);
  /** The message that has waited and is shown now: it was told when it came. */
  const [repeated, setRepeated] = useState(-1);
  /** The last message that has been on the screen, and so has been told from there. */
  const painted = useRef(-1);
  const shown = useRef<HTMLParagraphElement | null>(null);
  const pressed = useRef<{ panel: Element; control: Element } | null>(null);
  /** The panel in which was pressed what this message answers. */
  const answers = useRef<{ seq: number; panel: Element | null }>({ seq: -1, panel: null });

  useEffect(() => {
    const press = (event: Event) => {
      if (event instanceof KeyboardEvent && event.key !== 'Enter' && event.key !== ' ') return;
      const target = event.target as Element;
      const panel = target.closest?.('[data-sheet]');
      pressed.current = panel
        ? { panel, control: target.closest('button, a, input, label') ?? target }
        : null;
    };
    document.addEventListener('pointerdown', press, true);
    document.addEventListener('keydown', press, true);
    return () => {
      document.removeEventListener('pointerdown', press, true);
      document.removeEventListener('keydown', press, true);
    };
  }, []);

  useLayoutEffect(() => {
    if (answers.current.seq !== seq) {
      answers.current = { seq, panel: pressed.current?.panel ?? null };
      // Two frames on, what this change put on the screen has been painted.
      requestAnimationFrame(() => requestAnimationFrame(() => (painted.current = seq)));
    }
    const box = shown.current;
    if (!box || !message) return;
    let held = false;
    const place = () => {
      if (held) return;
      box.style.transform = '';
      const open = covering();
      const top = open[open.length - 1];
      if (!top) return;
      const at = box.getBoundingClientRect();
      if (at.bottom <= Math.min(...open.map((panel) => panel.getBoundingClientRect().top))) return;
      if (tone !== 'problem' && answers.current.panel !== top) {
        held = true;
        if (painted.current !== seq && repeated !== seq) setWaitsSaid({ message, tone, seq });
        setHidden(seq);
        setWaiting((queue) => [...queue, { message, tone, doc: session.activeDocId || undefined }]);
        return;
      }
      const head = top.firstElementChild!.getBoundingClientRect();
      const control = pressed.current?.panel === top ? pressed.current.control.getBoundingClientRect() : null;
      const keyboard = parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--kb')) || 0;
      // At the bottom of the window, or else right under the panel's head.
      const places = [window.innerHeight - keyboard - at.height - 24, head.bottom + 8];
      const free = places.find(
        (y) => !overlaps(y, at.height, head) && !(control && overlaps(y, at.height, control))
      );
      box.style.transform = `translateY(${(free ?? places[0]) - at.top}px)`;
    };
    // A panel's code may arrive after it was asked for, and what it holds after that.
    const sizes = new ResizeObserver(place);
    const look = () => {
      covering().forEach((panel) => sizes.observe(panel));
      place();
    };
    const added = new MutationObserver(look);
    if (panels) added.observe(document.body, { childList: true, subtree: true });
    look();
    return () => {
      sizes.disconnect();
      added.disconnect();
    };
    // The document is read when the message comes and must not set this off again.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [message, tone, seq, panels, hidden, repeated]);

  // Said of a document that has been closed meanwhile, it is of no use any more.
  const stillOpen = waiting.filter((w) => !w.doc || session.openDocs.some((d) => d.id === w.doc));
  if (stillOpen.length !== waiting.length) setWaiting(stillOpen);

  // The panel is gone, and nothing else stands there: the one that waited longest has its time now.
  const free = !message || seq === hidden;
  useEffect(() => {
    const next = waiting[0];
    if (!next || !free || covered) return;
    setWaiting((queue) => queue.slice(1));
    // Before it is shown, so that it is never in the live region.
    setRepeated(useUiStore.getState().toastSeq + 1);
    setWaitsSaid(null);
    showToast(next.message, next.tone);
  }, [waiting, free, covered]);

  const box = message && seq !== hidden && (
    <p
      key={seq}
      ref={shown}
      data-testid="toast"
      data-tone={tone}
      className="max-w-md flex items-center gap-[8px] rounded-2xl bg-stone-900 text-white px-[16px] py-[10px] font-bold shadow-2xl"
    >
      {tone === 'problem' ? (
        <AlertTriangle aria-hidden="true" className="w-5 h-5 shrink-0 text-amber-300" />
      ) : (
        <CheckCircle2 aria-hidden="true" className="w-5 h-5 shrink-0 text-emerald-300" />
      )}
      <span className="min-w-0 break-words">{message}</span>
    </p>
  );

  return (
    <>
      <div className="pointer-events-none absolute inset-x-[12px] top-[calc(var(--safe-top)+64px)] z-[60] flex flex-col items-center">
        {/* There, and of some size, before it has something to say: screen readers hear only what is added to it. */}
        <div
          role={tone === 'problem' ? 'alert' : 'status'}
          data-testid="message-said"
          className="min-w-[1px] min-h-[1px]"
        >
          {seq !== repeated && box}
        </div>
        {/* Outside the live regions, and a landmark of its own, so that nothing on the screen is outside all. */}
        {seq === repeated && box && <section aria-label={t.message}>{box}</section>}
      </div>
      <p
        role={waitsSaid?.tone === 'problem' ? 'alert' : 'status'}
        data-testid="message-waits"
        className="sr-only !m-0 top-0 left-0"
      >
        {waitsSaid && <span key={waitsSaid.seq}>{waitsSaid.message}</span>}
      </p>
    </>
  );
}
