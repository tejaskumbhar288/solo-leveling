// The Vercel Function that serves the API.
//
// One file, because that is all it takes: Hono runs on the Web standard Request and
// Response, which is exactly what Vercel's Node runtime hands a function here. Every
// rule lives in packages/engine and every route in apps/api/src/app.ts.
//
// Why not Cloudflare Workers: their free tier kills any request over 10 ms of CPU,
// and this API needs about 30 ms (measured). Vercel's limit is wall-clock seconds,
// which network waiting dominates anyway, so there is no cliff to fall off.
import { createApp } from '../apps/api/src/app';
import { createDb } from '../apps/api/src/lib/db-node';

export const config = { runtime: 'nodejs' };

const required = (key: string): string => {
  const v = process.env[key];
  // Fail at the first request with a clear message, rather than behaving oddly later.
  if (!v) throw new Error(`${key} is not set in the project's environment variables`);
  return v;
};

// Built once per warm instance, not per request: registering forty routes on every
// call was costing real time for nothing.
let cached: ReturnType<typeof createApp> | null = null;

const app = () => (cached ??= createApp({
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

export default function handler(request: Request): Response | Promise<Response> {
  return app().fetch(request);
}
