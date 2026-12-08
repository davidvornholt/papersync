import { readFile } from 'node:fs/promises';
import type * as playwright from '@playwright/test';
import { expect } from '@playwright/test';
import { strFromU8, unzipSync } from 'fflate';
import { pluginOrigin } from './addresses';

/** The plugin as Settings hands it out: its script and its manifest. */
export type PluginArchive = {
  readonly script: string;
  readonly manifest: {
    readonly permissions: ReadonlyArray<string>;
    readonly allowedHosts: ReadonlyArray<string>;
  };
};

export type Tag = { readonly id: string; readonly title: string };

/** A task the plugin created in Super Productivity. */
export type ImportedTask = {
  readonly title: string;
  readonly dueDay: string | null;
  readonly projectId: string | undefined;
  readonly tagIds: ReadonlyArray<string>;
};

/** Downloads the plugin ZIP from Settings, as a student installs it. */
export const downloadPlugin = async (
  page: playwright.Page,
): Promise<PluginArchive> => {
  await page.goto('/settings');
  const downloading = page.waitForEvent('download');
  await page
    .getByRole('link', { name: 'Get the PaperSync plugin ZIP' })
    .click();
  const archive = unzipSync(await readFile(await (await downloading).path()));
  const script = archive['plugin.js'];
  const manifest = archive['manifest.json'];
  if (!(script && manifest)) {
    throw new Error('The plugin ZIP lacks plugin.js or manifest.json.');
  }
  return {
    script: strFromU8(script),
    manifest: JSON.parse(strFromU8(manifest)),
  };
};

type Dialog = {
  readonly title: string;
  readonly htmlContent: string;
  readonly buttons: ReadonlyArray<{
    readonly label: string;
    readonly onClick?: () => void;
  }>;
};

type Host = Window & {
  // biome-ignore lint/style/useNamingConvention: Super Productivity exposes this exact global name.
  PluginAPI: unknown;
  plugin: { readonly onUnload: () => void };
  imported: Array<ImportedTask>;
  openDialog: (dialog: Dialog) => Promise<string | undefined>;
  addHeaderButton: (label: string, onClick: () => void) => void;
  showMessage: (message: string) => void;
};

const hostUrl = 'http://localhost/super-productivity';
const hostPage = `<!doctype html><html lang="en"><head><meta name="viewport" content="width=device-width, initial-scale=1"><title>Super Productivity</title><style>
  body { font: 16px system-ui; color: #202124; background: #fafafa; }
  dialog { width: 520px; max-width: calc(100% - 64px); border: 1px solid #777; border-radius: 8px; padding: 24px; }
  select, button, input { font: inherit; } button { min-height: 44px; padding: 8px 16px; margin: 16px 8px 0 0; }
</style></head><body><main><h1>Homework</h1></main><p role="status"></p></body></html>`;

/** The parts of Super Productivity's window the plugin draws into. */
const installWindow = (page: playwright.Page) =>
  page.evaluate(() => {
    const host = globalThis as unknown as Host;
    const status = document.querySelector('[role=status]');
    host.imported = [];
    host.plugin = { onUnload: () => undefined };
    host.showMessage = (message) => {
      if (status) {
        status.textContent = message;
      }
    };
    host.addHeaderButton = (label, onClick) => {
      const button = document.createElement('button');
      button.textContent = label;
      button.onclick = () => {
        // A new action replaces the last message, as a snack bar does.
        host.showMessage('');
        onClick();
      };
      document.querySelector('main')?.append(button);
    };
    host.openDialog = ({ title, htmlContent, buttons }) =>
      new Promise((resolve) => {
        const dialog = document.createElement('dialog');
        dialog.setAttribute('aria-labelledby', 'dialog-title');
        const heading = document.createElement('h2');
        heading.id = 'dialog-title';
        heading.textContent = title;
        dialog.append(heading);
        const content = document.createElement('div');
        content.innerHTML = htmlContent;
        dialog.append(content);
        for (const action of buttons) {
          const button = document.createElement('button');
          button.textContent = action.label;
          button.onclick = () => {
            action.onClick?.();
            dialog.close();
            dialog.remove();
            resolve(action.label);
          };
          dialog.append(button);
        }
        dialog.oncancel = () => {
          dialog.remove();
          resolve(undefined);
        };
        document.body.append(dialog);
        dialog.showModal();
      });
  });

