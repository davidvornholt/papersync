import { scanWcag22AaViolations } from '@davidvornholt/browser-testing/axe';
import type * as playwright from '@playwright/test';
import { expect, type FakeOllama, test } from './fixtures';
import { pickPhotos, sheetPhotos } from './photos';

// A scan in progress lives in the browser until it is saved: its photos, the
// analysis the server runs for it, and the review. These journeys leave,
// reload, and come back while that happens. The browser stores each change a
// few milliseconds after it is made, and a reload within that time loses it,
// so each journey waits for the stored copy before it reloads.

const acceptedStatus = 202;

type StoredReview = {
  jobId: string | null;
  tasks: Array<string>;
};
const readStoredReview = (page: playwright.Page) =>
  page.evaluate(
    () =>
      new Promise<StoredReview>((resolve, reject) => {
        const open = indexedDB.open('papersync');
        open.onerror = () => reject(open.error);
        open.onsuccess = () => {
          const request = open.result
            .transaction('scan-draft')
            .objectStore('scan-draft')
            .get('review');
          request.onsuccess = () => {
            const stored = request.result as
              | { jobId: string | null; entries: Array<{ content: string }> }
              | undefined;
            open.result.close();
            resolve({
              jobId: stored?.jobId ?? null,
              tasks: stored?.entries.map(({ content }) => content) ?? [],
            });
          };
        };
      }),
  );
const read = {
  day: 'Monday',
  subject: 'Math',
  content: 'Exercises 1–3',
  dueDate: '2026-01-02',
};
const readSheet = (ollama: FakeOllama) =>
  ollama.answer({ weekId: '2026-W01', entries: [read], confidence: 1 });

test('front and back are analyzed together and survive leaving the page', async ({
  page,
  ollama,
}) => {
  readSheet(ollama);
  const answer = ollama.hold();
  await page.goto('/scan');
  await pickPhotos(page, ['front.png', 'back.png']);
  await expect(sheetPhotos(page)).toHaveCount(2);
  await page.getByRole('button', { name: 'Analyze 2 photos' }).click();
  await expect(page.getByText('Analyzing handwriting…')).toBeVisible();
  await expect.poll(() => ollama.requests.length).toBe(1);
  expect(ollama.requests[0]?.images).toHaveLength(2);
  await expect
    .poll(async () => (await readStoredReview(page)).jobId)
    .not.toBeNull();

  // The phone discards the tab while the server keeps analyzing.
  await page.reload();
  await expect(page.getByText('Analyzing handwriting…')).toBeVisible();
  await expect(sheetPhotos(page)).toHaveCount(2);
  expect(await scanWcag22AaViolations(page)).toEqual([]);
  answer();
  const task = page.getByLabel('Task');
  await expect(task).toHaveValue(read.content);
  expect(ollama.requests).toHaveLength(1);

  await task.fill('Exercises 1–4');
  await expect
    .poll(async () => (await readStoredReview(page)).tasks)
    .toEqual(['Exercises 1–4']);
  await page.reload();
  await expect(page.getByLabel('Task')).toHaveValue('Exercises 1–4');
  await expect(page.getByText('Sheet week: 2026-W01')).toBeVisible();
  await expect(
    page.getByRole('button', { name: 'Approve and save' }),
  ).toBeEnabled();

  await page.getByRole('button', { name: 'View page 2' }).click();
  const viewer = page.getByRole('dialog', { name: 'Page 2' });
  await expect(
    viewer.getByAltText('Page 2 of the sheet, full size'),
  ).toBeVisible();
  expect(await scanWcag22AaViolations(page)).toEqual([]);
  await page.keyboard.press('Escape');
  await page.getByRole('button', { name: 'Remove page 1' }).click();
  await expect(sheetPhotos(page)).toHaveCount(1);
  await page.getByRole('button', { name: 'Start over' }).click();
  // Observe the reset render before navigation can discard its state update.
  await expect(sheetPhotos(page)).toHaveCount(0);
  await expect(page.getByLabel('Task')).toHaveCount(0);
  await page.reload();
  await expect(page.getByRole('button', { name: 'Take photo' })).toBeVisible();
  await expect(page.getByLabel('Task')).toHaveCount(0);
});

test('cancelling stops the analysis on the server', async ({
  page,
  ollama,
}) => {
  readSheet(ollama);
  ollama.hold();
  await page.goto('/scan');
  await pickPhotos(page, ['sheet.png']);
  await page
    .getByRole('button', { name: 'Analyze photo', exact: true })
    .click();
  await expect(page.getByText('Analyzing handwriting…')).toBeVisible();
  const cancelled = page.waitForResponse(
    (response) =>
      response.request().method() === 'DELETE' &&
      response.url().includes('/api/scans/'),
  );
  await page.getByRole('button', { name: 'Cancel analysis' }).click();
  expect((await cancelled).ok()).toBe(true);
  const empty = page.getByText('Add photos of the sheet to see its homework');
  await expect(empty).toBeVisible();
  await expect
    .poll(async () => (await readStoredReview(page)).jobId)
    .toBeNull();
  await page.reload();
  await expect(empty).toBeVisible();
  await expect(
    page.getByRole('button', { name: 'Analyze photo', exact: true }),
  ).toBeEnabled();
});

