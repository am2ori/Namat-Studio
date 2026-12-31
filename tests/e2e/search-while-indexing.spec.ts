import { expect, test } from '@playwright/test';
import { makeSamplePdf, openPdf } from './helpers';

/**
 * The text of a long document is read in the background, in batches. A query typed just after the last batch arrived,
 * before React ran the effects of that moment, used to find nothing until the next key. The test holds back the two
 * places where the page lets other work in, so this order is staged and not left to chance.
 */
type Held = Window & {
  __lastCommit: number;
  __indexArrived?: boolean;
  __finishIndex: () => void;
  __release: () => void;
};

test('a query typed as the text of the document arrives finds what is there', async ({ page }) => {
  await page.addInitScript(() => {
    const w = window as unknown as Held & { __REACT_DEVTOOLS_GLOBAL_HOOK__: unknown };
    let holding = false;
    const held: (() => void)[] = [];

    // Between two batches of pages the text reader waits for the browser to be idle: it waits for the test instead.
    const batches: (() => void)[] = [];
    window.requestIdleCallback = ((next: () => void) => batches.push(next)) as typeof requestIdleCallback;
    w.__finishIndex = () => batches.splice(0).forEach((next) => next());

    // React's scheduler runs on a message channel and lets other work in when its time is up.
    const RealChannel = window.MessageChannel;
    window.MessageChannel = class extends RealChannel {
      constructor() {
        super();
        const send = this.port2.postMessage.bind(this.port2);
        this.port2.postMessage = (message: unknown) => {
          if (holding) held.push(() => send(message));
          else send(message);
        };
      }
    };
    const now = performance.now.bind(performance);
    let skew = 0;
    performance.now = () => now() + (holding ? (skew += 10) : skew);

    // Told by React after each commit: hold everything from the one that brings the text of all eleven pages.
    type Fiber = { memoizedProps?: { allPagesTextMap?: unknown }; child?: Fiber; sibling?: Fiber };
    const hasAllText = (fiber: Fiber | undefined): boolean => {
      if (!fiber) return false;
      const map = fiber.memoizedProps?.allPagesTextMap;
      if (map instanceof Map && map.size === 11) return true;
      return hasAllText(fiber.child) || hasAllText(fiber.sibling);
    };
    w.__REACT_DEVTOOLS_GLOBAL_HOOK__ = {
      supportsFiber: true,
      inject: () => 1,
      onCommitFiberRoot: (_id: number, root: { current: Fiber }) => {
        w.__lastCommit = now();
        if (!w.__indexArrived && hasAllText(root.current)) {
          holding = true;
          w.__indexArrived = true;
        }
      },
      onCommitFiberUnmount: () => {},
      onPostCommitFiberRoot: () => {},
      checkDCE: () => {},
    };
    w.__release = () => {
      holding = false;
      held.splice(0).forEach((go) => go());
    };
  });

  await openPdf(page, await makeSamplePdf(11), 'sample.pdf', 11);
  await page.getByRole('button', { name: 'بحث', exact: true }).click();
  const box = page.getByPlaceholder('ابحث عن أي كلمة داخل المستند...');
  await box.waitFor();
  // Pages and thumbnails are drawn when React has had nothing to do for a while: nothing else is under way then.
  await page.waitForFunction(() => performance.now() - (window as unknown as Held).__lastCommit > 500);

  await page.evaluate(() => (window as unknown as Held).__finishIndex());
  await page.waitForFunction(() => (window as unknown as Held).__indexArrived);
  await box.fill('Sample');
  await page.evaluate(() => (window as unknown as Held).__release());

  await expect(page.getByTestId('search-counter')).toHaveText('1 من 11');
});
