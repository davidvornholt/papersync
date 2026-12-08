import { scanWcag22AaViolations } from '@davidvornholt/browser-testing/axe';
import type * as playwright from '@playwright/test';
import { expect, test } from './fixtures';
import {
  pickPhotos,
  plannerPhoto,
  sharePhotos,
  sheetPhotos,
  waitForServiceWorker,
} from './photos';

// The installed app on a phone: photos shared to it from another app, and
// the notification it sends when an analysis finishes while the person is
// elsewhere.

const seeOther = 303;

test('photos shared to PaperSync become pages of the scan', async ({
  page,
}) => {
  await page.goto('/scan');
  await waitForServiceWorker(page);
  await sharePhotos(page, ['front.png', 'back.png']);
  await expect(page).toHaveURL('/scan');
  await expect(sheetPhotos(page)).toHaveCount(2);
  await expect(page.getByText('Added 2 shared photos.')).toBeVisible();
  expect(await scanWcag22AaViolations(page)).toEqual([]);
  await page.reload();
  await expect(sheetPhotos(page)).toHaveCount(2);
});

// Without the service worker, the share's form reaches the server, which
// can't keep the photos for the browser.
test('a share that reaches the server asks for the photos again', async ({
  page,
}) => {
  const response = await page.request.post('/share-target', {
    multipart: { page: await plannerPhoto(page, 'sheet.png') },
    maxRedirects: 0,
  });
  expect(response.status()).toBe(seeOther);
  expect(response.headers().location).toBe('/scan?shared=failed');
  await page.goto('/scan?shared=failed');
  await expect(
    page.getByText(
      'PaperSync could not receive the shared photos. Share them again.',
    ),
  ).toBeVisible();
  await expect(page).toHaveURL('/scan');
});

// Headless Chromium denies notifications even when granted, so these tests
// stand in for the browser's permission and system notification.
const stubNotifications = (
  page: playwright.Page,
  permission: NotificationPermission,
) =>
  page.addInitScript((initial) => {
    let current = initial;
    const shown: Array<{ title: string; body?: string }> = [];
    Object.assign(globalThis, { shownNotifications: shown });
    Object.defineProperty(Notification, 'permission', { get: () => current });
    Notification.requestPermission = () => {
      current = 'granted';
      return Promise.resolve(current);
    };
    ServiceWorkerRegistration.prototype.showNotification = (title, options) => {
      shown.push({ title, body: options?.body });
      return Promise.resolve();
    };
  }, permission);

const shownNotifications = (page: playwright.Page) =>
  page.evaluate(
    () =>
      (globalThis as unknown as { shownNotifications: Array<unknown> })
        .shownNotifications,
  );

const startAnalysis = async (page: playwright.Page) => {
  await pickPhotos(page, ['sheet.png']);
  await page
    .getByRole('button', { name: 'Analyze photo', exact: true })
    .click();
};

const reading = {
  weekId: '2026-W01',
  confidence: 1,
  entries: [
    {
      day: 'Monday',
      subject: 'Math',
      content: 'Exercises 1–3',
      dueDate: '2026-01-02',
    },
  ],
};

test('analysis offers a notification and sends it while PaperSync is away', async ({
  page,
  ollama,
}) => {
  ollama.answer(reading);
  const answer = ollama.hold();
  await stubNotifications(page, 'default');
  await page.goto('/scan');
  await waitForServiceWorker(page);
  await startAnalysis(page);
  const notify = page.getByRole('button', { name: 'Notify me when it’s done' });
  await expect(notify).toBeVisible();
  expect(await scanWcag22AaViolations(page)).toEqual([]);
  await notify.click();
  await expect(
    page.getByText('PaperSync will notify you if you’re in another app', {
      exact: false,
    }),
  ).toBeVisible();
  // The person switches to another app.
  await page.evaluate(() =>
    Object.defineProperty(document, 'visibilityState', {
      configurable: true,
      get: () => 'hidden',
    }),
  );
  answer();
  await expect
    .poll(() => shownNotifications(page))
    .toEqual([
      {
        title: 'Homework ready to review',
        body: 'Review 1 new or changed entries',
      },
    ]);
});

test('no notification appears while Scan is on screen', async ({
  page,
  ollama,
}) => {
  ollama.answer(reading);
  const answer = ollama.hold();
  await stubNotifications(page, 'granted');
  await page.goto('/scan');
  await waitForServiceWorker(page);
  await startAnalysis(page);
  await expect(page.getByText('Analyzing handwriting…')).toBeVisible();
  await expect(
    page.getByRole('button', { name: 'Notify me when it’s done' }),
  ).toHaveCount(0);
  answer();
  await expect(page.getByLabel('Task')).toHaveValue('Exercises 1–3');
  expect(await shownNotifications(page)).toEqual([]);
});
