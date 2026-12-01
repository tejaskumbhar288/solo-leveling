// The Hono app. Three layers (Stage 5 section 4): routes parse and validate, services load
// inputs and call the engine, repositories run SQL. No rule is implemented here.
import { Hono } from 'hono';
import { HTTPException } from 'hono/http-exception';
import {
  BASE_PATH, COMMANDS, CreateLog, DeclareRest, LocalDay, UpdateLog, problem, type Problem,
} from '@slr/contracts';
import type { Db } from './lib/db';
import { verifyBearer, verifyTickSecret, type AuthConfig, type Principal } from './lib/auth';
import { ProblemError, fail, requireIdempotencyKey, translatePgError, withIdempotency } from './lib/idempotency';
import { prepare } from './services/days';
import { buildStatus } from './services/status';
import { buildBoard } from './services/board';
import { createLog, declareRest, deleteLog, updateLog } from './services/logs';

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

  app.get('/days/:date/board', async (c) => {
    const { userId } = c.get('principal');
    const nowMs = c.get('nowMs');
    const date = parseDay(c.req.param('date'));
    const { today, snapshot } = await prepare(cfg.db, userId, nowMs);
    // A day the user has never opened (far future, or before the account) has no board.
    const known = await cfg.db.selectFrom('days').select('day')
      .where('user_id', '=', userId).where('day', '=', date).executeTakeFirst();
    if (!known) fail('NOT_FOUND', `no board for ${date}`);
    void today;
    return c.json(await buildBoard(cfg.db, userId, date, snapshot, nowMs));
  });

  // ---- commands. Each one validates its body against the contract, runs under the
  // Idempotency-Key, and returns the read model its screen repaints from.
  const boardAfter = async (userId: string, day: string, nowMs: number) => {
    const { snapshot } = await prepare(cfg.db, userId, nowMs);
    return buildBoard(cfg.db, userId, day, snapshot, nowMs);
  };

  app.post('/logs', async (c) => {
    const { userId } = c.get('principal');
    const nowMs = c.get('nowMs');
    const key = requireIdempotencyKey(c.req.header('idempotency-key'));
    const body = parse(COMMANDS.createLog.body, await c.req.json());
    await prepare(cfg.db, userId, nowMs);

    const r = await withIdempotency(cfg.db, userId, key, 'POST /logs', async (trx) => {
      const day = await createLog(trx, userId, body as CreateLog, new Date(nowMs).toISOString());
      return { day };
    });
    return c.json(await boardAfter(userId, (r.body as { day: string }).day, nowMs));
  });

  app.patch('/logs/:id', async (c) => {
    const { userId } = c.get('principal');
    const nowMs = c.get('nowMs');
    const key = requireIdempotencyKey(c.req.header('idempotency-key'));
    const body = parse(COMMANDS.updateLog.body, await c.req.json());
    await prepare(cfg.db, userId, nowMs);

    const r = await withIdempotency(cfg.db, userId, key, 'PATCH /logs/:id', async (trx) => {
      const day = await updateLog(trx, userId, c.req.param('id'), body as UpdateLog, new Date(nowMs).toISOString());
      return { day };
    });
    return c.json(await boardAfter(userId, (r.body as { day: string }).day, nowMs));
  });

  app.delete('/logs/:id', async (c) => {
    const { userId } = c.get('principal');
    const nowMs = c.get('nowMs');
    const key = requireIdempotencyKey(c.req.header('idempotency-key'));
    await prepare(cfg.db, userId, nowMs);

    const r = await withIdempotency(cfg.db, userId, key, 'DELETE /logs/:id', async (trx) => {
      const day = await deleteLog(trx, userId, c.req.param('id'), new Date(nowMs).toISOString());
      return { day };
    });
    return c.json(await boardAfter(userId, (r.body as { day: string }).day, nowMs));
  });

  app.post('/days/:date/rest', async (c) => {
    const { userId } = c.get('principal');
    const nowMs = c.get('nowMs');
    const key = requireIdempotencyKey(c.req.header('idempotency-key'));
    const date = parseDay(c.req.param('date'));
    parse(DeclareRest, await c.req.json().catch(() => ({})));
    await prepare(cfg.db, userId, nowMs);

    await withIdempotency(cfg.db, userId, key, 'POST /days/:date/rest', async (trx) => {
      await declareRest(trx, userId, date);
      return { day: date };
    });
    return c.json(await boardAfter(userId, date, nowMs));
  });

  app.get('/health', (c) => c.json({ ok: true }));

  return app;
}

export type App = ReturnType<typeof createApp>;

/** Validate a body against its contract, answering VALIDATION_FAILED with the field paths. */
function parse<T>(schema: { safeParse: (v: unknown) => { success: boolean; data?: T; error?: { issues: { path: PropertyKey[]; message: string }[] } } }, body: unknown): T {
  const r = schema.safeParse(body);
  if (r.success) return r.data as T;
  fail('VALIDATION_FAILED', undefined, {
    errors: (r.error?.issues ?? []).map((i) => ({ path: i.path.join('.'), message: i.message })),
  });
  throw new Error('unreachable');
}

const parseDay = (raw: string | undefined): string => {
  const r = LocalDay.safeParse(raw);
  if (!r.success) fail('VALIDATION_FAILED', 'the date must be YYYY-MM-DD');
  return r.data as string;
};
