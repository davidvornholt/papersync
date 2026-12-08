import { scanWcag22AaViolations } from '@davidvornholt/browser-testing/axe';
import type * as playwright from '@playwright/test';
import { pluginOrigin } from './addresses';
import { expect, type FakeOllama, test } from './fixtures';
import { pickPhotos } from './photos';
import { downloadPlugin, openSuperProductivity } from './super-productivity';

// Homework a student saves reaches Super Productivity through the PaperSync
// plugin. The plugin imports everything queued and Settings keeps one
// connection key, so these journeys run one after another on a server of their
// own (see addresses.ts).
test.use({ baseURL: pluginOrigin });
test.describe.configure({ mode: 'default' });

const dueDate = '2026-09-18';
const analyzeButton = /^Analyze photo/u;

const saveHomework = async (
  page: playwright.Page,
  ollama: FakeOllama,
  week: string,
  subjects: ReadonlyArray<string>,
) => {
  ollama.answer({
    weekId: week,
    entries: subjects.map((subject) => ({
      day: 'Monday',
      subject,
      content: `${subject} worksheet`,
      dueDate,
    })),
    confidence: 1,
  });
  await page.goto('/scan');
  await pickPhotos(page, ['sheet.png'], week);
  await page.getByRole('button', { name: analyzeButton }).click();
  await expect(page.getByLabel('Task')).toHaveCount(subjects.length);
  await page.getByRole('button', { name: 'Approve and save' }).click();
  await expect(
    page.getByText(`${subjects.length} tasks waiting for Super Productivity`, {
      exact: false,
    }),
  ).toBeVisible();
};

const createConnectionKey = async (page: playwright.Page) => {
  await page.goto('/settings');
  await page.getByRole('button', { name: 'Create connection key' }).click();
  const key = page.getByLabel('Connection key, shown once');
  await expect(key).not.toHaveValue('');
  return key.inputValue();
};

const waitingCount = (page: playwright.Page) =>
  page.getByRole('status').filter({ hasText: 'tasks waiting to import' });

test('saved homework reaches Super Productivity with a key from Settings, matching subject tags and asking for the rest', async ({
  page,
  context,
  ollama,
}) => {
  const plugin = await downloadPlugin(page);
  const superProductivity = await openSuperProductivity(context, plugin, [
    { id: 'math', title: ' math ' },
    { id: 'english', title: 'English' },
  ]);
  await superProductivity.startImport();
  await expect(superProductivity.status).toHaveText(
    'Connect PaperSync in the plugin settings before importing homework.',
  );
  await superProductivity.connect('not-a-papersync-key');
  await superProductivity.startImport();
  await expect(superProductivity.status).toHaveText(
    'Could not import homework. Check the connection key and try again.',
  );

  await saveHomework(page, ollama, '2026-W38', ['Math', 'English', 'Science']);
  await superProductivity.connect(await createConnectionKey(page));
  await superProductivity.startImport();
  const dialog = superProductivity.page.getByRole('dialog');
  await expect(dialog.getByLabel('Math', { exact: true })).toHaveValue('0');
  await expect(dialog.getByLabel('English', { exact: true })).toHaveValue('1');
  await expect(dialog.getByLabel('Science', { exact: true })).toHaveValue('');
  expect(await scanWcag22AaViolations(superProductivity.page)).toEqual([]);

  // An unresolved subject stops the import before anything is created or
  // acknowledged, so all three stay queued.
  await dialog.getByRole('button', { name: 'Import homework' }).click();
  await expect(superProductivity.status).toContainText(
    'Choose a tag or “No tag” for Science',
  );
  expect(await superProductivity.imported()).toEqual([]);
  await page.reload();
  await expect(waitingCount(page)).toContainText('3 tasks waiting to import.');

  await superProductivity.startImport();
  await dialog.getByLabel('Science', { exact: true }).selectOption('none');
  await dialog.getByRole('button', { name: 'Import homework' }).focus();
  await superProductivity.page.keyboard.press('Enter');
  await expect(superProductivity.status).toHaveText(
    'Imported 3 homework tasks.',
  );
  expect(await superProductivity.imported()).toEqual([
    {
      title: 'English worksheet',
      dueDay: dueDate,
      projectId: 'school',
      tagIds: ['english'],
    },
    {
      title: 'Math worksheet',
      dueDay: dueDate,
      projectId: 'school',
      tagIds: ['math'],
    },
    {
      title: 'Science worksheet',
      dueDay: dueDate,
      projectId: 'school',
      tagIds: [],
    },
  ]);

  // The plugin acknowledged each task, so PaperSync no longer offers them.
  await page.reload();
  await expect(waitingCount(page)).toContainText('0 tasks waiting to import.');
  await superProductivity.startImport();
  await expect(superProductivity.status).toContainText('No new homework.');
});

test('ambiguous and escaped subject names need a choice, and cancelling imports nothing', async ({
  page,
  context,
  ollama,
}) => {
  const art = 'Art <design> & "craft"';
  await saveHomework(page, ollama, '2026-W39', ['Math', 'English', art]);
  const plugin = await downloadPlugin(page);
  const key = await createConnectionKey(page);

  const untagged = await openSuperProductivity(context, plugin, []);
  await untagged.connect(key);
  await untagged.startImport();
  await expect(untagged.page.getByLabel(art, { exact: true })).toHaveValue('');
  expect(await scanWcag22AaViolations(untagged.page)).toEqual([]);
  await untagged.page.getByRole('button', { name: 'Cancel' }).click();
  await expect(untagged.page.getByRole('dialog')).toHaveCount(0);
  expect(await untagged.imported()).toEqual([]);

  // Nothing was acknowledged, so another installation gets all three.
  const tagged = await openSuperProductivity(context, plugin, [
    { id: 'math-1', title: 'Math' },
    { id: 'math-2', title: 'MATH' },
    { id: 'english', title: 'English' },
  ]);
  await tagged.connect(key);
  await tagged.startImport();
  const dialog = tagged.page.getByRole('dialog');
  await expect(dialog.getByLabel('Math', { exact: true })).toHaveValue('');
  await expect(dialog.getByLabel('English', { exact: true })).toHaveValue('2');
  await dialog.getByLabel('Math', { exact: true }).selectOption('1');
  await dialog.getByLabel('English', { exact: true }).selectOption('none');
  await dialog.getByLabel(art, { exact: true }).selectOption('none');
  await dialog.getByRole('button', { name: 'Import homework' }).click();
  await expect(tagged.status).toHaveText('Imported 3 homework tasks.');
  expect(
    (await tagged.imported()).map(({ title, tagIds }) => ({ title, tagIds })),
  ).toEqual([
    { title: `${art} worksheet`, tagIds: [] },
    { title: 'English worksheet', tagIds: [] },
    { title: 'Math worksheet', tagIds: ['math-2'] },
  ]);
});
