import AxeBuilder from '@axe-core/playwright';
import { expect, test } from '@playwright/test';
import { makeSamplePdf, openPdf } from './helpers';

async function expectNoCriticalOrSeriousViolations(page: import('@playwright/test').Page) {
  // Colours on their way from one look to the other are not what is meant.
  await page.evaluate(() => Promise.allSettled(document.getAnimations().map((a) => a.finished)));
  const results = await new AxeBuilder({ page })
    .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'])
    .analyze();
  const severe = results.violations.filter((v) => v.impact === 'critical' || v.impact === 'serious');
  expect(
    severe.map((v) => ({
      id: v.id,
      impact: v.impact,
      help: v.help,
      nodes: v.nodes.slice(0, 3).map((n) => n.html),
    })),
    'Expected zero critical/serious WCAG 2.1 AA violations'
  ).toEqual([]);
}

test.describe('Phase 4.5 accessibility (WCAG 2.1 AA)', () => {
  test('Welcome screen has zero critical/serious violations in light and dark modes', async ({ page }) => {
    // How much is stored is shown once the browser has answered: here always, and before the first look.
    await page.addInitScript(() => {
      navigator.storage.estimate = async () => ({ usage: 3 * 1024 * 1024, quota: 1024 ** 3 });
    });
    await page.goto('/');
    await expect(page.getByTestId('app-menu-bar')).toBeVisible();
    await expect(page.getByTestId('storage-usage-pill')).toBeVisible();
    await expectNoCriticalOrSeriousViolations(page);

    await page.getByTitle('المظهر الليلي / النهاري').click();
    await expectNoCriticalOrSeriousViolations(page);
  });

  test('Open document workspace has zero critical/serious violations and About modal traps Escape', async ({
    page,
  }) => {
    await openPdf(page, await makeSamplePdf(2), 'a11y.pdf', 2);
    await expectNoCriticalOrSeriousViolations(page);

    // Open About modal, verify role="dialog" aria-modal="true", and close via Escape
    await page.getByRole('button', { name: 'حول البرنامج' }).click();
    const dialog = page.getByRole('dialog');
    await expect(dialog).toBeVisible();
    await expect(dialog).toHaveAttribute('aria-modal', 'true');
    await page.keyboard.press('Escape');
    await expect(dialog).toHaveCount(0);
  });
});
