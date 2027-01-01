/** Typed Arabic with a Latin word and a number behind it: other programs must read them in the order they are shown. */
import { documentWith } from '../../shared/textMarks';
import { drawn, expect, phoneOf, start, test } from '../helpers';
import { pageOf, textOf } from './tools';

const LINES = ['معيار ISO 9001 الجديد', 'طلب من شركة ABC-12 بمبلغ'];
const LATIN = ['ISO 9001', 'ABC-12'];

test('a Latin word and its number stay in order in Arabic text', async ({ page, browser }) => {
  // The same lines printed by a browser: what the reading program makes of a file that is right.
  const printed = textOf(await pageOf(browser, LINES.map((line) => `<p>${line}</p>`).join('')));
  for (const words of LATIN) expect(printed).toContain(words);

  const marks = LINES.map((text, i) => ({
    id: `t${i}`,
    pageNumber: 1,
    type: 'text' as const,
    text,
    color: '#000000',
    opacity: 1,
    strokeWidth: 2,
    fontSize: 16,
    createdAt: 1,
    x: 0.1,
    y: 0.1 + i * 0.1,
    width: 0.8,
    height: 0.05,
  }));
  await start(page, 'en', 1, { waiting: [{ name: 'words.pdf', bytes: await documentWith(marks) }] });
  await drawn(page);
  const button = (name: string) => page.getByRole('button', { name, exact: true });
  await button('Fill & sign').click();
  await button('Check mark').click();
  await button('Done').click();
  await page.getByRole('button', { name: /^Save/ }).click();
  await expect.poll(() => phoneOf(page).saved.length).toBe(1);
  const read = textOf(phoneOf(page).saved[0].bytes);
  for (const words of LATIN) expect.soft(read).toContain(words);
});
