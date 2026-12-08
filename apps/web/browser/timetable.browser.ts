import { scanWcag22AaViolations } from '@davidvornholt/browser-testing/axe';
import type * as playwright from '@playwright/test';
import { appOrigin } from './addresses';
import { expect, test } from './fixtures';
import { createSessionCookies } from './sign-in';

// PaperSync keeps one timetable, so these journeys run one after another,
// after every other journey (see playwright.config.ts). The first starts from
// the timetable a new installation shows.
test.describe.configure({ mode: 'default' });

const conflictStatus = 409;
const forbiddenStatus = 403;
const redirectStatus = 307;
const plannerPath = /\/planner$/u;

test('the timetable can be edited with a keyboard, and dialogs and help close where they opened', async ({
  page,
}) => {
  await page.goto('/settings');
  const addSubject = page.getByRole('button', {
    name: 'Add subject',
    exact: true,
  });
  await addSubject.click();
  await expect(page.getByRole('dialog')).toBeVisible();
  expect(await scanWcag22AaViolations(page)).toEqual([]);
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog')).not.toBeVisible();
  await expect(addSubject).toBeFocused();

  const help = page
    .locator('summary')
    .filter({ hasText: 'How the plugin works' });
  const helpText = page.getByText('The plugin creates tasks with due dates.', {
    exact: false,
  });
  await help.focus();
  await page.keyboard.press('Enter');
  await expect(helpText).toBeVisible();
  expect(await scanWcag22AaViolations(page)).toEqual([]);
  await page.keyboard.press('Enter');
  await expect(helpText).not.toBeVisible();

  const edit = page.getByRole('button', {
    name: 'Edit Chemistry',
    exact: true,
  });
  const tooltip = page.getByRole('tooltip', {
    name: 'Edit Chemistry',
    exact: true,
  });
  await edit.focus();
  await expect(tooltip).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(tooltip).not.toBeVisible();
  await expect(edit).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('dialog')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(edit).toBeFocused();

  const add = page.getByRole('button', {
    name: 'Add Chemistry to Monday',
    exact: true,
  });
  const remove = page.getByRole('button', {
    name: 'Remove Chemistry from Monday',
    exact: true,
  });
  const saveStatus = page.getByRole('status', { name: 'Save status' });
  await add.click();
  await expect(remove).toBeVisible();
  await expect(
    page.getByRole('list', { name: 'Subjects on Monday' }),
  ).toContainText('Chemistry');
  // The edit autosaves after a pause. Scanning before the indicator settles
  // lets the status text change while Axe is still running.
  await expect(saveStatus).toContainText('Saved');
  expect(await scanWcag22AaViolations(page)).toEqual([]);
  await page.reload();
  await expect(remove).toBeVisible();
  await remove.click();
  await expect(remove).toHaveCount(0);
  await expect(add).toBeVisible();
  await expect(saveStatus).toContainText('Saved');
  await page.reload();
  await expect(add).toBeVisible();
});

const school = {
  subjects: [
    { id: 'demo-math', name: 'Mathematics' },
    { id: 'demo-arts', name: 'Arts' },
  ],
  timetable: [{ day: 'monday', subjectIds: ['demo-math'] }],
};

type StoredSettings = {
  readonly revision: string | null;
  readonly school: typeof school | null;
};

const storeDemoSchool = async (page: playwright.Page) => {
  const current: StoredSettings = await (
    await page.request.get('/api/settings')
  ).json();
  const write = await page.request.put('/api/settings', {
    headers: { origin: appOrigin },
    data: { revision: current.revision, school },
  });
  expect(write.ok(), await write.text()).toBe(true);
  const saved: StoredSettings = await write.json();
  return saved;
};

