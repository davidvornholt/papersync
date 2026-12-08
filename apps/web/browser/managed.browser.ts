import { scanWcag22AaViolations } from '@davidvornholt/browser-testing/axe';
import { defaultSettings } from '../src/shared/settings/schema';
import { managedOrigin } from './addresses';
import { expect, test } from './fixtures';

// This server reads scans with Claude through its own API key, as the
// production instance does.
test.use({ baseURL: managedOrigin });

test('managed AI hides browser credentials even with an old provider selection', async ({
  page,
}) => {
  await page.addInitScript(
    (settings) =>
      localStorage.setItem('papersync-settings', JSON.stringify(settings)),
    {
      ...defaultSettings,
      ai: { provider: 'ollama', ollamaEndpoint: 'http://localhost:11434' },
    },
  );
  await page.goto('/settings');
  await expect(
    page.getByRole('heading', { name: 'Claude Sonnet 5.5' }),
  ).toBeVisible();
  await expect(
    page.getByText('Medium effort through the Claude API.'),
  ).toBeVisible();
  await expect(page.getByLabel('API key', { exact: true })).toHaveCount(0);
  await expect(page.getByLabel('Ollama endpoint')).toHaveCount(0);
  expect(await scanWcag22AaViolations(page)).toEqual([]);
});
