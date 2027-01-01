/** What must hold on every screen: size and distance of what is pressed, nothing hidden, overlapping or cut off. */
import AxeBuilder from '@axe-core/playwright';
import { expect, type Page } from '@playwright/test';

export async function checkScreen(page: Page, state: string) {
  // Something half faded is not a screen anybody reads.
  await page.waitForFunction(() => document.getAnimations().every((a) => a.playState !== 'running'));
  const faults = await page.evaluate(() => {
    const found: string[] = [];
    const vw = document.documentElement.clientWidth;
    const modals = [...document.querySelectorAll('[aria-modal="true"]')];
    const root: Element = modals[modals.length - 1] ?? document.body;
    const describe = (el: Element) =>
      `<${el.tagName.toLowerCase()} "${(el.getAttribute('aria-label') || el.textContent || '').trim().slice(0, 30)}">`;

    const shown = (el: Element) => {
      if (el.closest('[inert]')) return false;
      for (let e: Element | null = el; e; e = e.parentElement) {
        const s = getComputedStyle(e);
        if (s.visibility === 'hidden' || s.display === 'none' || Number(s.opacity) === 0) return false;
      }
      const r = el.getBoundingClientRect();
      return r.width > 0 && r.height > 0;
    };
    // What of a control can be seen: inside every box that scrolls or clips it, and inside the window.
    const visible = (el: Element) => {
      let { left, top, right, bottom } = el.getBoundingClientRect();
      for (let e = el.parentElement; e; e = e.parentElement) {
        const s = getComputedStyle(e);
        if (s.overflowX === 'visible' && s.overflowY === 'visible') continue;
        const c = e.getBoundingClientRect();
        left = Math.max(left, c.left);
        right = Math.min(right, c.right);
        top = Math.max(top, c.top);
        bottom = Math.min(bottom, c.bottom);
      }
      return { left, right, top: Math.max(top, 0), bottom: Math.min(bottom, window.innerHeight) };
    };

    const controls = [
      ...root.querySelectorAll('button, a[href], input, select, textarea, [role="switch"]'),
    ].filter(
      (el) =>
        shown(el) &&
        // The page is the document's own: its fields, links and marks are as large as the document made them.
        !el.closest('[data-page-number]') &&
        // Kept for keyboards and screen readers, and shown when they reach it.
        !(el.classList.contains('sr-only') && el !== document.activeElement)
    );

    for (const el of controls) {
      const r = el.getBoundingClientRect();
      if (r.width < 47.5 || r.height < 47.5)
        found.push(`smaller than 48: ${describe(el)} ${Math.round(r.width)}x${Math.round(r.height)}`);
      // A row that is pushed sideways says so with an arrow (marking-room.spec.ts); what is further on is not lost.
      if (!el.closest('[data-pushed-sideways]') && (r.left < -0.5 || r.right > vw + 0.5))
        found.push(`outside the width: ${describe(el)}`);
    }
    for (let i = 0; i < controls.length; i++) {
      for (let j = i + 1; j < controls.length; j++) {
        const a = controls[i];
        const b = controls[j];
        if (a.contains(b) || b.contains(a)) continue;
        const p = visible(a);
        const q = visible(b);
        if (p.right <= p.left || p.bottom <= p.top || q.right <= q.left || q.bottom <= q.top) continue;
        const gap = Math.max(q.left - p.right, p.left - q.right, q.top - p.bottom, p.top - q.bottom);
        if (gap < 7.5) found.push(`closer than 8 (${Math.round(gap)}): ${describe(a)} ${describe(b)}`);
      }
    }
    // Nothing is pushed sideways, except the pages themselves.
    for (const el of [document.documentElement, ...root.querySelectorAll('*')]) {
      if (el.closest('[data-testid="reading-area"]') || el.hasAttribute('data-pushed-sideways') || !shown(el))
        continue;
      const s = getComputedStyle(el);
      const scrolls = s.overflowX === 'auto' || s.overflowX === 'scroll' || el === document.documentElement;
      if (scrolls && el.scrollWidth > el.clientWidth + 1 && !/^(INPUT|TEXTAREA|PRE)$/.test(el.tagName))
        found.push(`has to be pushed sideways: ${describe(el)}`);
    }
    // The words of a bar stand on one line each, inside their button.
    if (document.documentElement.style.fontSize === '') {
      for (const word of root.querySelectorAll<HTMLElement>('[data-tile-label]')) {
        if (!shown(word)) continue;
        const range = document.createRange();
        range.selectNodeContents(word);
        const lines = new Set([...range.getClientRects()].map((r) => Math.round(r.top)));
        const text = range.getBoundingClientRect();
        const box = word.closest('button')!.getBoundingClientRect();
        if (lines.size > 1 || text.left < box.left - 0.5 || text.right > box.right + 0.5)
          found.push(`not on one line in its button: ${describe(word)}`);
      }
    }
    // No word is cut off. The name of a document is shortened on purpose, and can be read where documents are listed.
    for (const el of root.querySelectorAll<HTMLElement>('*')) {
      if (
        !shown(el) ||
        el.closest(
          '[data-page-number], .sr-only, pre, input, textarea, select, [data-may-shorten], [data-pushed-sideways]'
        )
      )
        continue;
      const own = [...el.childNodes].some((n) => n.nodeType === 3 && n.textContent!.trim());
      if (!own) continue;
      const range = document.createRange();
      range.selectNodeContents(el);
      const text = range.getBoundingClientRect();
      for (let e: Element | null = el; e; e = e.parentElement) {
        const s = getComputedStyle(e);
        if (s.overflowX === 'visible') continue;
        if (/auto|scroll/.test(s.overflowX + s.overflowY)) break;
        const box = e.getBoundingClientRect();
        if (text.left < box.left - 1 || text.right > box.right + 1)
          found.push(`words cut off: ${describe(el)}`);
      }
      if (text.left < -1 || text.right > vw + 1) found.push(`words outside the window: ${describe(el)}`);
    }
    return found;
  });
  expect(faults, `${state}: sizes, distances, words`).toEqual([]);

  const axe = await new AxeBuilder({ page })
    .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'best-practice'])
    // The page of a document is a picture with its own text layer and fields, as the document has them.
    .exclude('[data-page-number]')
    .exclude('.hiddenCanvasElement') // PDF.js keeps one in the body for its own use
    .analyze();
  expect(
    axe.violations.map((v) => `${v.id}: ${v.help} ${v.nodes.slice(0, 2).map((n) => n.html.slice(0, 120))}`),
    `${state}: axe`
  ).toEqual([]);
}
