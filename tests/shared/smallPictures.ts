import type { Locator, Page } from '@playwright/test';

/** A black picture, of the shape of the signature's box. */
export const blackPicture = (page: Page) =>
  page.evaluate(() => {
    const canvas = document.createElement('canvas');
    canvas.width = 300;
    canvas.height = 140;
    canvas.getContext('2d')!.fillRect(0, 0, 300, 140);
    return canvas.toDataURL('image/png');
  });

/** How many pixels of a part of a small picture are not white; -1 while another picture is taking its place. */
export const inkIn = (picture: Locator, part: readonly [number, number, number, number]) =>
  picture.evaluate(async (el, [left, top, right, bottom]) => {
    const img = el as HTMLImageElement;
    const isThere = await img.decode().then(
      () => true,
      () => false
    );
    if (!isThere) return -1;
    const canvas = document.createElement('canvas');
    canvas.width = img.naturalWidth;
    canvas.height = img.naturalHeight;
    const ctx = canvas.getContext('2d')!;
    ctx.drawImage(img, 0, 0);
    const { data } = ctx.getImageData(
      Math.round(left * canvas.width),
      Math.round(top * canvas.height),
      Math.max(1, Math.round((right - left) * canvas.width)),
      Math.max(1, Math.round((bottom - top) * canvas.height))
    );
    let dark = 0;
    for (let i = 0; i < data.length; i += 4) if (Math.min(data[i], data[i + 1], data[i + 2]) < 200) dark++;
    return dark;
  }, part);

/** Counts the pictures of pages that are made from here on: each is written out as one JPEG. */
export const countPictures = (page: Page) =>
  page.evaluate(() => {
    const w = window as unknown as { __made: number; __counting?: true };
    w.__made = 0;
    if (w.__counting) return;
    w.__counting = true;
    const write = HTMLCanvasElement.prototype.toDataURL;
    HTMLCanvasElement.prototype.toDataURL = function (type, quality) {
      if (type === 'image/jpeg') w.__made++;
      return write.call(this, type, quality);
    };
  });
export const picturesMade = (page: Page) =>
  page.evaluate(() => (window as unknown as { __made: number }).__made);