const goTo = async (page: playwright.Page, name: string, path: string) => {
  await page.getByRole('link', { name, exact: true }).click();
  await expect(page).toHaveURL(path);
};

test('leaving Scan during the upload resumes the analysis on return', async ({
  page,
  ollama,
}) => {
  readSheet(ollama);
  const answer = ollama.hold();
  await page.goto('/scan');
  await pickPhotos(page, ['sheet.png']);
  // The upload is held until the person has left Scan.
  const upload = Promise.withResolvers<void>();
  await page.route('**/api/scans', async (route) => {
    await upload.promise;
    await route.fallback();
  });
  const submitted = page.waitForResponse(
    (response) =>
      response.url().endsWith('/api/scans') &&
      response.request().method() === 'POST',
  );
  await page
    .getByRole('button', { name: 'Analyze photo', exact: true })
    .click();
  await expect(page.getByText('Uploading photos…')).toBeVisible();
  await goTo(page, 'Settings', '/settings');
  upload.resolve();
  const submission = await submitted;
  expect(submission.status(), await submission.text()).toBe(acceptedStatus);
  await expect.poll(() => ollama.requests.length).toBe(1);
  answer();
  await goTo(page, 'Scan', '/scan');
  await expect(page.getByLabel('Task')).toHaveValue(read.content);
});

// Longer than the two seconds Scan waits before it unlocks without the draft.
const slowStoreMilliseconds = 2500;
const preparationDelayMilliseconds = 1000;
// Each read of the stored draft waits for the slow store as well.
const slowStoreTimeout = 10_000;
const camera = { width: 4000, height: 3000, fontSize: 160, margin: 200 };
const reduced = { width: 2048, height: 1536 };

const cameraPhoto = async (
  page: playwright.Page,
  name: string,
  background: 'white' | 'transparent' = 'white',
) => {
  const large = await page.evaluate(
    ({ width, height, fontSize, margin, transparent }) => {
      const canvas = document.createElement('canvas');
      canvas.width = width;
      canvas.height = height;
      const drawing = canvas.getContext('2d');
      if (drawing) {
        if (!transparent) {
          drawing.fillStyle = 'white';
          drawing.fillRect(0, 0, width, height);
        }
        drawing.fillStyle = 'black';
        drawing.font = `${fontSize}px sans-serif`;
        drawing.fillText('2026-W01 — Monday', margin, margin + fontSize);
      }
      return canvas.toDataURL('image/png');
    },
    { ...camera, transparent: background === 'transparent' },
  );
  return {
    name,
    mimeType: 'image/png',
    buffer: Buffer.from(large.split(',')[1] ?? '', 'base64'),
  };
};

// The sheet is mostly blank paper, so most stored pixels should be light.
type StoredPage = {
  type: string;
  width: number;
  height: number;
  mostlyLight: boolean;
};
const readStoredPages = (page: playwright.Page) =>
  page.evaluate(
    () =>
      new Promise<Array<StoredPage>>((resolve, reject) => {
        const open = indexedDB.open('papersync');
        open.onerror = () => reject(open.error);
        open.onsuccess = () => {
          const request = open.result
            .transaction('scan-draft')
            .objectStore('scan-draft')
            .get('pages');
          request.onsuccess = async () => {
            const stored = (request.result ?? []) as Array<{ image: Blob }>;
            const pages = await Promise.all(
              stored.map(async ({ image }) => {
                const bitmap = await createImageBitmap(image);
                const canvas = new OffscreenCanvas(bitmap.width, bitmap.height);
                const drawing = canvas.getContext('2d');
                drawing?.drawImage(bitmap, 0, 0);
                const pixels =
                  drawing?.getImageData(0, 0, bitmap.width, bitmap.height)
                    .data ?? new Uint8ClampedArray();
                let light = 0;
                for (let index = 0; index < pixels.length; index += 4) {
                  light += Number((pixels[index] ?? 0) > 200);
                }
                return {
                  type: image.type,
                  width: bitmap.width,
                  height: bitmap.height,
                  mostlyLight: light * 4 > pixels.length / 2,
                };
              }),
            );
            open.result.close();
            resolve(pages);
          };
        };
      }),
  );

