/** A long typed name is whole in the signature: nothing of it reaches past the edges of the picture. */
import { drawn, expect, openSample, start, test } from '../helpers';

const NAMES = {
  en: 'Alexandra Montgomery-Whitfield',
  ar: 'سلمى بنت عبد الرحمن الطويل',
} as const;

for (const lang of ['en', 'ar'] as const)
  test(`a long name is not cut (${lang})`, async ({ page, samples }) => {
    await start(page, lang);
    await openSample(page, lang, samples);
    await drawn(page);
    const sheetButton = page.getByRole('button', { name: /^(Signature|توقيع)$/ }).last();
    await page
      .getByRole('button', { name: /^(Fill & sign|توقيع وتعبئة)$/ })
      .first()
      .click();
    await sheetButton.click();
    await page
      .getByRole('dialog')
      .getByText(/^(Type name|كتابة الاسم)$/)
      .click();
    await page.getByRole('dialog').getByRole('textbox').fill(NAMES[lang]);
    await page
      .getByRole('button', { name: /^(Place signature on the page|وضع التوقيع على الصفحة)$/ })
      .click();
    await sheetButton.click();
    const kept = page.getByRole('button', { name: /^(Place saved signature 1|وضع التوقيع المحفوظ 1)$/ });
    // Dots of ink in the first and the last column of the picture: letters that went past it.
    const atEdges = await kept.locator('img').evaluate(async (el) => {
      const img = el as HTMLImageElement;
      await img.decode();
      const canvas = document.createElement('canvas');
      canvas.width = img.naturalWidth;
      canvas.height = img.naturalHeight;
      const ctx = canvas.getContext('2d')!;
      ctx.drawImage(img, 0, 0);
      return [0, img.naturalWidth - 1].map(
        (x) => ctx.getImageData(x, 0, 1, img.naturalHeight).data.filter((v, i) => i % 4 === 3 && v > 0).length
      );
    });
    expect(atEdges).toEqual([0, 0]);
  });
