import { scanWcag22AaViolations } from '@davidvornholt/browser-testing/axe';
import { mobileDeviceTag } from '@davidvornholt/browser-testing/playwright-config';
import type { Page } from '@playwright/test';
import { expect, test } from './fixtures';
import { pickPhotos, sheetPhotos } from './photos';

// Reading a sheet and reviewing what the model read, through PaperSync's own
// analysis and saving. Saved homework belongs to its week, so each journey
// that saves uses a week of its own and stays apart from the others.

const analyzeButton = /^Analyze photo/u;

const entry = (content: string, dueDate: string | null = '2026-01-02') => ({
  day: 'Monday',
  subject: 'Math',
  content,
  dueDate,
});

const analyze = (page: Page) =>
  page.getByRole('button', { name: analyzeButton }).click();

test('an older sheet retains its week and supports review, empty scans, and extraction errors', async ({
  page,
  ollama,
}) => {
  const week = '2026-W01';
  const read = entry('Exercises 1–3');
  ollama.answer({ weekId: week, entries: [read], confidence: 1 });
  await page.goto('/scan');
  await pickPhotos(page, ['older-sheet.png'], week);
  await analyze(page);
  await expect(page.getByText(`Sheet week: ${week}`)).toBeVisible();
  await expect(page.getByLabel('Task')).toHaveValue(read.content);
  await expect(page.getByLabel('Due date')).toHaveValue(read.dueDate ?? '');
  await page.getByLabel('Due date').fill('2026-01-05');
  await expect(page.getByLabel('Due date')).toHaveValue('2026-01-05');
  expect(await scanWcag22AaViolations(page)).toEqual([]);

  ollama.answer({ weekId: week, entries: [], confidence: 1 });
  await analyze(page);
  await expect(page.getByText('No new entries detected')).toBeVisible();
  await expect(
    page.getByRole('button', { name: 'Approve and save' }),
  ).toHaveCount(0);
  expect(await scanWcag22AaViolations(page)).toEqual([]);

  ollama.answer('invalid model output');
  await analyze(page);
  await expect(
    page.getByText('Processing failed', { exact: true }),
  ).toBeVisible();
  expect(await scanWcag22AaViolations(page)).toEqual([]);
});

test(
  'a sheet uses OCR for its week and only asks for unreadable weeks',
  {
    tag: mobileDeviceTag,
  },
  async ({ page, ollama, isMobile }) => {
    const read = entry('Exercises 1–3');
    ollama.answer({ weekId: '2026-W01', entries: [read], confidence: 1 });
    await page.goto('/scan');
    await pickPhotos(page, ['printed-week.png']);
    const process = page.getByRole('button', { name: analyzeButton });
    await expect(process).toBeEnabled();
    await process.click();
    await expect(page.getByText('Sheet week: 2026-W01')).toBeVisible();
    const approve = page.getByRole('button', { name: 'Approve and save' });
    await expect(approve).toBeEnabled();
    expect(await scanWcag22AaViolations(page)).toEqual([]);

    await page.getByRole('button', { name: 'Start over' }).click();
    await expect(
      page.getByRole('button', { name: 'Take photo', exact: true }),
    ).toBeVisible();
    await expect(page.getByLabel('Task')).toHaveCount(0);
    ollama.answer({
      weekId: null,
      entries: [{ ...read, dueDate: null }],
      confidence: 1,
    });
    await pickPhotos(page, ['unreadable-week.png']);
    await process.click();
    await expect(approve).toBeDisabled();
    const requestsBeforeCorrection = ollama.requests.length;
    const homework = page.getByLabel('Task');
    await homework.fill('Exercises 1–4, corrected');
    await page.getByLabel('Due date').fill('2026-01-06');
    const weekInput = page.getByLabel('Week printed on the sheet');
    await expect(weekInput).toBeVisible();
    await weekInput.focus();
    // On desktop, native week inputs emit a change for the partial year while
    // typing. Under mobile emulation Chromium draws the field as one control that
    // opens the system picker, with no segments for the keyboard to edit, so
    // there the same values are filled instead.
    if (isMobile) {
      await weekInput.fill('0002-W01');
    } else {
      await page.keyboard.type('01');
      await page.keyboard.press('ArrowRight');
      await page.keyboard.press('2');
    }
    await expect(weekInput).toHaveValue('0002-W01');
    await expect(homework).toHaveValue('Exercises 1–4, corrected');
    await expect(approve).toBeDisabled();
    await expect(page.getByText('Sheet week: 0002-W01')).toBeVisible();
    await expect(
      page.locator('details').filter({ has: weekInput }),
    ).toHaveAttribute('open', '');
    await expect(weekInput).toBeFocused();
    if (isMobile) {
      await weekInput.fill('2026-W01');
    } else {
      await page.keyboard.type('026');
    }
    await expect(weekInput).toHaveValue('2026-W01');
    await expect(weekInput).toBeFocused();
    await expect(approve).toBeDisabled();
    // A lost connection is forced once; the server would have answered.
    await page.route('**/scan', (route) => route.abort(), { times: 1 });
    await page
      .getByRole('button', { name: 'Use this week', exact: true })
      .click();
    const failure = page
      .getByRole('alert')
      .filter({ hasText: 'PaperSync could not complete' });
    await expect(failure).toContainText(
      'PaperSync could not complete the request',
    );
    await failure.getByRole('button', { name: 'Dismiss', exact: true }).click();
    await expect(homework).toHaveValue('Exercises 1–4, corrected');
    await expect(approve).toBeDisabled();
    await page
      .getByRole('button', { name: 'Use this week', exact: true })
      .click();
    await expect(approve).toBeEnabled();
    await expect(homework).toHaveValue('Exercises 1–4, corrected');
    await expect(page.getByLabel('Due date')).toHaveValue('2026-01-06');
    expect(ollama.requests).toHaveLength(requestsBeforeCorrection);
    expect(await scanWcag22AaViolations(page)).toEqual([]);
    await expect(
      page.getByRole('button', { name: 'Dismiss', exact: true }),
    ).toHaveCount(0);
  },
);

