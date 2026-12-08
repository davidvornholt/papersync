import { scanWcag22AaViolations } from '@davidvornholt/browser-testing/axe';
import { mobileDeviceTag } from '@davidvornholt/browser-testing/playwright-config';
import { expect, test as it, test } from './fixtures';

// Signing in, the pages around Scan, and the installed app.

test('the app opens on Scan, and every page is accessible after sign-in', async ({
  page,
}) => {
  await page.goto('/');
  await expect(page).toHaveURL('/scan');
  await expect(
    page.getByRole('link', { name: 'Scan', exact: true }),
  ).toHaveAttribute('aria-current', 'page');
  await expect(
    page.getByRole('link', { name: 'Home', exact: true }),
  ).toHaveCount(0);

  for (const [route, heading] of [
    ['/scan', 'Turn today’s page into a plan.'],
    ['/planner', 'A week,'],
    ['/settings', 'Tune the press'],
  ] as const) {
    await page.goto(route);
    await expect(page).toHaveURL(route);
    await expect(page.getByRole('heading', { level: 1 })).toContainText(
      heading,
    );
    await expect(
      page.locator('footer').getByRole('button', { name: 'Sign out' }),
    ).toBeVisible();
    expect(await scanWcag22AaViolations(page)).toEqual([]);
  }
});

test.describe('signed out', () => {
  it.use({ signedIn: false });

  it('private routes require sign-in and login is accessible', async ({
    page,
  }) => {
    await page.goto('/scan');
    await expect(page).toHaveURL('/login');
    await expect(
      page.getByRole('button', { name: 'Sign in with GitHub' }),
    ).toBeVisible();
    expect(await scanWcag22AaViolations(page)).toEqual([]);
  });

  type ManifestIcon = { readonly src: string; readonly purpose?: string };

  it('the app can be installed and opens on Scan', async ({
    page,
    request,
  }) => {
    await page.goto('/login');
    await expect(page.locator('link[rel=manifest]')).toHaveAttribute(
      'href',
      '/manifest.webmanifest',
    );
    const manifest = await (await request.get('/manifest.webmanifest')).json();
    expect(manifest).toMatchObject({
      name: 'PaperSync',
      // biome-ignore lint/style/useNamingConvention: Web app manifest member name.
      start_url: '/scan',
      display: 'standalone',
      // biome-ignore lint/style/useNamingConvention: Web app manifest member name.
      share_target: {
        action: '/share-target',
        method: 'POST',
        enctype: 'multipart/form-data',
      },
    });
    const icons: ReadonlyArray<ManifestIcon> = manifest.icons;
    expect(icons.some((icon) => icon.purpose === 'maskable')).toBe(true);
    const iconTypes = await Promise.all(
      icons.map(
        async (icon) =>
          (await request.get(icon.src)).headers()['content-type'] ?? '',
      ),
    );
    expect(iconTypes.every((type) => type === 'image/png')).toBe(true);

    // Browser chrome needs a literal color; it must render as the theme's paper.
    const themeColor = await page
      .locator('meta[name=theme-color]')
      .getAttribute('content');
    expect(manifest.theme_color).toBe(themeColor);
    const [paper, meta] = await page.evaluate((metaColor) => {
      const canvas = document.createElement('canvas');
      canvas.width = 2;
      canvas.height = 1;
      const drawing = canvas.getContext('2d', { willReadFrequently: true });
      const token = getComputedStyle(document.documentElement)
        .getPropertyValue('--color-paper')
        .trim();
      if (!drawing) {
        return [];
      }
      drawing.fillStyle = token;
      drawing.fillRect(0, 0, 1, 1);
      drawing.fillStyle = metaColor ?? '';
      drawing.fillRect(1, 0, 1, 1);
      const [red, green, blue, , metaRed, metaGreen, metaBlue] =
        drawing.getImageData(0, 0, 2, 1).data;
      return [
        [red, green, blue].join(','),
        [metaRed, metaGreen, metaBlue].join(','),
      ];
    }, themeColor);
    expect(paper).toBe(meta);
  });
});

test('the installed app shows an offline page instead of a browser error', async ({
  page,
  context,
}) => {
  await page.goto('/scan');
  await expect
    .poll(() =>
      page.evaluate(() => navigator.serviceWorker.controller !== null),
    )
    .toBe(true);
  await context.setOffline(true);
  await page.reload();
  await expect(
    page.getByRole('heading', { name: 'You’re offline', level: 1 }),
  ).toBeVisible();
  expect(await scanWcag22AaViolations(page)).toEqual([]);
  await context.setOffline(false);
  await page.getByRole('link', { name: 'Try again' }).click();
  await expect(page).toHaveURL('/scan');
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
});

