// The Cloudflare Worker entry point. It wires configuration to the Hono app in
// apps/api/src; every rule lives in packages/engine and every route in app.ts.
//
// Two handlers:
//   fetch    — the API
//   scheduled — the job set, replacing pg_cron. Neon does not support pg_net at all,
//               and its own docs say pg_cron "runs only while the compute is active,
//               so it needs scale to zero disabled", which the Free plan cannot do.
//               A Cron Trigger is better anyway: it is not inside the database, it
//               cannot be disabled by repository inactivity the way a GitHub schedule
//               can, and it calls tick() directly rather than over the network, so
//               the tick secret never travels at all.
import { createApp } from '../src/app';
import { createEdgeDb } from '../src/lib/db-edge';
import { tick } from '../src/services/jobs';

export interface Env {
  DATABASE_URL: string;
  JWT_SECRET: string;
  AUTH_PASSPHRASE_HASH: string;
  ALLOWED_EMAIL: string;
  TICK_SECRET: string;
  VAPID_PUBLIC_KEY?: string;
  VAPID_PRIVATE_KEY?: string;
  VAPID_SUBJECT?: string;
}

const required = (env: Env, key: keyof Env): string => {
  const v = env[key];
  // Fail loudly at the first request rather than behave oddly later. A missing
  // DATABASE_URL should be an error in the log, not a mysterious 500 under load.
  if (!v) throw new Error(`${key} is not set in the Worker's secrets`);
  return String(v);
};

const configure = (env: Env) => ({
  db: createEdgeDb(required(env, 'DATABASE_URL')),
  jwtSecret: required(env, 'JWT_SECRET'),
  allowedEmail: required(env, 'ALLOWED_EMAIL'),
  audience: 'authenticated',
  tickSecret: required(env, 'TICK_SECRET'),
  // Absent means sign-in refuses everyone, which is the right default for a
  // deployment that has not been given a passphrase yet.
  passphraseHash: env.AUTH_PASSPHRASE_HASH,
  env: env as unknown as Record<string, string | undefined>,
});

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    return createApp(configure(env)).fetch(request);
  },

  async scheduled(_event: ScheduledController, env: Env, ctx: ExecutionContext): Promise<void> {
    const cfg = configure(env);
    // waitUntil, so a slow finalization is not cut off when the handler returns.
    ctx.waitUntil((async () => {
      const result = await tick(cfg.db, Date.now(), cfg.env);
      // Logged rather than thrown: the tick itself worked, and failing the whole run
      // would make Cloudflare retry work that is already recorded in job_runs.
      if (result.problems.length > 0) console.error('tick problems', result.problems);
      console.log(`tick: ${result.ran.length} job(s) ran`);
    })());
  },
};
