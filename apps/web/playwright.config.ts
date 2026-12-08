import { createBrowserTestConfig } from '@davidvornholt/browser-testing/playwright-config';
import { appOrigin, managedOrigin, pluginOrigin } from './browser/addresses';

const config = createBrowserTestConfig({
  baseUrl: appOrigin,
  webServerCommand: 'bun --env-file=.env.local browser/serve.ts',
});
const [appServer] = [config.webServer].flat();
if (appServer === undefined) {
  throw new Error('The browser test configuration starts no server.');
}

// PaperSync keeps one timetable. The journeys that change it run on their own
// after every other journey, which reads the timetable a new installation
// starts with.
const timetableJourneys = /timetable\.browser\.ts$/u;

export default {
  ...config,
  webServer: [
    appServer,
    {
      ...appServer,
      command: 'bun --env-file=.env.local browser/serve.ts managed',
      url: managedOrigin,
    },
    {
      ...appServer,
      command: 'bun --env-file=.env.local browser/serve.ts plugin',
      url: pluginOrigin,
    },
  ],
  projects: [
    ...(config.projects ?? []).map((project) => ({
      ...project,
      testIgnore: timetableJourneys,
    })),
    {
      name: 'timetable-chromium',
      testMatch: timetableJourneys,
      dependencies: (config.projects ?? []).map(({ name }) => name ?? ''),
      use: (config.projects ?? [])[0]?.use,
    },
  ],
};
