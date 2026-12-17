import AxeBuilder from '@axe-core/playwright';
import { scanWcag22AaViolations } from '@davidvornholt/browser-testing/axe';
import { managedOrigin } from './addresses';
import { expect, test as it, test } from './fixtures';

const timetable = ['monday', 'tuesday', 'wednesday', 'thursday', 'friday'].map(
  (day) => ({
    day,
    subjectIds: ['math'],
  }),
);
const removeMath = /^Remove Math from /u;
const signInProblem = /Check your connection and sign-in/u;
const school = { subjects: [{ id: 'math', name: 'Math' }], timetable };

// The main server's timetable must stay empty for the other journeys. On
// the managed server, the first planner to start saves the shared timetable.
test.use({ baseURL: managedOrigin });
const conflictStatus = 409;
test.beforeEach(async ({ page }) => {
  const write = await page.request.put('/api/settings', {
    headers: { origin: managedOrigin },
    data: { revision: null, school },
  });
  const saved =
    write.status() === conflictStatus
      ? await page.request.get('/api/settings')
      : write;
  expect(saved.ok(), await saved.text()).toBe(true);
  expect(await saved.json()).toMatchObject({ school });
});

for (const timezoneId of ['Europe/Berlin', 'America/Los_Angeles']) {
  test.describe(`${timezoneId}`, () => {
    it.use({ timezoneId });
    for (const date of ['2026-09-08T12:00:00', '2025-12-30T12:00:00']) {
      it(`Tuesday exceptions stay on Tuesday on ${date}`, async ({ page }) => {
        await page.clock.setFixedTime(new Date(date));
        await page.goto('/planner');
        const tuesday = page
          .getByRole('listitem')
          .filter({ has: page.getByText('Tue', { exact: true }) });
        const monday = page
          .getByRole('listitem')
          .filter({ has: page.getByText('Mon', { exact: true }) });
        const exceptionButton = tuesday.getByRole('button');
        await exceptionButton.click();
        const dialog = page.getByRole('dialog');
        await expect(dialog).toContainText('Tuesday');
        await dialog.getByLabel('Reason (optional)').fill('Museum visit');
        await dialog.getByRole('button', { name: removeMath }).click();
        expect(await scanWcag22AaViolations(page)).toEqual([]);
        await dialog
          .getByRole('button', { name: 'Add exception', exact: true })
          .click();
        await expect(tuesday).toContainText('Museum visit');
        await expect(tuesday).toContainText('No classes');
        await expect(monday).not.toContainText('Museum visit');
        await expect(monday).toContainText('Math');
        const savedExceptionAccessibility = await new AxeBuilder({ page })
          .withRules(['label-content-name-mismatch'])
          .analyze();
        expect(savedExceptionAccessibility.violations).toEqual([]);
        await expect(exceptionButton).toHaveAccessibleName(
          'Edit exception for Tuesday',
        );
        await exceptionButton.click();
        await expect(dialog.getByLabel('Reason (optional)')).toHaveValue(
          'Museum visit',
        );
        await dialog.getByLabel('Reason (optional)').fill('Museum trip');
        await dialog.getByRole('button', { name: 'Save changes' }).click();
        await expect(tuesday).toContainText('Museum trip');
        const { promise: generationHeld, resolve: releaseGeneration } =
          Promise.withResolvers<void>();
        let requests = 0;
        await page.route('**/api/planner', async (route) => {
          requests += 1;
          if (requests === 1) {
            await generationHeld;
          }
          const payload = route.request().postDataJSON();
          expect(payload.timetable).toEqual(
            timetable.map((day) =>
              day.day === 'tuesday' ? { ...day, subjectIds: [] } : day,
            ),
          );
          await route.fallback();
        });
        await page
          .getByRole('button', { name: 'Generate PDF', exact: true })
          .click();
        await expect(
          page.getByText('Generating PDF…', { exact: true }),
        ).toBeVisible();
        await exceptionButton.click();
        await dialog
          .getByLabel('Reason (optional)')
          .fill('Museum trip, updated');
        await dialog.getByRole('button', { name: 'Save changes' }).click();
        const staleResponse = page.waitForResponse('**/api/planner');
        releaseGeneration();
        await staleResponse;
        await expect(
          page.getByText('Review the schedule, then generate your PDF'),
        ).toBeVisible();
        await expect(
          page.getByRole('button', { name: 'Download', exact: true }),
        ).toHaveCount(0);
        await page
          .getByRole('button', { name: 'Generate PDF', exact: true })
          .click();
        await expect(
          page.getByRole('button', { name: 'Download', exact: true }),
        ).toBeVisible();
        await exceptionButton.click();
        await dialog
          .getByRole('button', { name: 'Remove exception', exact: true })
          .click();
        await expect(tuesday).not.toContainText('Museum trip');
        await expect(tuesday).toContainText('Math');
        await expect(
          tuesday.getByRole('button', { name: 'Exception for Tuesday' }),
        ).toBeVisible();
        await expect(
          page.getByRole('button', { name: 'Download', exact: true }),
        ).toHaveCount(0);
        expect(await scanWcag22AaViolations(page)).toEqual([]);
      });
    }
  });
}

test('reports an expired sign-in instead of blaming the timetable', async ({
  page,
  context,
}) => {
  await page.goto('/planner');
  const generate = page.getByRole('button', {
    name: 'Generate PDF',
    exact: true,
  });
  await expect(generate).toBeEnabled();
  await context.clearCookies();
  await generate.click();
  await expect(page.getByText(signInProblem)).toBeVisible();
});
