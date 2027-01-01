/** Marks on the page for those who use a screen reader or a keyboard. */
import { PDFDocument } from 'pdf-lib';
import { drawn, expect, LANGS, openFiles, phoneOf, start, test } from './helpers';

for (const lang of LANGS) {
  test(`a mark has a name, is chosen, moved and taken away without touching it (${lang})`, async ({
    page,
  }) => {
    const ar = lang === 'ar';
    const button = (arabic: string, english: string) =>
      page.getByRole('button', { name: ar ? arabic : english, exact: true });
    const doc = await PDFDocument.create();
    doc.addPage([595, 842]);
    await start(page, lang);
    await openFiles(page, lang, [{ name: 'a.pdf', bytes: Buffer.from(await doc.save()) }]);
    await drawn(page);
    await button('توقيع وتعبئة', 'Fill & sign').click();
    await button('ختم', 'Stamp').click();
    await page.getByRole('button', { name: /APPROVED/ }).click();
    await button('علامة صح', 'Check mark').click();

    const stamp = button('ختم، الصفحة 1', 'Stamp, page 1');
    const tick = button('علامة صح، الصفحة 1', 'Check mark, page 1');
    await expect(stamp).toHaveCount(1);
    // A double tap of a screen reader is a click, also while a drawing tool is in hand.
    await stamp.dispatchEvent('click');
    await expect(stamp).toHaveAttribute('aria-pressed', 'true');
    await stamp.focus();
    await expect(stamp).toHaveAccessibleDescription(/Escape/);
    const box = () => page.locator('[data-annotation-id]').first().boundingBox();
    const before = (await box())!;
    await page.keyboard.press('ArrowRight');
    await page.keyboard.press('Shift+ArrowDown');
    const after = (await box())!;
    expect(after.x).toBeGreaterThan(before.x + 0.5);
    expect(after.y).toBeGreaterThan(before.y + 5);
    await expect(stamp).toBeFocused();

    // The bar of the chosen mark comes next, and the way back is the same.
    await page.keyboard.press('Tab');
    await expect(page.locator('#mark-bar button').first()).toBeFocused();
    await page.keyboard.press('Shift+Tab');
    await expect(stamp).toBeFocused();

    // Escape lets go: the focus stays, and the keys change nothing.
    await page.keyboard.press('Escape');
    await expect(stamp).toHaveAttribute('aria-pressed', 'false');
    await expect(stamp).toBeFocused();
    const left = (await box())!;
    await page.keyboard.press('ArrowRight');
    await page.keyboard.press('Delete');
    await expect(stamp).toHaveCount(1);
    expect((await box())!.x).toBe(left.x);

    await page.keyboard.press('Enter');
    await page.keyboard.press('Delete');
    await expect(stamp).toHaveCount(0);
    await expect(tick).toBeFocused();
    expect(phoneOf(page).saved).toHaveLength(0);
  });
}