test('a saved timetable reaches another browser, autosaves edits, and rejects stale or cross-origin saves', async ({
  page,
  browser,
}) => {
  const saved = await storeDemoSchool(page);
  const second = await browser.newContext({ baseURL: appOrigin });
  try {
    await second.addCookies(await createSessionCookies());
    const secondPage = await second.newPage();
    await secondPage.goto('/planner');
    const mondayRow = secondPage.getByRole('listitem').filter({
      hasText: 'Mon',
    });
    await expect(
      mondayRow.getByText('Mathematics', { exact: true }),
    ).toBeVisible();
    await expect(mondayRow.getByText('Arts', { exact: true })).toHaveCount(0);
    expect(await scanWcag22AaViolations(secondPage)).toEqual([]);
    await secondPage.goto('/settings');
    await expect(
      secondPage.getByRole('button', { name: 'Add Arts to Monday' }),
    ).toBeVisible();
    await page.goto('/settings');
    await page.getByRole('button', { name: 'Add Arts to Monday' }).click();
    await expect(
      page.getByRole('status', { name: 'Save status' }),
    ).toContainText('Saved');
    await secondPage
      .getByRole('button', { name: 'Add Arts to Monday' })
      .click();
    await expect(
      secondPage.getByRole('status', { name: 'Save status' }),
    ).toContainText(
      'Your timetable changed in another browser. Reload before saving again.',
    );
    await secondPage.goto('/planner');
    await expect(
      secondPage
        .getByRole('listitem')
        .filter({ hasText: 'Mon' })
        .getByText('Arts', { exact: true }),
    ).toBeVisible();
    const stale = await second.request.put('/api/settings', {
      headers: { origin: appOrigin },
      data: { revision: saved.revision, school },
    });
    expect(stale.status()).toBe(conflictStatus);
    const crossOrigin = await second.request.put('/api/settings', {
      headers: { origin: 'https://untrusted.example' },
      data: { revision: saved.revision, school },
    });
    expect(crossOrigin.status()).toBe(forbiddenStatus);
    const anonymous = await browser.newContext({ baseURL: appOrigin });
    try {
      const response = await anonymous.request.get('/api/settings', {
        maxRedirects: 0,
      });
      expect(response.status()).toBe(redirectStatus);
    } finally {
      await anonymous.close();
    }
  } finally {
    await second.close();
  }
});

test('an edit made right before leaving Settings stays on screen and is saved', async ({
  page,
}) => {
  await storeDemoSchool(page);
  const navigation = page.getByRole('navigation', { name: 'Primary' });
  const removeArts = page.getByRole('button', {
    name: 'Remove Arts from Monday',
  });
  await page.goto('/settings');
  await page.getByRole('button', { name: 'Add Arts to Monday' }).click();
  // Leave within the autosave delay, then come back to the kept screen.
  await navigation.getByRole('link', { name: 'Planner' }).click();
  await expect(page).toHaveURL(plannerPath);
  await navigation.getByRole('link', { name: 'Settings' }).click();
  await expect(page.getByRole('status', { name: 'Save status' })).toContainText(
    'Saved',
  );
  await expect(removeArts).toBeVisible();
  await page.reload();
  await expect(removeArts).toBeVisible();
});

test('an edit made while a save is running is saved after leaving Settings', async ({
  page,
}) => {
  await storeDemoSchool(page);
  const navigation = page.getByRole('navigation', { name: 'Primary' });
  const firstSave = Promise.withResolvers<void>();
  const firstSaveHeld = Promise.withResolvers<void>();
  let saves = 0;
  await page.route('**/api/settings', async (route) => {
    if (route.request().method() !== 'PUT') {
      return route.fallback();
    }
    saves += 1;
    if (saves === 1) {
      firstSaveHeld.resolve();
      await firstSave.promise;
    }
    return route.fallback();
  });
  try {
    await page.goto('/settings');
    await page.getByRole('button', { name: 'Add Arts to Monday' }).click();
    await firstSaveHeld.promise;
    // The second edit waits for the running save, and the user leaves before
    // it finishes.
    await page
      .getByRole('button', { name: 'Remove Mathematics from Monday' })
      .click();
    const restoreMath = page.getByRole('button', {
      name: 'Add Mathematics to Monday',
    });
    await expect(restoreMath).toBeVisible();
    await navigation.getByRole('link', { name: 'Planner' }).click();
    await expect(page).toHaveURL(plannerPath);
    // The first save returns only after Settings is hidden.
    await expect(restoreMath).toBeHidden();
    firstSave.resolve();
    await expect
      .poll(async () => {
        const stored: StoredSettings = await (
          await page.request.get('/api/settings')
        ).json();
        return stored.school?.timetable;
      })
      .toEqual([{ day: 'monday', subjectIds: ['demo-arts'] }]);
    expect(saves).toBe(2);
  } finally {
    firstSave.resolve();
    await page.unrouteAll({ behavior: 'wait' });
  }
});
