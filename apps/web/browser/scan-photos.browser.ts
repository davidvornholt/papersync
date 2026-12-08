import { scanWcag22AaViolations } from '@davidvornholt/browser-testing/axe';
import type * as playwright from '@playwright/test';
import { expect, type FakeOllama, test } from './fixtures';
import {
  createPlannerImage,
  pickPhotos,
  plannerPhoto,
  sharePhotos,
  sheetPhotos,
  waitForServiceWorker,
} from './photos';

// The photos of a scan: from a second tab, pasted, still being prepared, or
// arriving while the scan is read or saved.

const read = {
  day: 'Monday',
  subject: 'Math',
  content: 'Exercises 1–3',
  dueDate: '2026-01-02',
};
const readSheet = (ollama: FakeOllama) =>
  ollama.answer({ weekId: '2026-W01', entries: [read], confidence: 1 });

// Saving clears every photo of the scan, so a photo whose homework the shown
// analysis did not read must block saving until all photos are analyzed.
const addedPhotoMessage = 'You added photos after this analysis.';

// Reads how many photos the browser keeps for the next visit.
const storedPhotoCount = (page: playwright.Page) =>
  page.evaluate(
    () =>
      new Promise<number>((resolve, reject) => {
        const open = indexedDB.open('papersync');
        open.onerror = () => reject(open.error);
        open.onsuccess = () => {
          const request = open.result
            .transaction('scan-draft')
            .objectStore('scan-draft')
            .get('pages');
          request.onsuccess = () => {
            resolve(Array.isArray(request.result) ? request.result.length : 0);
            open.result.close();
          };
          request.onerror = () => reject(request.error);
        };
      }),
  );
// How long a toast stays without being dismissed, set in ToastProvider.
const toastMilliseconds = 4000;

test('a second tab cannot overwrite photos the first tab added', async ({
  context,
}) => {
  const first = await context.newPage();
  const second = await context.newPage();
  for (const tab of [first, second]) {
    await tab.goto('/scan');
    await expect(tab.getByLabel('Select images from device')).toBeEnabled();
  }

  await pickPhotos(first, ['front.png', 'back.png']);
  await expect(sheetPhotos(first)).toHaveCount(2);
  await expect.poll(() => storedPhotoCount(first)).toBe(2);
  await pickPhotos(second, ['other.png']);
  await expect(sheetPhotos(second)).toHaveCount(1);
  const warning = second
    .getByRole('status')
    .filter({ hasText: 'This scan was changed in another tab or window' });
  await expect(warning).toBeVisible();
  expect(await scanWcag22AaViolations(second)).toEqual([]);
  expect(await storedPhotoCount(second)).toBe(2);
  // A tab left in the background must still warn when the user returns, so
  // the warning outlasts the usual 4-second toast until it is dismissed.
  await second.waitForTimeout(toastMilliseconds + 500);
  await expect(warning).toBeVisible();
  await warning.getByRole('button', { name: 'Dismiss' }).click();
  await expect(warning).toBeHidden();

  // The first tab's photos are kept, and reloading the second tab restores
  // them without making the first tab stale.
  await second.reload();
  await expect(sheetPhotos(second)).toHaveCount(2);
  await pickPhotos(first, ['last.png']);
  await expect(sheetPhotos(first)).toHaveCount(3);
  await first.reload();
  await expect(sheetPhotos(first)).toHaveCount(3);
});

const blobUrlPattern = /^blob:/u;

const pasteImage = (page: playwright.Page, image: string, selector = 'body') =>
  page.evaluate(
    async ({ data, targetSelector }) => {
      const blob = await (await fetch(data)).blob();
      const clipboardData = new DataTransfer();
      clipboardData.items.add(
        new File([blob], 'pasted-image', { type: blob.type }),
      );
      const event = new ClipboardEvent('paste', {
        clipboardData,
        bubbles: true,
        cancelable: true,
      });
      document.querySelector(targetSelector)?.dispatchEvent(event);
      return event.defaultPrevented;
    },
    { data: image, targetSelector: selector },
  );

