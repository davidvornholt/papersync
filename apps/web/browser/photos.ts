import type * as playwright from '@playwright/test';
import { expect } from '@playwright/test';

/** Draws a page of the paper planner, as a PNG data URL, in the browser. */
export const createPlannerImage = (page: playwright.Page, week = '2026-W01') =>
  page.evaluate((printedWeek) => {
    const width = 500;
    const height = 300;
    const textLeft = 24;
    const headingTop = 48;
    const entryTop = 100;
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const drawing = canvas.getContext('2d');
    if (drawing) {
      drawing.fillStyle = 'white';
      drawing.fillRect(0, 0, canvas.width, canvas.height);
      drawing.fillStyle = 'black';
      drawing.font = '24px sans-serif';
      drawing.fillText(`${printedWeek} — Monday`, textLeft, headingTop);
      drawing.fillText('Math: Exercises 1–3', textLeft, entryTop);
    }
    return canvas.toDataURL('image/png');
  }, week);

/** A photo of a planner page, ready for a file input. */
export const plannerPhoto = async (
  page: playwright.Page,
  name: string,
  week = '2026-W01',
) => ({
  name,
  mimeType: 'image/png',
  buffer: Buffer.from(
    (await createPlannerImage(page, week)).split(',')[1] ?? '',
    'base64',
  ),
});

/** Picks photos with the file picker once Scan accepts them. */
export const pickPhotos = async (
  page: playwright.Page,
  names: ReadonlyArray<string>,
  week = '2026-W01',
) => {
  const picker = page.getByLabel('Select images from device');
  await expect(picker).toBeEnabled();
  await picker.setInputFiles(
    await Promise.all(names.map((name) => plannerPhoto(page, name, week))),
  );
};

export const sheetPhotos = (page: playwright.Page) =>
  page.getByRole('list', { name: 'Photos of the sheet' }).getByRole('listitem');

/** Android shares photos by posting the manifest's share target form. */
export const sharePhotos = async (
  page: playwright.Page,
  names: ReadonlyArray<string>,
) => {
  await page.evaluate(() => {
    const form = document.createElement('form');
    form.id = 'share';
    form.method = 'post';
    form.action = '/share-target';
    form.enctype = 'multipart/form-data';
    const input = document.createElement('input');
    input.type = 'file';
    input.name = 'page';
    input.multiple = true;
    input.setAttribute('aria-label', 'Shared photos');
    form.append(input);
    document.body.append(form);
  });
  await page
    .getByLabel('Shared photos')
    .setInputFiles(
      await Promise.all(names.map((name) => plannerPhoto(page, name))),
    );
  await page
    .locator('form#share')
    .evaluate((form) => (form as HTMLFormElement).submit());
};

export const waitForServiceWorker = (page: playwright.Page) =>
  page.waitForFunction(() => navigator.serviceWorker.controller !== null);

// Preparing photos takes a moment on a phone, and the journeys leave Scan
// during it. `holdPreparation` keeps photos picked from then on in
// preparation until `releasePreparation`, so they finish while Scan is hidden.
type HeldPreparation = { hold: () => void; release: () => void };
export const preparationControls = (context: playwright.BrowserContext) =>
  context.addInitScript(() => {
    const decode = globalThis.createImageBitmap.bind(globalThis);
    let held = Promise.withResolvers<void>();
    held.resolve();
    const controls: HeldPreparation = {
      hold: () => {
        held = Promise.withResolvers<void>();
      },
      release: () => held.resolve(),
    };
    Object.assign(globalThis, {
      preparation: controls,
      createImageBitmap: (
        image: ImageBitmapSource,
        options?: ImageBitmapOptions,
      ) => held.promise.then(() => decode(image, options)),
    });
  });
export const holdPreparation = (page: playwright.Page) =>
  page.evaluate(() =>
    (
      globalThis as unknown as { preparation: HeldPreparation }
    ).preparation.hold(),
  );
export const releasePreparation = (page: playwright.Page) =>
  page.evaluate(() =>
    (
      globalThis as unknown as { preparation: HeldPreparation }
    ).preparation.release(),
  );
