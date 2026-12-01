// The Hono app. Three layers (Stage 5 section 4): routes parse and validate, services load
// inputs and call the engine, repositories run SQL. No rule is implemented here.
import { Hono } from 'hono';
import { HTTPException } from 'hono/http-exception';
import { BASE_PATH, problem, type Problem } from '@slr/contracts';
import type { Db } from './lib/db';
import { verifyBearer, verifyTickSecret, type AuthConfig, type Principal } from './lib/auth';
import { ProblemError, translatePgError } from './lib/idempotency';
import { prepare } from './services/days';
import { buildStatus } from './services/status';

export interface AppConfig extends AuthConfig {
  db: Db;
  tickSecret: string;
  /** Injected so tests can run on a fixed clock; production passes Date.now. */
  now?: () => number;
}

type Env = { Variables: { principal: Principal; nowMs: number } };

const asResponse = (p: Problem) =>
  new Response(JSON.stringify(p), {
    status: p.status,
    headers: { 'content-type': 'application/problem+json' },
  });

export function createApp(cfg: AppConfig) {
  const now = cfg.now ?? (() => Date.now());
  const app = new Hono<Env>().basePath(BASE_PATH);

  // ---- errors: every failure leaves as application/problem+json with a stable code.
  app.onError((err) => {
    if (err instanceof ProblemError) return asResponse(err.problem);
    if (err instanceof HTTPException) return err.getResponse();
    const code = (err as { code?: string }).code;
    if (code) {
      try { translatePgError(err); } catch (e) {
        if (e instanceof ProblemError) return asResponse(e.problem);
      }
    }
    console.error('unhandled', err);
    return asResponse(problem('INTERNAL'));
  });

  app.notFound(() => asResponse(problem('NOT_FOUND')));

  // ---- the job runner. Never reachable with a user token: it checks its own secret and
  // no user route accepts that header.
  app.post('/internal/tick', async (c) => {
    verifyTickSecret(c.req.header('x-tick-secret'), cfg.tickSecret);
    const nowMs = now();
    const users = await cfg.db.selectFrom('users').select('id').execute();
    const finalized: Record<string, string[]> = {};
    for (const u of users) {
      const r = await prepare(cfg.db, u.id, nowMs);
      if (r.finalized.length) finalized[u.id] = r.finalized;
    }
    return c.json({ ok: true, at: new Date(nowMs).toISOString(), finalized });
  });

  // ---- everything below needs a verified token on the allowlist.
  app.use('*', async (c, next) => {
    const principal = await verifyBearer(c.req.header('authorization'), cfg);
    c.set('principal', principal);
    c.set('nowMs', now());
    await next();
  });

  app.get('/status', async (c) => {
    const { userId } = c.get('principal');
    const nowMs = c.get('nowMs');
    // Lazy catch-up first, so no read ever runs on stale state (Stage 5 section 4 step 3).
    const { today, snapshot } = await prepare(cfg.db, userId, nowMs);
    return c.json(await buildStatus(cfg.db, userId, snapshot, today, nowMs));
  });

  app.get('/health', (c) => c.json({ ok: true }));

  return app;
}

export type App = ReturnType<typeof createApp>;