test('a pasted image becomes a page, and pasting respects editing, analysis, and image types', async ({
  page,
  context,
  ollama,
}) => {
  ollama.answer('invalid model output');
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  await page.goto('/scan');
  await expect(
    page.getByRole('button', { name: 'Upload images' }),
  ).toBeEnabled();
  const week = '2026-W01';
  const image = await createPlannerImage(page, week);
  const nextImage = await createPlannerImage(page, '2026-W02');
  await page.evaluate(async (data) => {
    const blob = await (await fetch(data)).blob();
    await navigator.clipboard.write([new ClipboardItem({ [blob.type]: blob })]);
  }, image);
  await page.keyboard.press('Control+V');
  await expect(page.getByAltText('Page 1 of the sheet')).toHaveAttribute(
    'src',
    blobUrlPattern,
  );
  await expect(sheetPhotos(page)).toHaveCount(1);
  const analyze = page.getByRole('button', {
    name: 'Analyze photo',
    exact: true,
  });
  await expect(analyze).toBeEnabled();
  const weekToggle = page.getByText(
    'Week detected automatically when analyzing',
  );
  await expect(weekToggle).toBeVisible();
  expect(await scanWcag22AaViolations(page)).toEqual([]);

  await weekToggle.click();
  const weekInput = page.getByLabel('Week printed on the sheet');
  await weekInput.fill(week);
  await expect(weekInput).toHaveValue(week);
  expect(await pasteImage(page, nextImage, 'input[type=week]')).toBe(false);
  await expect(sheetPhotos(page)).toHaveCount(1);
  await expect(weekInput).toHaveValue(week);

  const textPastePrevented = await page.evaluate(() => {
    const clipboardData = new DataTransfer();
    clipboardData.setData('text/plain', 'Homework notes');
    const event = new ClipboardEvent('paste', {
      clipboardData,
      bubbles: true,
      cancelable: true,
    });
    document.body.dispatchEvent(event);
    return event.defaultPrevented;
  });
  expect(textPastePrevented).toBe(false);
  await expect(sheetPhotos(page)).toHaveCount(1);

  // The upload is held so the paste lands while it runs.
  const { promise: uploadHeld, resolve: releaseUpload } =
    Promise.withResolvers<void>();
  await page.route('**/api/scans', async (route) => {
    await uploadHeld;
    await route.fallback();
  });
  await analyze.click();
  await expect(page.getByRole('button', { name: 'Analyzing…' })).toBeDisabled();
  await expect(page.getByText('Uploading photos…')).toBeVisible();
  expect(await pasteImage(page, nextImage)).toBe(false);
  await expect(sheetPhotos(page)).toHaveCount(1);
  releaseUpload();
  await expect(
    page.getByText('Processing failed', { exact: true }),
  ).toBeVisible();
  expect(await pasteImage(page, nextImage)).toBe(true);
  await expect(sheetPhotos(page)).toHaveCount(2);
  await expect(weekInput).toHaveValue(week);

  expect(
    await pasteImage(
      page,
      'data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7',
    ),
  ).toBe(true);
  await expect(
    page.getByText('Choose a JPEG, PNG, or WebP image no larger than 40 MB.', {
      exact: true,
    }),
  ).toBeVisible();
  await expect(sheetPhotos(page)).toHaveCount(2);
  expect(await scanWcag22AaViolations(page)).toEqual([]);
});

const storedJobId = (page: playwright.Page) =>
  page.evaluate(
    () =>
      new Promise<unknown>((resolve) => {
        const opening = indexedDB.open('papersync');
        opening.onsuccess = () => {
          const reading = opening.result
            .transaction('scan-draft')
            .objectStore('scan-draft')
            .get('review');
          reading.onsuccess = () => {
            resolve((reading.result as { jobId?: unknown } | undefined)?.jobId);
            opening.result.close();
          };
        };
      }),
  );

test('a photo still being prepared blocks saving', async ({ page, ollama }) => {
  readSheet(ollama);
  // Preparing a photo waits until the test lets it finish.
  await page.addInitScript(() => {
    const decode = globalThis.createImageBitmap.bind(globalThis);
    const held = globalThis as unknown as {
      preparation?: Promise<void>;
    };
    const delayed = async (
      image: ImageBitmapSource,
      options?: ImageBitmapOptions,
    ) => {
      await held.preparation;
      return decode(image, options);
    };
    Object.assign(globalThis, { createImageBitmap: delayed });
  });
  await page.goto('/scan');
  await pickPhotos(page, ['front.png']);
  await page
    .getByRole('button', { name: 'Analyze photo', exact: true })
    .click();
  const approve = page.getByRole('button', { name: 'Approve and save' });
  await expect(approve).toBeEnabled();

  await page.evaluate(() => {
    const gate = Promise.withResolvers<void>();
    Object.assign(globalThis, {
      preparation: gate.promise,
      finishPreparation: gate.resolve,
    });
  });
  await page
    .getByLabel('Select images from device')
    .setInputFiles(await plannerPhoto(page, 'back.png'));
  await expect(page.getByText('Preparing photos…')).toBeVisible();
  await expect(approve).toBeDisabled();
  await page.evaluate(() =>
    (
      globalThis as unknown as { finishPreparation: () => void }
    ).finishPreparation(),
  );
  await expect(sheetPhotos(page)).toHaveCount(2);
  await expect(approve).toBeDisabled();
});

