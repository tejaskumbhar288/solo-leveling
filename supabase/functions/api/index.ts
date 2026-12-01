// The Supabase Edge Function entry point (Deno). It only wires configuration to the Hono
// app in apps/api; every rule lives in packages/engine and every route in apps/api.
//
// verify_jwt is off in config.toml because the app verifies the token itself AND checks
// the one-address allowlist, which Supabase's own check does not do.
import { createApp } from '../../../apps/api/src/app.ts';
import { createDb } from '../../../apps/api/src/lib/db.ts';

const env = (key: string): string => {
  const v = Deno.env.get(key);
  if (!v) throw new Error(`${key} is not set in the function's secrets`);
  return v;
};

const app = createApp({
  db: createDb(env('SUPABASE_DB_URL')),
  jwtSecret: env('SUPABASE_JWT_SECRET'),
  allowedEmail: env('ALLOWED_EMAIL'),
  audience: 'authenticated',
  tickSecret: env('TICK_SECRET'),
});

Deno.serve(app.fetch);
