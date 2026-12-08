import { createServer, type Server } from 'node:http';
import { test as base } from '@playwright/test';
import { defaultSettings } from '../src/shared/settings/schema';
import { createSessionCookies } from './sign-in';

const tooManyRequests = 429;
const capacityRetryMilliseconds = 250;
const capacityDeadlineMilliseconds = 60_000;

/** What Ollama answers: the model's reading of the sheet, as JSON text. */
export type ModelReading =
  | {
      readonly weekId: string | null;
      readonly entries: ReadonlyArray<{
        readonly day: string;
        readonly subject: string;
        readonly content: string;
        readonly dueDate: string | null;
      }>;
      readonly confidence: number;
    }
  | string;

/**
 * Stands in for Ollama, the model a person can run for PaperSync themselves.
 * The server sends it the photos and gets back the model's reading. Settings
 * point the browser's scans at it, so only the model is made up: the upload,
 * the server's analysis, the job, and saving are PaperSync's own.
 */
export type FakeOllama = {
  /** Every request the server sent, with its photos. */
  readonly requests: ReadonlyArray<{ readonly images: ReadonlyArray<string> }>;
  /** Sets what the model reads from the next photos. */
  readonly answer: (reading: ModelReading) => void;
  /** Keeps the model's answers back until the returned function is called. */
  readonly hold: () => () => void;
};

type OllamaServer = {
  readonly endpoint: string;
  readonly reset: () => FakeOllama;
  readonly releaseAll: () => void;
};

const startOllama = async (): Promise<{
  readonly server: Server;
  readonly ollama: OllamaServer;
}> => {
  let reading: ModelReading = '';
  let held = Promise.resolve();
  let release: () => void = () => undefined;
  const requests: Array<{ readonly images: ReadonlyArray<string> }> = [];
  const server = createServer((request, response) => {
    let body = '';
    request.on('data', (chunk) => {
      body += chunk;
    });
    request.on('end', async () => {
      requests.push(JSON.parse(body));
      const answer = reading;
      await held;
      response.setHeader('content-type', 'application/json');
      response.end(
        JSON.stringify({
          response:
            typeof answer === 'string' ? answer : JSON.stringify(answer),
        }),
      );
    });
  });
  await new Promise<void>((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', resolve);
  });
  const address = server.address();
  if (address === null || typeof address === 'string') {
    throw new Error('The Ollama stand-in has no port.');
  }
  const releaseAll = () => {
    release();
    held = Promise.resolve();
  };
  return {
    server,
    ollama: {
      endpoint: `http://127.0.0.1:${address.port}`,
      releaseAll,
      reset: () => {
        releaseAll();
        requests.length = 0;
        reading = '';
        return {
          requests,
          answer: (next) => {
            reading = next;
          },
          hold: () => {
            const gate = Promise.withResolvers<void>();
            held = gate.promise;
            release = gate.resolve;
            return gate.resolve;
          },
        };
      },
    },
  };
};

export const test = base.extend<
  {
    /** Whether the browser starts signed in. */
    signedIn: boolean;
    /** Scans in this test are read by the Ollama stand-in. */
    ollama: FakeOllama;
  },
  { ollamaServer: OllamaServer }
>({
  signedIn: [true, { option: true }],
  context: async ({ context, signedIn, baseURL }, use) => {
    if (signedIn) {
      await context.addCookies(await createSessionCookies({ origin: baseURL }));
    }
    // The server analyzes two scans at a time and refuses a third, as it
    // should for one person. The journeys run in parallel, so one that meets
    // another's analyses waits for them, as that person would.
    await context.route('**/api/scans', async (route) => {
      if (route.request().method() !== 'POST') {
        await route.fallback();
        return;
      }
      const deadline = Date.now() + capacityDeadlineMilliseconds;
      let response = await route.fetch();
      while (response.status() === tooManyRequests && Date.now() < deadline) {
        await new Promise((resolve) =>
          setTimeout(resolve, capacityRetryMilliseconds),
        );
        response = await route.fetch();
      }
      await route.fulfill({ response });
    });
    await use(context);
  },
  ollamaServer: [
    // biome-ignore lint/correctness/noEmptyPattern: Playwright reads a fixture's dependencies from its destructured first parameter, and this one has none.
    async ({}, use) => {
      const { server, ollama } = await startOllama();
      await use(ollama);
      ollama.releaseAll();
      await new Promise<void>((resolve) => server.close(() => resolve()));
    },
    { scope: 'worker' },
  ],
  ollama: async ({ context, ollamaServer }, use) => {
    const ollama = ollamaServer.reset();
    await context.addInitScript(
      (settings) => {
        // The script also runs in a new page's first `about:blank` document,
        // where reading `localStorage` throws.
        if (location.protocol !== 'about:') {
          localStorage.setItem('papersync-settings', JSON.stringify(settings));
        }
      },
      {
        ...defaultSettings,
        ai: { provider: 'ollama', ollamaEndpoint: ollamaServer.endpoint },
      },
    );
    await use(ollama);
    ollamaServer.releaseAll();
  },
});

// biome-ignore lint/performance/noBarrelFile: The journeys import `expect` next to the extended `test`, as from Playwright itself.
export { expect } from '@playwright/test';
