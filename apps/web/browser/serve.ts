import { spawn } from 'node:child_process';
import process from 'node:process';
import { serveOnFreshDatabase } from '@davidvornholt/browser-testing/fresh-database';
import { type ServerMode, serverEnvironment, serverOrigin } from './addresses';

const modes: ReadonlyArray<ServerMode> = ['managed', 'plugin'];
const mode: ServerMode =
  modes.find((candidate) => candidate === process.argv[2]) ?? 'own-provider';
const { hostname, port } = new URL(serverOrigin(mode));

// Runs the migrations the release runs before the server starts.
const migrate = (databaseUrl: string) =>
  new Promise<void>((resolve, reject) => {
    const migration = spawn(
      'bun',
      ['run', '--cwd', '../../packages/db', 'db:migrate:deploy'],
      {
        // biome-ignore lint/style/noProcessEnv: The migrations run with the server's environment, as in the release.
        // biome-ignore lint/style/useNamingConvention: Runtime environment variable name.
        env: { ...process.env, DATABASE_URL: databaseUrl },
        stdio: ['ignore', 'ignore', 'inherit'],
      },
    );
    migration.once('error', reject);
    migration.once('exit', (code) =>
      code === 0
        ? resolve()
        : reject(new Error(`The migrations exited with ${code}.`)),
    );
  });

await serveOnFreshDatabase({
  databasePrefix: {
    'own-provider': 'papersync_browser',
    managed: 'papersync_managed',
    plugin: 'papersync_plugin',
  }[mode],
  // The journeys start from an empty database, as a new installation does,
  // and save their own homework and timetables.
  prepare: migrate,
  command: ['bun', 'run', 'start', '--hostname', hostname, '--port', port],
  environment: serverEnvironment(mode),
});
