/** On a turned page the answer of a field runs along the page, whole, as other programs write it. */
import { writeFileSync } from 'node:fs';
import { PDFDocument, degrees } from 'pdf-lib';
import { expect, test } from '@playwright/test';
import { installFakeSavePicker, readSaves } from './helpers';
import { spyOnWriting, written } from '../shared/textMarks';

for (const page of [90, 180, 270]) {
  for (const own of [0, 90]) {
    test(`a page turned ${page}, a box turned ${own}: a short answer is whole and not said to be too long`, async ({
      page: tab,
    }) => {
      const doc = await PDFDocument.create();
      const sheet = doc.addPage([595, 842]);
      // A box that is wide as its words run: turned with them when the box has a turn of its own.
      doc
        .getForm()
        .createTextField('when')
        .addToPage(sheet, { x: 200, y: 500, width: 200, height: 22, rotate: degrees(own) });
      sheet.setRotation(degrees(page));
      await installFakeSavePicker(tab);
      await spyOnWriting(tab);
      await tab.goto('/');
      await tab.setInputFiles('input[type=file][accept="application/pdf"]', {
        name: 'turned.pdf',
        mimeType: 'application/pdf',
        buffer: Buffer.from(await doc.save()),
      });
      const input = tab.locator('[data-page-number="1"] input[type=text]');
      await input.fill('07/04/2026');
      // Whole on the screen, in letters of the usual size, running the way the words of the field run.
      expect(await input.evaluate((el) => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(1);
      const turn = await input.evaluate((el) => {
        const matrix = new DOMMatrix(getComputedStyle(el.parentElement!).transform);
        return (Math.round((Math.atan2(matrix.b, matrix.a) * 180) / Math.PI) + 360) % 360;
      });
      expect(turn).toBe((page - own + 360) % 360);
      await tab.waitForTimeout(0);
      await tab.keyboard.press('Control+s');
      await expect.poll(async () => (await readSaves(tab)).length).toBe(1);
      const drawn = (await written(tab)).filter((w) => w.text === '07/04/2026');
      expect(drawn.length).toBeGreaterThan(0);
      expect(drawn[0].size).toBeGreaterThan(9);
      await expect(tab.getByText(/too long|أطول من حقله/)).toHaveCount(0);
      const saved = (await readSaves(tab))[0];
      expect((await PDFDocument.load(saved)).getForm().getTextField('when').getText()).toBe('07/04/2026');
      if (process.env.OUT) writeFileSync(`${process.env.OUT}/t${page}-${own}.pdf`, saved);
    });
  }
}