test('shared styles preserve card spacing and heading sizes', {
  tag: mobileDeviceTag,
}, async ({ page, isMobile }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('/settings');
  const heading = page.getByRole('heading', {
    name: 'Subjects & timetable',
    exact: true,
  });
  await expect(heading).toHaveCSS('font-size', '20px');
  const header = heading.locator('..');
  await expect(header).toHaveCSS('padding-top', isMobile ? '20px' : '24px');
  await expect(header).toHaveCSS('padding-left', isMobile ? '20px' : '28px');
  const content = header.locator('xpath=following-sibling::*[1]');
  await expect(content).toHaveCSS('padding-top', isMobile ? '20px' : '24px');
  await expect(content).toHaveCSS('padding-left', isMobile ? '20px' : '28px');
  await expect(
    page.getByRole('button', { name: 'Add subject', exact: true }),
  ).toHaveCSS('transition-duration', '1e-05s');
  const shell = page.locator('.page-shell');
  const settingsWidth = (await shell.boundingBox())?.width;
  const sectionsWidth = await page
    .locator('.page-shell > div')
    .last()
    .evaluate((element) => element.getBoundingClientRect().width);
  const shellContentWidth = await shell.evaluate(
    (element) =>
      element.clientWidth -
      Number.parseFloat(getComputedStyle(element).paddingLeft) -
      Number.parseFloat(getComputedStyle(element).paddingRight),
  );
  expect(sectionsWidth).toBeCloseTo(shellContentWidth, 0);
  await expect(page.getByText('Project ID (optional)')).toHaveCount(0);
  await expect(
    page.getByRole('button', { name: 'Local filesystem' }),
  ).toHaveCount(0);
  await page.goto('/scan');
  await expect(page.locator('div.page-shell')).toBeVisible();
  expect((await page.locator('div.page-shell').boundingBox())?.width).toBe(
    settingsWidth,
  );
  await expect(
    page.getByRole('heading', { name: '1. Scan the sheet', exact: true }),
  ).toHaveCSS('font-size', '24px');
});

test('pointer tooltips respect touch devices and dismiss without moving focus', {
  tag: mobileDeviceTag,
}, async ({ page, isMobile }) => {
  await page.goto('/settings');
  const help = page
    .locator('summary')
    .filter({ hasText: 'How the plugin works' });
  await help.focus();
  await page
    .getByRole('button', { name: 'Edit Chemistry', exact: true })
    .hover();
  const tooltip = page.getByRole('tooltip', {
    name: 'Edit Chemistry',
    exact: true,
  });
  await expect(tooltip).toBeVisible({ visible: !isMobile });
  await page.keyboard.press('Escape');
  await expect(tooltip).not.toBeVisible();
  await expect(help).toBeFocused();
});

test('every page that needs the timetable says when it is unavailable, without an editable default', async ({
  page,
  context,
}) => {
  // The database answers within a moment, so the outage is forced.
  await context.route('**/api/settings', (request) =>
    request.fulfill({
      status: 503,
      json: {
        error:
          'Could not access your timetable. Check your connection and retry.',
      },
    }),
  );
  for (const route of ['/settings', '/planner', '/scan']) {
    await page.goto(route);
    await expect(
      page.getByRole('heading', { name: 'Timetable unavailable' }),
    ).toBeVisible();
    await expect(page.getByRole('button', { name: 'Reload' })).toBeVisible();
    await expect(
      page.getByRole('button', { name: 'Save all settings' }),
    ).toHaveCount(0);
    expect(await scanWcag22AaViolations(page)).toEqual([]);
  }
});

const discoveryStatusPattern = /scanner|network/iu;

// The server searches the network it runs on for ten seconds, and a test
// runner's network has no scanners, so the search's answers are forced.
test('scanner discovery explains its network and distinguishes empty results from failures', async ({
  page,
}) => {
  await page.goto('/scan');
  await page.getByText('Use a network scanner', { exact: true }).click();
  const status = page
    .getByRole('status')
    .filter({ hasText: discoveryStatusPattern });
  const discover = page.getByRole('button', { name: 'Discover', exact: true });
  await expect(status).toHaveText(
    'Discover scanners on the network where PaperSync is running.',
  );

  const { promise: responseReady, resolve: releaseResponse } =
    Promise.withResolvers<void>();
  let outcome: 'empty' | 'error' | 'connection' = 'empty';
  await page.route('**/scan', async (route) => {
    if (!route.request().headers()['next-action']) {
      await route.fallback();
      return;
    }
    await responseReady;
    if (outcome === 'connection') {
      await route.abort('failed');
      return;
    }
    const result =
      outcome === 'empty'
        ? { success: true, scanners: [] }
        : { success: false, error: 'Discovery unavailable in this test.' };
    await route.fulfill({
      contentType: 'text/x-component',
      body: `0:{"a":"$@1","f":"","b":"test"}\n1:${JSON.stringify(result)}\n`,
    });
  });

  await discover.click();
  await expect(status).toHaveText(
    'Searching the network where PaperSync is running…',
  );
  await expect(
    page.getByRole('button', { name: 'Searching...' }),
  ).toBeDisabled();
  expect(await scanWcag22AaViolations(page)).toEqual([]);
  releaseResponse();
  await expect(status).toContainText(
    'No scanners found on PaperSync’s network.',
  );
  await expect(status).toContainText('save a scan as JPEG or PNG');
  await expect(discover).toBeEnabled();
  expect(await scanWcag22AaViolations(page)).toEqual([]);

  outcome = 'error';
  await discover.click();
  await expect(status).toHaveText('Scanner discovery failed. Try again.');
  await expect(discover).toBeEnabled();
  expect(await scanWcag22AaViolations(page)).toEqual([]);

  outcome = 'connection';
  await discover.click();
  await expect(status).toHaveText('Scanner discovery failed. Try again.');
  await expect(discover).toBeEnabled();

  outcome = 'empty';
  await discover.click();
  await expect(status).toContainText(
    'No scanners found on PaperSync’s network.',
  );
  await expect(discover).toBeEnabled();
});
