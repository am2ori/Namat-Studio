import { test, expect, type Page } from '@playwright/test';
import { makeSamplePdf, openPdf } from './helpers';

/**
 * The native desktop app updates itself through Rust commands. Here a fake `__TAURI_INTERNALS__` plays
 * the Rust side, so the page's behaviour (banner, progress, About section, unsaved-work guard, what is
 * remembered) can be checked in a plain browser. The check starts ~4 s after the app opens.
 */
interface FakeShell {
  enabled: boolean;
  update: { version: string; currentVersion: string; notes: string | null; date: string | null } | null;
  /** The update server does not answer until the test calls `window.__answerCheck()`. */
  holdCheck?: boolean;
  /** Installing fails with this message. */
  installError?: string;
}

const NEWER = { version: '2.2.0', currentVersion: '2.1.0', notes: null, date: null };
const BANNER = '[data-testid="desktop-update-banner"]';
const START_UP_CHECK_MS = 12_000;

async function installFakeShell(page: Page, shell: FakeShell) {
  await page.addInitScript((cfg: FakeShell) => {
    const w = window as unknown as {
      __invokes: string[];
      __answerCheck: () => void;
      __TAURI_INTERNALS__: unknown;
    };
    const answered = new Promise<void>((ok) => (w.__answerCheck = ok));
    w.__invokes = [];
    w.__TAURI_INTERNALS__ = {
      invoke: async (cmd: string) => {
        w.__invokes.push(cmd);
        switch (cmd) {
          case 'updater_enabled':
            return cfg.enabled;
          case 'check_for_update':
            if (cfg.holdCheck) await answered;
            return cfg.update;
          case 'install_update':
            window.dispatchEvent(
              new CustomEvent('namat:update-progress', { detail: { downloaded: 40, total: 100 } })
            );
            if (cfg.installError) throw cfg.installError;
            return new Promise(() => {}); // the real command restarts the app, so it never answers
          case 'drain_pending_files':
            return [];
          default:
            return null;
        }
      },
    };
  }, shell);
}

const invokes = (page: Page) => page.evaluate(() => (window as unknown as { __invokes: string[] }).__invokes);