/** The plugin API, with the user's projects and tags and the plugin's grant. */
const installPluginApi = (
  page: playwright.Page,
  tags: ReadonlyArray<Tag>,
  manifest: PluginArchive['manifest'],
) =>
  page.evaluate(
    ({ availableTags, grant, server }) => {
      const host = globalThis as unknown as Host;
      const secrets = new Map<string, string>();
      host.PluginAPI = {
        getAllProjects: () =>
          Promise.resolve([{ id: 'school', title: 'School' }]),
        getAllTags: () => Promise.resolve(availableTags),
        getTasks: () => Promise.resolve([]),
        getArchivedTasks: () => Promise.resolve([]),
        getSecret: (key: string) => Promise.resolve(secrets.get(key) ?? null),
        setSecret: (key: string, value: string) => {
          secrets.set(key, value);
          return Promise.resolve();
        },
        addTask: (task: Partial<ImportedTask> & { readonly title: string }) => {
          host.imported.push({
            title: task.title,
            dueDay: task.dueDay ?? null,
            projectId: task.projectId,
            tagIds: task.tagIds ?? [],
          });
          return Promise.resolve(`task-${host.imported.length}`);
        },
        updateTask: () => Promise.resolve(),
        request: async (
          url: string,
          options: {
            readonly method?: string;
            readonly headers: Record<string, string>;
            readonly body?: unknown;
          },
        ) => {
          const target = new URL(url);
          if (
            !(
              grant.permissions.includes('http') &&
              grant.allowedHosts.includes(target.hostname)
            )
          ) {
            throw new Error(`The manifest does not allow requests to ${url}.`);
          }
          const response = await fetch(
            new URL(`${target.pathname}${target.search}`, server),
            {
              method: options.method ?? 'GET',
              headers: options.headers,
              ...(options.body === undefined
                ? {}
                : { body: JSON.stringify(options.body) }),
            },
          );
          if (!response.ok) {
            throw new Error(`PaperSync answered ${response.status}.`);
          }
          return response.json();
        },
        showSnack: ({ msg }: { readonly msg: string }) => host.showMessage(msg),
        registerHeaderButton: ({
          label,
          onClick,
        }: {
          readonly label: string;
          readonly onClick: () => void;
        }) => host.addHeaderButton(label, onClick),
        registerConfigHandler: (handler: () => void) =>
          host.addHeaderButton('PaperSync settings', handler),
        openDialog: (dialog: Dialog) => host.openDialog(dialog),
      };
    },
    { availableTags: tags, grant: manifest, server: pluginOrigin },
  );

/**
 * Stands in for Super Productivity, a third-party app, with the plugin API the
 * PaperSync plugin uses. Its `request` checks the manifest's grant as Super
 * Productivity does and sends the request to the journeys' PaperSync server
 * instead of papersync.vornholt.online, so the queue, the key check and the
 * acknowledgements are PaperSync's own.
 */
export const openSuperProductivity = async (
  context: playwright.BrowserContext,
  plugin: PluginArchive,
  tags: ReadonlyArray<Tag>,
) => {
  // Chromium asks before a page from elsewhere reaches a server on this
  // computer; the student allowed it when installing the plugin.
  await context.grantPermissions(['local-network-access'], {
    origin: new URL(hostUrl).origin,
  });
  const page = await context.newPage();
  await page.route(hostUrl, (route) =>
    route.fulfill({ contentType: 'text/html', body: hostPage }),
  );
  await page.goto(hostUrl);
  await installWindow(page);
  await installPluginApi(page, tags, plugin.manifest);
  await page.addScriptTag({ content: plugin.script });
  const status = page.getByRole('status');
  const header = page.getByRole('main');
  return {
    page,
    /** The last message the plugin showed. */
    status,
    /** Pastes a connection key into the plugin's settings. */
    connect: async (key: string) => {
      await header.getByRole('button', { name: 'PaperSync settings' }).click();
      await page.getByLabel('Connection key').fill(key);
      await page.getByRole('button', { name: 'Save' }).click();
      await expect(status).toHaveText(
        'PaperSync connected. Use Import homework to fetch your tasks.',
      );
    },
    /** Clicks the plugin's button in Super Productivity's header. */
    startImport: () =>
      header.getByRole('button', { name: 'Import homework' }).click(),
    /** The tasks the plugin created, ordered by title. */
    imported: () =>
      page.evaluate(() =>
        (globalThis as unknown as Host).imported.toSorted((first, second) =>
          first.title.localeCompare(second.title),
        ),
      ),
  };
};