test('a photo shared during the analysis is analyzed before saving', async ({
  page,
  ollama,
}) => {
  readSheet(ollama);
  const answer = ollama.hold();
  await page.goto('/scan');
  await waitForServiceWorker(page);
  await pickPhotos(page, ['front.png']);
  await page
    .getByRole('button', { name: 'Analyze photo', exact: true })
    .click();
  await expect(page.getByText('Analyzing handwriting…')).toBeVisible();
  await expect.poll(() => storedJobId(page)).toEqual(expect.any(String));

  // The back of the sheet is shared to PaperSync while the front is read.
  await sharePhotos(page, ['back.png']);
  await expect(page.getByText('Added the shared photo.')).toBeVisible();
  await expect(sheetPhotos(page)).toHaveCount(2);

  answer();
  await expect(page.getByLabel('Task')).toHaveValue(read.content);
  const approve = page.getByRole('button', { name: 'Approve and save' });
  await expect(page.getByText(addedPhotoMessage)).toBeVisible();
  await expect(approve).toBeDisabled();
  await page.reload();
  await expect(page.getByText(addedPhotoMessage)).toBeVisible();
  await expect(approve).toBeDisabled();

  await page.getByRole('button', { name: 'Analyze 2 photos again' }).click();
  await expect(page.getByText(addedPhotoMessage)).toHaveCount(0);
  await expect(approve).toBeEnabled();
});

test('a photo scanned while saving stays in the scan', async ({
  page,
  ollama,
}) => {
  const week = '2026-W12';
  ollama.answer({
    weekId: week,
    entries: [{ ...read, content: 'Exercises 10–12', dueDate: '2026-03-17' }],
    confidence: 1,
  });
  const scanned = Promise.withResolvers<void>();
  const saved = Promise.withResolvers<void>();
  await page.goto('/scan');
  const scannedImage = await createPlannerImage(page, week);
  // Discovery, the scanner and saving are Server Actions posted to this page,
  // told apart by their arguments. A test runner's network has no scanner, so
  // the scanner's answers are made up; saving reaches the server once the
  // scan has arrived.
  await page.route('**/scan', async (route) => {
    const body = route.request().postData() ?? '';
    if (!route.request().headers()['next-action']) {
      return route.fallback();
    }
    if (body.includes('"subject"')) {
      await saved.promise;
      return route.fallback();
    }
    let result: unknown = {
      success: true,
      scanners: [
        {
          id: 'fixture',
          name: 'Fixture scanner',
          host: '192.0.2.1',
          port: 80,
          protocol: 'http',
          resourcePath: '/eSCL',
          capabilities: { colorModes: ['color'], documentFormats: [] },
        },
      ],
    };
    if (body.includes('"colorMode"')) {
      await scanned.promise;
      result = { success: true, imageData: scannedImage };
    } else if (body.includes('"resourcePath"')) {
      const source = {
        resolutions: [300],
        colorModes: ['color'],
        maxWidth: 2550,
        maxHeight: 3300,
      };
      result = {
        success: true,
        capabilities: {
          inputSources: ['Platen'],
          sourceCapabilities: Object.fromEntries(
            ['Platen', 'Adf'].map((name) => [name, source]),
          ),
          formats: ['image/jpeg'],
          maxWidth: 2550,
          maxHeight: 3300,
          minWidth: 1,
          minHeight: 1,
        },
      };
    }
    return route
      .fulfill({
        contentType: 'text/x-component',
        body: `0:{"a":"$@1","f":"","b":"test"}\n1:${JSON.stringify(result)}\n`,
      })
      .catch(() => undefined);
  });

  await pickPhotos(page, ['front.png'], week);
  await page
    .getByRole('button', { name: 'Analyze photo', exact: true })
    .click();
  const approve = page.getByRole('button', { name: 'Approve and save' });
  await expect(approve).toBeEnabled();

  // The back of the sheet is on the network scanner when saving starts.
  await page.getByText('Use a network scanner', { exact: true }).click();
  await page.getByRole('button', { name: 'Discover', exact: true }).click();
  await page.getByRole('button', { name: 'Fixture scanner' }).click();
  await page.getByRole('button', { name: 'Scan document' }).click();
  await approve.click();
  scanned.resolve();
  await expect(sheetPhotos(page)).toHaveCount(2);
  saved.resolve();

  await expect(
    page.getByText('1 tasks waiting for Super Productivity'),
  ).toBeVisible();
  await expect(sheetPhotos(page)).toHaveCount(1);
  await expect(approve).toHaveCount(0);
  await page.reload();
  await expect(sheetPhotos(page)).toHaveCount(1);
});
