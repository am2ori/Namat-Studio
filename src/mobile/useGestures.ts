/**
 * What fingers and pens do on the pages. The listeners sit on the reading area in the capture phase, so that they can
 * keep an event from the page layers underneath.
 *
 * - With a drawing tool, a pen draws. Once a pen was seen, a finger only scrolls, and nothing a palm does while the pen
 *   is down counts. Without a pen, one finger draws and two fingers scroll or zoom.
 * - While reading, one tap hides or shows the bars, two zoom, and in the page-by-page view a sideways flick turns the
 *   page. A finger that rests on a place, away from any words, asks what can be done there.
 */
import { useEffect, useRef, type RefObject } from 'react';
import type { ToolType } from '../types/pdf';
import { useMobileStore } from './mobileStore';

export const DRAWING_TOOLS: ReadonlySet<ToolType> = new Set([
  'pen',
  'highlight',
  'whiteout',
  'rect',
  'circle',
  'arrow',
]);

interface GestureDeps {
  area: RefObject<HTMLElement | null>;
  /** True while a tool that draws by dragging is chosen. */
  drawing: boolean;
  reading: boolean;
  onTap: () => void;
  onDoubleTap: (x: number, y: number) => void;
  /** -1 and 1: the page before and after, already mirrored for right-to-left. Null in the continuous view. */
  onFlick: ((direction: 1 | -1) => void) | null;
  onLongPress: (x: number, y: number, target: Element) => void;
}

const INTERACTIVE = 'button, a, input, textarea, select, [data-annotation-id]';