test('rescans collapse saved homework and allow deliberate corrections without losing typing focus', async ({
  page,
  ollama,
}) => {
  const week = '2026-W10';
  const saved = entry('Exercises 4–6', '2026-03-03');
  // Saved with a due date corrected from the one the scan reads.
  const savedDueDate = '2026-03-05';
  const added = entry('An additional assignment', '2026-03-03');
  const approve = page.getByRole('button', { name: 'Approve and save' });
  ollama.answer({ weekId: week, entries: [saved], confidence: 1 });
  await page.goto('/scan');
  await pickPhotos(page, ['first-scan.png'], week);
  await analyze(page);
  await page.getByLabel('Due date').fill(savedDueDate);
  await approve.click();
  await expect(
    page.getByText('1 tasks waiting for Super Productivity', { exact: false }),
  ).toBeVisible();

  ollama.answer({ weekId: week, entries: [saved, added], confidence: 1 });
  await pickPhotos(page, ['rescan.png'], week);
  await analyze(page);
  await expect(page.getByLabel('Task')).toHaveCount(1);
  await expect(page.getByLabel('Task')).toHaveValue(added.content);
  await expect(approve).toBeEnabled();
  const savedEntries = page.getByText('1 already saved — show entries');
  await savedEntries.click();
  await expect(page.getByText(saved.content, { exact: true })).toBeVisible();
  const savedLine = page.getByText(`Monday · Math · Due ${savedDueDate}`);
  await expect(savedLine).toBeVisible();
  await page.reload();
  await savedEntries.click();
  await expect(savedLine).toBeVisible();
  expect(await scanWcag22AaViolations(page)).toEqual([]);
  await page.getByRole('button', { name: 'Review entry', exact: true }).click();
  await expect(page.getByLabel('Due date').first()).toHaveValue(savedDueDate);
  const correction = page.getByLabel('Task').first();
  await correction.fill('Corrected');
  await correction.press('End');
  await page.keyboard.type(' homework');
  await expect(correction).toHaveValue('Corrected homework');
  await expect(correction).toBeFocused();

  ollama.answer({ weekId: week, entries: [saved], confidence: 1 });
  await analyze(page);
  await expect(
    page.getByText('All recognized homework is already saved.'),
  ).toBeVisible();
  await expect(approve).toBeDisabled();
  await expect(page.getByLabel('Task')).toHaveCount(0);
  expect(await scanWcag22AaViolations(page)).toEqual([]);
});

test('review retains informational entries and only saves entries not explicitly removed', async ({
  page,
  ollama,
}) => {
  const week = '2026-W11';
  const homework = entry('Exercises 7–9', '2026-03-10');
  const reference = entry('Exam topics: chapters 3–5', '2026-03-10');
  const unwanted = entry('Bring an umbrella', '2026-03-10');
  const reading = {
    weekId: week,
    entries: [homework, reference, unwanted],
    confidence: 1,
  };
  ollama.answer(reading);
  await page.goto('/scan');
  await pickPhotos(page, ['all-entries.png'], week);
  await analyze(page);
  await expect(page.getByLabel('Task')).toHaveCount(3);
  await expect(page.getByLabel('Task').nth(1)).toHaveValue(reference.content);
  await page
    .getByRole('button', {
      name: `Remove entry: ${unwanted.content}`,
      exact: true,
    })
    .click();
  await expect(page.getByLabel('Task')).toHaveCount(2);
  await expect(
    page.getByText('2 new or changed tasks will be queued', { exact: false }),
  ).toBeVisible();
  expect(await scanWcag22AaViolations(page)).toEqual([]);
  await page.getByRole('button', { name: 'Approve and save' }).click();
  await expect(
    page.getByText('2 tasks waiting for Super Productivity.', { exact: false }),
  ).toBeVisible();

  // Reading the sheet again shows what was saved: the two kept entries, and
  // not the removed one.
  await pickPhotos(page, ['all-entries-again.png'], week);
  await analyze(page);
  await expect(page.getByText('2 already saved — show entries')).toBeVisible();
  await expect(page.getByLabel('Task')).toHaveCount(1);
  await expect(page.getByLabel('Task')).toHaveValue(unwanted.content);
});

test('a photo added after the analysis is analyzed before saving', async ({
  page,
  ollama,
}) => {
  const read = entry('Exercises 1–3');
  ollama.answer({ weekId: '2026-W01', entries: [read], confidence: 1 });
  await page.goto('/scan');
  await pickPhotos(page, ['front.png']);
  await analyze(page);
  await expect(page.getByLabel('Task')).toHaveValue(read.content);
  const approve = page.getByRole('button', { name: 'Approve and save' });
  await expect(approve).toBeEnabled();

  // The back of the sheet joins after the front was read. Saving now would
  // clear both photos although only the front's homework was read.
  await pickPhotos(page, ['back.png']);
  await expect(sheetPhotos(page)).toHaveCount(2);
  await expect(approve).toBeDisabled();
  expect(await scanWcag22AaViolations(page)).toEqual([]);
  await page.reload();
  await expect(sheetPhotos(page)).toHaveCount(2);
  await expect(approve).toBeDisabled();

  const requestsBefore = ollama.requests.length;
  await page.getByRole('button', { name: 'Analyze 2 photos again' }).click();
  await expect
    .poll(() => ollama.requests.length)
    .toBeGreaterThan(requestsBefore);
  await expect(approve).toBeEnabled();
});
