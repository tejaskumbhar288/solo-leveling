// The deployed API. `app.ts` builds the Hono app from configuration so the tests can
// hand it a scratch database and a frozen clock; this file is the one place that
// reads real environment variables and exports the app a host can serve.
//
// Vercel routes `/api/(.*)` here with the ORIGINAL path intact, and Hono's basePath is
// already `/api/v1`, so the two line up with no rewriting.
import { createApp } from './app';
import { createDb } from './lib/db-node';

const required = (key: string): string => {
  const v = process.env[key];
  // Fail at the first request with a clear message rather than behaving oddly later.
  if (!v) throw new Error(`${key} is not set in the project's environment variables`);
  return v;
};

// Built once per warm instance, not per request: registering forty routes on every
// call costs real time for nothing.
let cached: ReturnType<typeof createApp> | null = null;

export const app = () => (cached ??= createApp({
  // One connection: a serverless instance handles one request at a time, and Neon
  // pools on its own side, so a local pool would hold connections open for nothing.
  db: createDb(required('DATABASE_URL'), 1),
  jwtSecret: required('JWT_SECRET'),
  allowedEmail: required('ALLOWED_EMAIL'),
  audience: 'authenticated',
  tickSecret: required('TICK_SECRET'),
  // Absent means sign-in refuses everyone, which is the right default for a
  // deployment that has not been given a passphrase yet.
  passphraseHash: process.env.AUTH_PASSPHRASE_HASH,
  env: process.env as Record<string, string | undefined>,
}));

export default {
  fetch: (request: Request) => app().fetch(request),
};