test('large photos are reduced before upload, and transparent ones keep dark writing readable', async ({
  page,
}) => {
  await page.goto('/scan');
  const picker = page.getByLabel('Select images from device');
  await expect(picker).toBeEnabled();
  await picker.setInputFiles([
    await cameraPhoto(page, 'camera.png'),
    await cameraPhoto(page, 'transparent.png', 'transparent'),
  ]);
  await expect(sheetPhotos(page)).toHaveCount(2);
  await expect
    .poll(() => readStoredPages(page))
    .toEqual([
      { type: 'image/jpeg', ...reduced, mostlyLight: true },
      { type: 'image/jpeg', ...reduced, mostlyLight: true },
    ]);
});

// Preparing photos takes a moment on a phone; the journeys leave Scan during
// it. The page counts the photos it has finished decoding.
const delayPreparation = (context: playwright.BrowserContext) =>
  context.addInitScript((delay) => {
    const decode = globalThis.createImageBitmap.bind(globalThis);
    const delayed = (image: ImageBitmapSource, options?: ImageBitmapOptions) =>
      new Promise((resolve) => setTimeout(resolve, delay))
        .then(() => decode(image, options))
        .finally(() => {
          document.documentElement.dataset.decodedPhotos = String(
            Number(document.documentElement.dataset.decodedPhotos ?? 0) + 1,
          );
        });
    Object.assign(globalThis, { createImageBitmap: delayed });
  }, preparationDelayMilliseconds);

test('photos picked just before leaving Scan are kept', async ({
  page,
  context,
}) => {
  await delayPreparation(context);
  await page.goto('/scan');
  const picker = page.getByLabel('Select images from device');
  await expect(picker).toBeEnabled();
  await picker.setInputFiles([
    await cameraPhoto(page, 'front.png'),
    await cameraPhoto(page, 'back.png'),
  ]);
  await expect(page.getByText('Preparing photos…')).toBeVisible();
  await goTo(page, 'Settings', '/settings');
  // Both photos finish preparing and are stored while Scan is hidden, so the
  // phone may discard the tab before the person returns.
  await expect(page.locator('html')).toHaveAttribute(
    'data-decoded-photos',
    '2',
  );
  await expect.poll(async () => (await readStoredPages(page)).length).toBe(2);
  await page.reload();
  await goTo(page, 'Scan', '/scan');
  await expect(sheetPhotos(page)).toHaveCount(2);
});

test('a slow browser store does not lose the scan', async ({
  page,
  context,
}) => {
  await context.addInitScript((delay) => {
    const open = indexedDB.open.bind(indexedDB);
    indexedDB.open = (name, version) => {
      const request = open(name, version);
      let onSuccess: IDBOpenDBRequest['onsuccess'] = null;
      Object.defineProperty(request, 'onsuccess', {
        configurable: true,
        get: () => onSuccess,
        set: (handler: IDBOpenDBRequest['onsuccess']) => {
          onSuccess = handler;
        },
      });
      request.addEventListener('success', (event) => {
        setTimeout(() => onSuccess?.call(request, event), delay);
      });
      return request;
    };
  }, slowStoreMilliseconds);
  await page.goto('/scan');
  await pickPhotos(page, ['sheet.png']);
  await expect(sheetPhotos(page)).toHaveCount(1);
  await expect
    .poll(async () => (await readStoredPages(page)).length, {
      timeout: slowStoreTimeout,
    })
    .toBe(1);
  await page.reload();
  await expect(sheetPhotos(page)).toHaveCount(1, {
    timeout: slowStoreTimeout,
  });
});

test('a photo added while Scan is hidden is analyzed before saving', async ({
  page,
  context,
  ollama,
}) => {
  await delayPreparation(context);
  readSheet(ollama);
  await page.goto('/scan');
  await pickPhotos(page, ['front.png']);
  await page
    .getByRole('button', { name: 'Analyze photo', exact: true })
    .click();
  await expect(page.getByLabel('Task')).toHaveValue(read.content);

  // The back of the sheet joins after the front was read, while the person
  // is on another page. Saving would clear both photos although only the
  // front's homework was read.
  await pickPhotos(page, ['back.png']);
  await goTo(page, 'Settings', '/settings');
  await expect(page.locator('html')).toHaveAttribute(
    'data-decoded-photos',
    '2',
  );
  await expect.poll(async () => (await readStoredPages(page)).length).toBe(2);
  await page.reload();
  await goTo(page, 'Scan', '/scan');
  await expect(sheetPhotos(page)).toHaveCount(2);
  // Scan has restored the draft once it offers the new analysis.
  await expect(
    page.getByRole('button', { name: 'Analyze 2 photos again' }),
  ).toBeEnabled();
  await expect(
    page.getByRole('button', { name: 'Approve and save' }),
  ).toBeDisabled();
});