export function useGestures(deps: GestureDeps): void {
  const latest = useRef(deps);
  latest.current = deps;
  const { area } = deps;

  useEffect(() => {
    const el = area.current;
    if (!el) return;

    let penDown = false;
    let panning = false;
    const fingers = new Map<number, { x: number; y: number; target: EventTarget | null }>();
    let press: { id: number; x: number; y: number; at: number; target: Element } | null = null;
    let lastTap: { x: number; y: number; at: number } | null = null;
    let tapTimer = 0;
    let longTimer = 0;
    let pinchStart = 0;
    let pinching = false;
    const synthetic = new WeakSet<Event>();

    const cancelStroke = (id: number, target: EventTarget | null) => {
      const cancel = new PointerEvent('pointercancel', {
        pointerId: id,
        pointerType: 'touch',
        bubbles: true,
      });
      synthetic.add(cancel);
      target?.dispatchEvent(cancel);
    };

    const down = (e: PointerEvent) => {
      if (e.pointerType === 'pen') {
        useMobileStore.setState({ penSeen: true });
        penDown = true;
        return;
      }
      fingers.set(e.pointerId, { x: e.clientX, y: e.clientY, target: e.target });
      window.clearTimeout(longTimer);
      const target = e.target as Element;
      press =
        fingers.size === 1 ? { id: e.pointerId, x: e.clientX, y: e.clientY, at: e.timeStamp, target } : null;

      if (latest.current.drawing) {
        if (penDown) {
          e.stopPropagation();
          return;
        }
        const { penSeen, fingerDraws } = useMobileStore.getState();
        const scrollsOnly = penSeen && !fingerDraws;
        if (scrollsOnly || fingers.size > 1) {
          e.stopPropagation();
          if (!panning && !scrollsOnly) {
            for (const [id, finger] of fingers) if (id !== e.pointerId) cancelStroke(id, finger.target);
          }
          panning = true;
        }
        return;
      }

      if (press && !target.closest(INTERACTIVE) && !target.closest('.namat-text-layer span')) {
        longTimer = window.setTimeout(() => {
          if (!press) return;
          const { x, y, target: at } = press;
          press = null;
          latest.current.onLongPress(x, y, at);
        }, 550);
      }
    };

    const move = (e: PointerEvent) => {
      if (e.pointerType === 'pen') return;
      const finger = fingers.get(e.pointerId);
      if (!finger) return;
      const dx = e.clientX - finger.x;
      const dy = e.clientY - finger.y;
      finger.x = e.clientX;
      finger.y = e.clientY;
      if (press && Math.hypot(e.clientX - press.x, e.clientY - press.y) > 10) window.clearTimeout(longTimer);
      if (latest.current.drawing && (panning || penDown)) {
        e.stopPropagation();
        if (panning && !penDown) {
          el.scrollLeft -= dx / fingers.size;
          el.scrollTop -= dy / fingers.size;
        }
      }
    };

    const up = (e: PointerEvent) => {
      if (synthetic.has(e)) return;
      if (e.pointerType === 'pen') {
        penDown = false;
        return;
      }
      if (!fingers.delete(e.pointerId)) return;
      window.clearTimeout(longTimer);
      if (panning) {
        e.stopPropagation();
        if (fingers.size === 0) panning = false;
        press = null;
        return;
      }
      const start = press;
      press = null;
      if (!start || start.id !== e.pointerId || e.type === 'pointercancel' || !latest.current.reading) return;
      const dx = e.clientX - start.x;
      const dy = e.clientY - start.y;
      const flick = latest.current.onFlick;
      if (
        flick &&
        Math.abs(dx) > 60 &&
        Math.abs(dy) < Math.abs(dx) / 2 &&
        el.scrollWidth <= el.clientWidth + 1
      ) {
        const forward = document.documentElement.dir === 'rtl' ? dx > 0 : dx < 0;
        flick(forward ? 1 : -1);
        return;
      }
      if (Math.hypot(dx, dy) > 10 || e.timeStamp - start.at > 400) return;
      if (start.target.closest(INTERACTIVE) || window.getSelection()?.toString()) return;
      if (
        lastTap &&
        e.timeStamp - lastTap.at < 300 &&
        Math.hypot(e.clientX - lastTap.x, e.clientY - lastTap.y) < 40
      ) {
        window.clearTimeout(tapTimer);
        lastTap = null;
        latest.current.onDoubleTap(e.clientX, e.clientY);
        return;
      }
      lastTap = { x: e.clientX, y: e.clientY, at: e.timeStamp };
      tapTimer = window.setTimeout(() => {
        lastTap = null;
        latest.current.onTap();
      }, 300);
    };

    const distance = (t: TouchList) => Math.hypot(t[1].clientX - t[0].clientX, t[1].clientY - t[0].clientY);
    // While drawing, a palm must not zoom, and two fingers that only scroll must not zoom a little all the time.
    const touchStart = (e: TouchEvent) => {
      if (e.touches.length === 2) {
        pinchStart = distance(e.touches);
        pinching = false;
      }
      if (latest.current.drawing && penDown) e.stopPropagation();
    };
    const touchMove = (e: TouchEvent) => {
      if (!latest.current.drawing) return;
      if (penDown) {
        e.stopPropagation();
        return;
      }
      if (e.touches.length === 2 && !pinching) {
        if (Math.abs(distance(e.touches) - pinchStart) < 24) e.stopPropagation();
        else pinching = true;
      }
    };

    el.addEventListener('pointerdown', down, true);
    el.addEventListener('pointermove', move, true);
    el.addEventListener('pointerup', up, true);
    el.addEventListener('pointercancel', up, true);
    el.addEventListener('touchstart', touchStart, { capture: true, passive: true });
    el.addEventListener('touchmove', touchMove, { capture: true, passive: true });
    return () => {
      window.clearTimeout(tapTimer);
      window.clearTimeout(longTimer);
      el.removeEventListener('pointerdown', down, true);
      el.removeEventListener('pointermove', move, true);
      el.removeEventListener('pointerup', up, true);
      el.removeEventListener('pointercancel', up, true);
      el.removeEventListener('touchstart', touchStart, true);
      el.removeEventListener('touchmove', touchMove, true);
    };
  }, [area]);
}