test.describe('desktop self-update', () => {
  test('announces a newer version, then downloads it with a visible progress bar', async ({ page }) => {
    await installFakeShell(page, { enabled: true, update: NEWER });
    await page.goto('/');
    const banner = page.locator(BANNER);
    await expect(banner).toBeVisible({ timeout: START_UP_CHECK_MS });
    await expect(banner).toContainText('الإصدار 2.2.0 جاهز للتثبيت');

    await banner.getByRole('button', { name: 'حدّث الآن' }).click();
    const bar = banner.getByRole('progressbar');
    await expect(bar).toBeVisible();
    await expect(bar).toHaveAttribute('aria-valuenow', '40');
    expect(await invokes(page)).toContain('install_update');
  });

  test('"Later" hides the offer for this session', async ({ page }) => {
    await installFakeShell(page, { enabled: true, update: NEWER });
    await page.goto('/');
    const banner = page.locator(BANNER);
    await expect(banner).toBeVisible({ timeout: START_UP_CHECK_MS });
    await banner.getByRole('button', { name: 'لاحقاً' }).click();
    await expect(banner).toHaveCount(0);
  });

  test('will not restart the app over unsaved work', async ({ page }) => {
    await installFakeShell(page, { enabled: true, update: NEWER });
    await openPdf(page, await makeSamplePdf(3));
    await page.getByRole('button', { name: 'أدوات وحفظ' }).first().click();
    await page.locator('input[type=checkbox]').nth(0).check(); // watermark on = unsaved change
    await page.getByPlaceholder('مثال: نسخة أصلية - سري للغاية').fill('DRAFT');
    await expect(page.getByTestId('unsaved-dot')).toHaveCount(1);

    const banner = page.locator(BANNER);
    await expect(banner).toBeVisible({ timeout: START_UP_CHECK_MS });
    await expect(banner).toContainText('احفظ تعديلاتك أولاً');
    await expect(banner.getByRole('button', { name: 'حدّث الآن' })).toBeDisabled();
    expect(await invokes(page)).not.toContain('install_update');
  });

  test('About shows the update status and remembers that automatic checks were turned off', async ({
    page,
  }) => {
    await installFakeShell(page, { enabled: true, update: null });
    await page.goto('/');
    await page.getByRole('button', { name: 'حول البرنامج' }).click();
    const section = page.getByTestId('about-updates');
    await expect(section).toBeVisible();
    await expect(section).toContainText('أنت على أحدث إصدار', { timeout: START_UP_CHECK_MS });

    const auto = section.getByRole('checkbox');
    await expect(auto).toBeChecked();
    await auto.uncheck();

    await page.reload();
    await page.waitForTimeout(START_UP_CHECK_MS / 2);
    await page.getByRole('button', { name: 'حول البرنامج' }).click();
    await expect(page.getByTestId('about-updates').getByRole('checkbox')).not.toBeChecked();
    await expect(page.getByTestId('about-version-status')).toHaveAttribute('data-standing', 'unverified');
    expect(await invokes(page)).not.toContain('check_for_update'); // switched off: no start-up request

    await page.getByTestId('about-updates').getByRole('button', { name: 'ابحث عن تحديث' }).click();
    await expect(page.getByTestId('about-updates')).toContainText('أنت على أحدث إصدار');
    expect(await invokes(page)).toContain('check_for_update'); // a manual check still works
  });

  test('About installs the update itself: one button, and the progress in the same place', async ({
    page,
  }) => {
    await installFakeShell(page, { enabled: true, update: NEWER });
    await page.goto('/');
    await expect(page.locator(BANNER)).toBeVisible({ timeout: START_UP_CHECK_MS });
    await page.getByRole('button', { name: 'حول البرنامج' }).click();

    // The corner banner steps aside, so there is exactly one button for the update on the screen.
    const section = page.getByTestId('about-updates');
    await expect(section).toContainText('الإصدار 2.2.0 جاهز للتثبيت');
    await expect(page.locator(BANNER)).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'حدّث الآن' })).toHaveCount(1);
    await expect(page.getByTestId('about-version-status')).toHaveCount(0); // would only say the same again

    await section.getByRole('button', { name: 'حدّث الآن' }).click();
    await expect(section.getByRole('progressbar')).toHaveAttribute('aria-valuenow', '40');
    expect((await invokes(page)).filter((cmd) => cmd === 'install_update')).toHaveLength(1);
    await expect(section.getByRole('button')).toHaveCount(0); // nothing to press twice

    await page.keyboard.press('Escape');
    await expect(page.locator(BANNER).getByRole('progressbar')).toBeVisible(); // still visible after closing About
  });

  test('About offers the update found by "check for updates" right where it was pressed', async ({
    page,
  }) => {
    await page.addInitScript(() => localStorage.setItem('namat_auto_update_check', '0'));
    await installFakeShell(page, { enabled: true, update: NEWER });
    await page.goto('/');
    await page.getByRole('button', { name: 'حول البرنامج' }).click();
    const section = page.getByTestId('about-updates');
    await section.getByRole('button', { name: 'ابحث عن تحديث' }).click();
    await expect(section.getByRole('button')).toHaveText(['حدّث الآن']);
    await expect(section.getByRole('button')).toBeInViewport();
  });

  test('About will not restart the app over unsaved work either', async ({ page }) => {
    await installFakeShell(page, { enabled: true, update: NEWER });
    await openPdf(page, await makeSamplePdf(3));
    await page.getByRole('button', { name: 'أدوات وحفظ' }).first().click();
    await page.locator('input[type=checkbox]').nth(0).check(); // watermark on = unsaved change
    await page.getByPlaceholder('مثال: نسخة أصلية - سري للغاية').fill('DRAFT');
    await expect(page.locator(BANNER)).toBeVisible({ timeout: START_UP_CHECK_MS });
    await page.getByRole('button', { name: 'حول البرنامج' }).click();
    const section = page.getByTestId('about-updates');
    await expect(section).toContainText('احفظ تعديلاتك أولاً');
    await expect(section.getByRole('button', { name: 'حدّث الآن' })).toBeDisabled();
  });

  test('About says that the update failed, why, and offers to try again', async ({ page }) => {
    await installFakeShell(page, { enabled: true, update: NEWER, installError: 'signature mismatch' });
    await page.goto('/');
    await expect(page.locator(BANNER)).toBeVisible({ timeout: START_UP_CHECK_MS });
    await page.getByRole('button', { name: 'حول البرنامج' }).click();
    const section = page.getByTestId('about-updates');
    await section.getByRole('button', { name: 'حدّث الآن' }).click();
    await expect(section).toContainText('تعذّر التحديث');
    await expect(section).toContainText('signature mismatch');
    await section.getByRole('button', { name: 'حاول مرة أخرى' }).click();
    await expect
      .poll(async () => (await invokes(page)).filter((cmd) => cmd === 'install_update').length)
      .toBe(2);
  });

  test('About calls this version the latest only after the update server said so', async ({ page }) => {
    await installFakeShell(page, { enabled: true, update: null, holdCheck: true });
    await page.goto('/');
    await page.getByRole('button', { name: 'حول البرنامج' }).click();
    const standing = page.getByTestId('about-version-status');
    await expect(page.getByTestId('about-updates')).toContainText('جارٍ البحث', {
      timeout: START_UP_CHECK_MS,
    });
    await expect(standing).toHaveAttribute('data-standing', 'unverified');
    await expect(standing).not.toContainText('أحدث');

    await page.evaluate(() => (window as unknown as { __answerCheck: () => void }).__answerCheck());
    await expect(standing).toHaveAttribute('data-standing', 'latest');
    await expect(standing).toContainText('أحدث إصدار');
  });

  test('a build without an updater shows nothing and never asks the server', async ({ page }) => {
    await installFakeShell(page, { enabled: false, update: NEWER });
    await page.goto('/');
    await page.waitForTimeout(START_UP_CHECK_MS / 2);
    await expect(page.locator(BANNER)).toHaveCount(0);
    expect(await invokes(page)).not.toContain('check_for_update');
    await page.getByRole('button', { name: 'حول البرنامج' }).click();
    await expect(page.getByRole('dialog')).toBeVisible();
    await expect(page.getByTestId('about-updates')).toHaveCount(0);
  });

  test('the web app has no update section in About, and does not claim to be the latest version', async ({
    page,
  }) => {
    await page.goto('/');
    await page.getByRole('button', { name: 'حول البرنامج' }).click();
    await expect(page.getByRole('dialog')).toBeVisible();
    await expect(page.getByTestId('about-updates')).toHaveCount(0);
    await expect(page.getByTestId('about-version-status')).toHaveAttribute('data-standing', 'unverified');
  });
});
