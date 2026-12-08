// The production servers the journeys run against, each on a fresh database
// of its own. The managed one has a Claude API key and reads every scan with
// Claude; the others read scans with the provider chosen in Settings, which the
// journeys point at a stand-in for Ollama. The plugin server's homework queue
// belongs to the Super Productivity plugin's journeys alone, because the plugin
// imports everything queued.
export const appOrigin = 'http://127.0.0.1:3120';
export const managedOrigin = 'http://127.0.0.1:3121';
export const pluginOrigin = 'http://127.0.0.1:3122';

// Public test values that open nothing outside these loopback servers.
export const sessionSecret =
  'papersync-public-test-secret-only-for-loopback-browser-tests';
export const allowedAccountId = 'browser-test-account';

export type ServerMode = 'own-provider' | 'managed' | 'plugin';

export const serverOrigin = (mode: ServerMode): string =>
  ({ 'own-provider': appOrigin, managed: managedOrigin, plugin: pluginOrigin })[
    mode
  ];

/** What each server gets besides its database, as in production. */
export const serverEnvironment = (mode: ServerMode) => {
  return {
    // biome-ignore lint/style/useNamingConvention: Runtime environment variable name.
    BETTER_AUTH_URL: serverOrigin(mode),
    // biome-ignore lint/style/useNamingConvention: Runtime environment variable name.
    BETTER_AUTH_SECRET: sessionSecret,
    // biome-ignore lint/style/useNamingConvention: Runtime environment variable name.
    GITHUB_CLIENT_ID: 'browser-test-client',
    // biome-ignore lint/style/useNamingConvention: Runtime environment variable name.
    GITHUB_CLIENT_SECRET: 'browser-test-client-secret',
    // biome-ignore lint/style/useNamingConvention: Runtime environment variable name.
    GITHUB_ALLOWED_ACCOUNT_ID: allowedAccountId,
    // An empty value keeps a key on the host or in a dotenv file from
    // selecting the paid provider. The managed server's made-up key turns on
    // managed AI but can't authenticate to the Claude API.
    // biome-ignore lint/style/useNamingConvention: Runtime environment variable name.
    ANTHROPIC_API_KEY: mode === 'managed' ? 'inert-browser-fixture-key' : '',
  };
};
