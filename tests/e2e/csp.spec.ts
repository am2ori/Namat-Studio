import { test, expect } from '@playwright/test';
import { makeSamplePdf, openPdf, type TestWindow } from './helpers';

test('the production build ships a strict CSP and the app still works under it', async ({ page }) => {
  const violations: string[] = [];
  await page.addInitScript(() => {
    const w = window as unknown as TestWindow;
    w.__csp = [];
    document.addEventListener('securitypolicyviolation', (e) => {
      w.__csp.push(`${e.violatedDirective} blocked ${e.blockedURI}`);
    });
  });

  await openPdf(page, await makeSamplePdf(3));

  const policy = await page.locator('meta[http-equiv="Content-Security-Policy"]').getAttribute('content');
  expect(policy).toContain("script-src 'self'");
  expect(policy).not.toContain("'unsafe-eval'");
  expect(policy).not.toMatch(/script-src[^;]*'unsafe-inline'/);

  // Exercise rendering, the tools view and the editing view while watching for blocked resources.
  await expect(page.locator('canvas').first()).toBeVisible();
  await page.getByRole('button', { name: 'أدوات وحفظ' }).first().click();
  await page.getByRole('button', { name: 'تعديل وتوقيع' }).last().click();
  await page.waitForTimeout(800);

  violations.push(...(await page.evaluate(() => (window as unknown as TestWindow).__csp)));
  expect(violations).toEqual([]);

  // Control: the policy really blocks an injected inline script (and the listener above really sees it).
  const ran = await page.evaluate(() => {
    const s = document.createElement('script');
    s.textContent = 'window.__injected = true';
    document.head.appendChild(s);
    return (window as unknown as TestWindow).__injected === true;
  });
  expect(ran).toBe(false);
  expect(await page.evaluate(() => (window as unknown as TestWindow).__csp)).toEqual([
    expect.stringContaining('script-src'),
  ]);
});
