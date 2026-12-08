import { symmetricEncodeJWT } from 'better-auth/crypto';
import { allowedAccountId, appOrigin, sessionSecret } from './addresses';

const sessionLifetimeSeconds = 3600;
const millisecondsPerSecond = 1000;

/**
 * The cookies that signing in with GitHub leaves. PaperSync keeps no session
 * store: Better Auth signs the session into these cookies, so the journeys
 * sign them with the servers' secret instead of going through GitHub.
 */
export const createSessionCookies = async ({
  origin = appOrigin,
  secret = sessionSecret,
  version = allowedAccountId,
}: {
  readonly origin?: string;
  readonly secret?: string;
  readonly version?: string;
} = {}) => {
  const token = crypto.randomUUID();
  const now = new Date();
  const expiresAt = new Date(
    now.valueOf() + sessionLifetimeSeconds * millisecondsPerSecond,
  );
  const key = await crypto.subtle.importKey(
    'raw',
    new TextEncoder().encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign'],
  );
  const signature = await crypto.subtle.sign(
    'HMAC',
    key,
    new TextEncoder().encode(token),
  );
  const signedToken = `${token}.${btoa(String.fromCharCode(...new Uint8Array(signature)))}`;
  const data = await symmetricEncodeJWT(
    {
      session: {
        id: 'browser-session',
        token,
        userId: 'browser-user',
        expiresAt,
        createdAt: now,
        updatedAt: now,
      },
      user: {
        id: 'browser-user',
        name: 'Browser test',
        email: 'browser@example.test',
        emailVerified: true,
        createdAt: now,
        updatedAt: now,
      },
      updatedAt: now.valueOf(),
      version,
    },
    secret,
    'better-auth-session',
    sessionLifetimeSeconds,
  );
  return [
    {
      name: 'papersync.session_token',
      value: encodeURIComponent(signedToken),
      url: origin,
    },
    { name: 'papersync.session_data', value: data, url: origin },
  ];
};
