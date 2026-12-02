// The Hono app. Three layers (Stage 5 section 4): routes parse and validate, services load
// inputs and call the engine, repositories run SQL. No rule is implemented here.
import { sql } from 'kysely';
import { Hono } from 'hono';
import { HTTPException } from 'hono/http-exception';
import {
  BASE_PATH, COMMANDS, CreateLog, DeclareRest, LocalDay, QUERIES, UpdateLog, problem, type Problem,
} from '@slr/contracts';
import { addDays } from '@slr/engine';
import type { Db } from './lib/db';
import { SESSION_SECONDS, issueToken, verifyBearer, verifyTickSecret, type AuthConfig, type Principal } from './lib/auth';
import { userIdFor, verifyPassphrase } from './lib/passphrase';
import { ProblemError, fail, requireIdempotencyKey, translatePgError, withIdempotency } from './lib/idempotency';
import { prepare } from './services/days';
import { buildStatus } from './services/status';
import { buildBoard } from './services/board';
import { createLog, declareRest, deleteLog, updateLog } from './services/logs';
import {
  acknowledgeOverrun, buildSessionView, checkIn, completeRiskReview, reportIncident,
  savePlan, submitNoTrade, submitReport,
} from './services/session';
import { buildDashboard } from './services/dashboard';
import { buildReview, resolveWeek, submitReview } from './services/review';
import { buildAttribute } from './services/attribute';
import {
  approveUpgrade, buildProgression, buildScalingState, cancelUpgrade, confirmLimitRaise,
  setMaxDailyLoss, setTiers, startAssessment, stepDownTier, submitAssessmentReview,
} from './services/scaling';
import {
  buildAchievements, buildAnalysis, buildChallenges, buildLedger, buildMonthly,
} from './services/reports';
import {
  buildDay, buildHistory, buildNotifications, markSeen, subscribePush,
} from './services/history';
import { recalculateFrom } from './services/recalculate';
import { tick } from './services/jobs';
import { exportAll, importAll, toCsv } from './services/transfer';
import {
  buildSettings, equipTitle, guardApprovedDollarSl, setGeneral, setHolidays, setQuestTargets,
  setRestPolicy, setRules, setSchedule, setStrengthBaselines,
} from './services/settings';

export interface AppConfig extends AuthConfig {
  db: Db;
  tickSecret: string;
  /** Secrets the job set needs, e.g. the VAPID keys. Never reaches a response. */
  env?: Record<string, string | undefined>;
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
  // GET as well as POST, and `authorization: Bearer <secret>` as well as the header:
  // Vercel's scheduler sends a bare GET with a bearer token and nothing else, and a
  // scheduler that cannot reach this endpoint is a day that never finalizes.
  app.on(['GET', 'POST'], '/internal/tick', async (c) => {
    const bearer = c.req.header('authorization')?.replace(/^Bearer\s+/i, '').trim();
    verifyTickSecret(c.req.header('x-tick-secret') ?? bearer, cfg.tickSecret);
    const result = await tick(cfg.db, now(), cfg.env ?? {});
    // 200 even when a job failed: the tick itself worked, and pg_cron retrying the
    // whole thing would not help. The failure is in `job_runs` and in the response.
    return c.json({ ok: result.problems.length === 0, ...result });
  });

  // ---- sign in. One Hunter, one passphrase, no email round-trip and no auth vendor.
  app.post('/session', async (c) => {
    const body = await c.req.json().catch(() => null) as { passphrase?: unknown } | null;
    const passphrase = typeof body?.passphrase === 'string' ? body.passphrase : '';

    // An unset hash refuses everyone. A deployment that forgot the secret must be
    // locked, not open.
    const ok = cfg.passphraseHash
      ? await verifyPassphrase(passphrase, cfg.passphraseHash)
      : false;
    // Even a wrong passphrase pays the PBKDF2 cost above, so the answer takes the same
    // time either way and nothing here can be timed.
    if (!ok) return asResponse(problem('UNAUTHORIZED', 'that is not the passphrase'));

    const userId = await userIdFor(cfg.allowedEmail);
    // First sign-in on a fresh database creates the account and its defaults.
    await sql`select bootstrap_user(${userId}::uuid)`.execute(cfg.db);
    const token = await issueToken(cfg, userId, now());
    return c.json({ token, expiresInSeconds: SESSION_SECONDS });
  });

  // Readiness, not liveness. A deploy gate that only proved the function had booted
  // would pass while the migrations it depends on were missing, so this reads a table
  // the migrations create. It returns no row and no count — whether a Hunter exists is
  // not something an unauthenticated endpoint should say.
  app.get('/health', async (c) => {
    try {
      await cfg.db.selectFrom('ledger_entries').select('id').limit(1).execute();
      return c.json({ ok: true, db: true });
    } catch {
      // 503, not 200 with a flag: a deploy check should fail on the status code.
      return c.json({ ok: false, db: false }, 503);
    }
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

  app.get('/attributes/:code', async (c) => {
    const { userId } = c.get('principal');
    const nowMs = c.get('nowMs');
    const code = (c.req.param('code') ?? '').toUpperCase();
    if (!['STR', 'COM', 'INT', 'ANA', 'DIS'].includes(code)) fail('NOT_FOUND', `no attribute ${code}`);
    const { today, snapshot } = await prepare(cfg.db, userId, nowMs);
    return c.json(await buildAttribute(cfg.db, userId, code as 'STR', snapshot, today));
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

  // ---- trading discipline (PRD 5.1-5.4)
  const sessionAfter = async (userId: string, day: string, nowMs: number) => {
    await prepare(cfg.db, userId, nowMs);
    return buildSessionView(cfg.db, userId, day, nowMs);
  };

  app.get('/discipline/dashboard', async (c) => {
    const { userId } = c.get('principal');
    const nowMs = c.get('nowMs');
    const { today, snapshot } = await prepare(cfg.db, userId, nowMs);
    return c.json(await buildDashboard(cfg.db, userId, snapshot, today, nowMs));
  });

  app.get('/trading/sessions/:date', async (c) => {
    const { userId } = c.get('principal');
    const nowMs = c.get('nowMs');
    const date = parseDay(c.req.param('date'));
    await prepare(cfg.db, userId, nowMs);
    return c.json(await buildSessionView(cfg.db, userId, date, nowMs));
  });

  app.post('/trading/sessions/:date/plan', async (c) => {
    const { userId } = c.get('principal');
    const nowMs = c.get('nowMs');
    const key = requireIdempotencyKey(c.req.header('idempotency-key'));
    const date = parseDay(c.req.param('date'));
    const body = parse(COMMANDS.savePlan.body, await c.req.json());
    await prepare(cfg.db, userId, nowMs);
    await withIdempotency(cfg.db, userId, key, 'POST /trading/sessions/:date/plan', async (trx) => {
      await savePlan(trx, userId, date, body as never, nowMs);
      return { day: date };
    });
    return c.json(await sessionAfter(userId, date, nowMs));
  });

  app.post('/trading/sessions/:date/check-in', async (c) => {
    const { userId } = c.get('principal');
    const nowMs = c.get('nowMs');
    const key = requireIdempotencyKey(c.req.header('idempotency-key'));
    const date = parseDay(c.req.param('date'));
    const body = parse(COMMANDS.checkIn.body, await c.req.json());
    await prepare(cfg.db, userId, nowMs);
    await withIdempotency(cfg.db, userId, key, 'POST /trading/sessions/:date/check-in', async (trx) => {
      await checkIn(trx, userId, date, body as never);
      return { day: date };
    });
    return c.json(await sessionAfter(userId, date, nowMs));
  });

  app.post('/trading/sessions/:date/report', async (c) => {
    const { userId } = c.get('principal');
    const nowMs = c.get('nowMs');
    const key = requireIdempotencyKey(c.req.header('idempotency-key'));
    const date = parseDay(c.req.param('date'));
    const body = parse(COMMANDS.submitReport.body, await c.req.json());
    await prepare(cfg.db, userId, nowMs);
    await withIdempotency(cfg.db, userId, key, 'POST /trading/sessions/:date/report', async (trx) => {
      await submitReport(trx, userId, date, body as never, nowMs);
      return { day: date };
    });
    return c.json(await sessionAfter(userId, date, nowMs));
  });

  app.post('/trading/sessions/:date/no-trade', async (c) => {
    const { userId } = c.get('principal');
    const nowMs = c.get('nowMs');
    const key = requireIdempotencyKey(c.req.header('idempotency-key'));
    const date = parseDay(c.req.param('date'));
    const body = parse(COMMANDS.submitNoTrade.body, await c.req.json());
    await prepare(cfg.db, userId, nowMs);
    await withIdempotency(cfg.db, userId, key, 'POST /trading/sessions/:date/no-trade', async (trx) => {
      await submitNoTrade(trx, userId, date, body as never, nowMs);
      return { day: date };
    });
    return c.json(await sessionAfter(userId, date, nowMs));
  });

  app.post('/trading/incidents', async (c) => {
    const { userId } = c.get('principal');
    const nowMs = c.get('nowMs');
    const key = requireIdempotencyKey(c.req.header('idempotency-key'));
    const body = parse(COMMANDS.reportIncident.body, await c.req.json());
    await prepare(cfg.db, userId, nowMs);
    const r = await withIdempotency(cfg.db, userId, key, 'POST /trading/incidents', async (trx) => {
      const id = await reportIncident(trx, userId, body as never);
      return { id };
    });
    // D29/D34: the incident changes what already-finalized days mean, so the history
    // from that day onwards is replayed. Nothing is subtracted; see recalculate.ts.
    //
    // It runs AFTER the command's transaction rather than inside it: each day it
    // restates needs a transaction of its own, and the replay is a deterministic
    // consequence of the stored incident, so a retry recomputes the same answer
    // instead of a second one.
    const incidentDay = (body as { day: string }).day;
    await recalculateFrom(
      cfg.db, userId, incidentDay,
      `late report of ${(body as { kind: string }).kind} on ${incidentDay}`,
      nowMs,
    );
    const { today, snapshot } = await prepare(cfg.db, userId, nowMs);
    const dash = await buildDashboard(cfg.db, userId, snapshot, today, nowMs);
    return c.json({ ...dash, incidentId: (r.body as { id: string }).id });
  });

  app.post('/trading/risk-overruns/:id/acknowledge', async (c) => {
    const { userId } = c.get('principal');
    const nowMs = c.get('nowMs');
    const key = requireIdempotencyKey(c.req.header('idempotency-key'));
    const body = parse(COMMANDS.acknowledgeOverrun.body, await c.req.json());
    const b = body as { reason: string; slippageContributed: boolean };
    await withIdempotency(cfg.db, userId, key, 'POST /trading/risk-overruns/:id/acknowledge', async (trx) => {
      await acknowledgeOverrun(trx, userId, c.req.param('id'), b.reason, b.slippageContributed, nowMs);
      return { ok: true };
    });
    const { today, snapshot } = await prepare(cfg.db, userId, nowMs);
    return c.json(await buildDashboard(cfg.db, userId, snapshot, today, nowMs));
  });

  app.post('/trading/risk-reviews', async (c) => {
    const { userId } = c.get('principal');
    const nowMs = c.get('nowMs');
    const key = requireIdempotencyKey(c.req.header('idempotency-key'));
    const body = parse(COMMANDS.completeRiskReview.body, await c.req.json());
    const b = body as { overrunId: string };
    await withIdempotency(cfg.db, userId, key, 'POST /trading/risk-reviews', async (trx) => {
      await completeRiskReview(trx, userId, b.overrunId, body, nowMs);
      return { ok: true };
    });
    const { today, snapshot } = await prepare(cfg.db, userId, nowMs);
    return c.json(await buildDashboard(cfg.db, userId, snapshot, today, nowMs));
  });

  // ---- Dollar SL scaling (PRD 5.7). Nothing here writes to the ledger.
  const scalingAfter = async (userId: string, nowMs: number) => {
    const { today, snapshot } = await prepare(cfg.db, userId, nowMs);
    return buildScalingState(cfg.db, userId, snapshot, today, nowMs);
  };

  app.get('/scaling/state', async (c) => {
    const { userId } = c.get('principal');
    const nowMs = c.get('nowMs');
    return c.json(await scalingAfter(userId, nowMs));
  });

  app.get('/scaling/progression', async (c) => {
    const { userId } = c.get('principal');
    const nowMs = c.get('nowMs');
    const { today, snapshot } = await prepare(cfg.db, userId, nowMs);
    return c.json(await buildProgression(cfg.db, userId, snapshot, today, nowMs));
  });

  app.post('/scaling/assessments', async (c) => {
    const { userId } = c.get('principal');
    const nowMs = c.get('nowMs');
    const key = requireIdempotencyKey(c.req.header('idempotency-key'));
    const body = parse(COMMANDS.startAssessment.body, await c.req.json()) as { tierNo: number };
    const { today, snapshot } = await prepare(cfg.db, userId, nowMs);
    const r = await withIdempotency(cfg.db, userId, key, 'POST /scaling/assessments', async (trx) => {
      const id = await startAssessment(trx, userId, body.tierNo, snapshot, today, nowMs);
      return { id };
    });
    const state = await scalingAfter(userId, nowMs);
    return c.json({ ...state, assessmentId: (r.body as { id: string }).id });
  });

  app.post('/scaling/assessments/:id/review', async (c) => {
    const { userId } = c.get('principal');
    const nowMs = c.get('nowMs');
    const key = requireIdempotencyKey(c.req.header('idempotency-key'));
    const body = parse(COMMANDS.submitAssessmentReview.body, await c.req.json());
    await withIdempotency(cfg.db, userId, key, 'POST /scaling/assessments/:id/review', async (trx) => {
      await submitAssessmentReview(trx, userId, c.req.param('id'), body as never);
      return { ok: true };
    });
    return c.json(await scalingAfter(userId, nowMs));
  });

  app.post('/scaling/approvals', async (c) => {
    const { userId } = c.get('principal');
    const nowMs = c.get('nowMs');
    const key = requireIdempotencyKey(c.req.header('idempotency-key'));
    const body = parse(COMMANDS.approveUpgrade.body, await c.req.json()) as { tierNo: number };
    const { today, snapshot } = await prepare(cfg.db, userId, nowMs);
    await withIdempotency(cfg.db, userId, key, 'POST /scaling/approvals', async (trx) => {
      await approveUpgrade(trx, userId, body.tierNo, snapshot, today, nowMs);
      return { ok: true };
    });
    return c.json(await scalingAfter(userId, nowMs));
  });

  app.post('/scaling/approvals/:id/cancel', async (c) => {
    const { userId } = c.get('principal');
    const nowMs = c.get('nowMs');
    const key = requireIdempotencyKey(c.req.header('idempotency-key'));
    const { today } = await prepare(cfg.db, userId, nowMs);
    await withIdempotency(cfg.db, userId, key, 'POST /scaling/approvals/:id/cancel', async (trx) => {
      await cancelUpgrade(trx, userId, today, nowMs);
      return { ok: true };
    });
    return c.json(await scalingAfter(userId, nowMs));
  });

  app.post('/scaling/step-down', async (c) => {
    const { userId } = c.get('principal');
    const nowMs = c.get('nowMs');
    const key = requireIdempotencyKey(c.req.header('idempotency-key'));
    const { today } = await prepare(cfg.db, userId, nowMs);
    await withIdempotency(cfg.db, userId, key, 'POST /scaling/step-down', async (trx) => {
      await stepDownTier(trx, userId, today, nowMs);
      return { ok: true };
    });
    return c.json(await scalingAfter(userId, nowMs));
  });

  app.post('/scaling/not-now', async (c) => {
    const { userId } = c.get('principal');
    const nowMs = c.get('nowMs');
    requireIdempotencyKey(c.req.header('idempotency-key'));
    // One notice per eligibility period, then nothing (scaling safety rule 5).
    await cfg.db.updateTable('notifications').set({ seen_at: new Date(nowMs) })
      .where('user_id', '=', userId).where('kind', '=', 'eligibility').where('seen_at', 'is', null)
      .execute();
    return c.json(await scalingAfter(userId, nowMs));
  });

  app.put('/limits/max-daily-loss', async (c) => {
    const { userId } = c.get('principal');
    const nowMs = c.get('nowMs');
    const key = requireIdempotencyKey(c.req.header('idempotency-key'));
    const body = parse(COMMANDS.setMaxDailyLoss.body, await c.req.json()) as { cents: number; review?: unknown };
    const { today } = await prepare(cfg.db, userId, nowMs);
    const r = await withIdempotency(cfg.db, userId, key, 'PUT /limits/max-daily-loss', async (trx) =>
      setMaxDailyLoss(trx, userId, body.cents, body.review, today, nowMs));
    const state = await scalingAfter(userId, nowMs);
    return c.json({ ...state, ...(r.body as object) });
  });

  app.post('/limits/max-daily-loss/confirm', async (c) => {
    const { userId } = c.get('principal');
    const nowMs = c.get('nowMs');
    const key = requireIdempotencyKey(c.req.header('idempotency-key'));
    const body = parse(COMMANDS.confirmLimitRaise.body, await c.req.json()) as { requestId: string };
    await withIdempotency(cfg.db, userId, key, 'POST /limits/max-daily-loss/confirm', async (trx) => {
      await confirmLimitRaise(trx, userId, body.requestId, nowMs);
      return { ok: true };
    });
    return c.json(await scalingAfter(userId, nowMs));
  });

  // ---- the Weekly Hunter Review (PRD 5.6)
  app.get('/weekly-reviews/:week', async (c) => {
    const { userId } = c.get('principal');
    const nowMs = c.get('nowMs');
    const { today } = await prepare(cfg.db, userId, nowMs);
    const raw = c.req.param('week') ?? '';
    const week = raw === 'latest' ? resolveWeek('latest', today) : resolveWeek(parseDay(raw), today);
    return c.json(await buildReview(cfg.db, userId, week));
  });

  app.post('/weekly-reviews/:week/submit', async (c) => {
    const { userId } = c.get('principal');
    const nowMs = c.get('nowMs');
    const key = requireIdempotencyKey(c.req.header('idempotency-key'));
    const { today } = await prepare(cfg.db, userId, nowMs);
    const raw = c.req.param('week') ?? '';
    const week = raw === 'latest' ? resolveWeek('latest', today) : resolveWeek(parseDay(raw), today);
    const body = parse(COMMANDS.submitWeeklyReview.body, await c.req.json());
    await withIdempotency(cfg.db, userId, key, 'POST /weekly-reviews/:week/submit', async (trx) => {
      await submitReview(trx, userId, week, body as never, nowMs);
      return { week };
    });
    return c.json(await buildReview(cfg.db, userId, week));
  });

  // ---- profile and settings (board 10, FR-02). Every change applies from the next day.
  const settingsAfter = async (userId: string, nowMs: number) => {
    const { today, snapshot } = await prepare(cfg.db, userId, nowMs);
    return buildSettings(cfg.db, userId, snapshot, today, nowMs);
  };

  app.get('/settings', async (c) => {
    const { userId } = c.get('principal');
    const nowMs = c.get('nowMs');
    return c.json(await settingsAfter(userId, nowMs));
  });

  /** One helper, because all eight settings commands have the same shape. */
  const settingsCommand = <N extends keyof typeof COMMANDS>(
    name: N, method: 'put' | 'post', path: string,
    run: (trx: Db, userId: string, body: never, today: string, nowMs: number) => Promise<void>,
  ) => {
    app[method](path, async (c) => {
      const { userId } = c.get('principal');
      const nowMs = c.get('nowMs');
      const key = requireIdempotencyKey(c.req.header('idempotency-key'));
      // The schema is picked by name at runtime, so the body is validated against a union
      // of schemas here and narrowed by the handler that receives it.
      const body = parse<unknown>(COMMANDS[name].body, await c.req.json().catch(() => ({})));
      const { today } = await prepare(cfg.db, userId, nowMs);
      await withIdempotency(cfg.db, userId, key, `${method.toUpperCase()} ${path}`, async (trx) => {
        await run(trx, userId, body as never, today, nowMs);
        return { ok: true };
      });
      return c.json(await settingsAfter(userId, nowMs));
    });
  };

  settingsCommand('setGeneralSettings', 'put', '/settings/general',
    (trx, userId, body, today) => setGeneral(trx, userId, body, today));
  settingsCommand('setSchedule', 'put', '/settings/schedule',
    (trx, userId, body, today) => setSchedule(trx, userId, body, today));
  settingsCommand('setHolidays', 'put', '/settings/holidays',
    (trx, userId, body) => setHolidays(trx, userId, (body as { holidays: never[] }).holidays));
  settingsCommand('setQuestTargets', 'put', '/settings/targets',
    (trx, userId, body, today) => setQuestTargets(trx, userId, (body as { targets: unknown }).targets, today));
  settingsCommand('setRules', 'put', '/settings/rules',
    (trx, userId, body, today) => setRules(trx, userId, (body as { rules: never[] }).rules, today));
  settingsCommand('setRestPolicy', 'put', '/settings/rest',
    (trx, userId, body, today) => setRestPolicy(trx, userId, (body as { restDaysPerWeek: number }).restDaysPerWeek, today));
  settingsCommand('setStrengthBaselines', 'put', '/settings/strength-baselines',
    (trx, userId, body, _today, nowMs) => setStrengthBaselines(trx, userId, body, nowMs));
  settingsCommand('equipTitle', 'post', '/titles/equip',
    (trx, userId, body) => equipTitle(trx, userId, (body as { code: string | null }).code));

  // The tiers are the one settings write with a rule behind it (AC-30), so it has its own route.
  app.put('/settings/tiers', async (c) => {
    const { userId } = c.get('principal');
    const nowMs = c.get('nowMs');
    const key = requireIdempotencyKey(c.req.header('idempotency-key'));
    const body = parse(COMMANDS.setTiers.body, await c.req.json()) as { tiers: never[] };
    await prepare(cfg.db, userId, nowMs);
    await guardApprovedDollarSl(cfg.db, userId, body.tiers, nowMs);
    await withIdempotency(cfg.db, userId, key, 'PUT /settings/tiers', async (trx) => {
      await setTiers(trx, userId, body.tiers);
      return { ok: true };
    });
    return c.json(await settingsAfter(userId, nowMs));
  });

  // ---- reports (boards 9 and 9b, PRD sections 7 and 9, AC-39, D26)
  app.get('/achievements', async (c) => {
    const { userId } = c.get('principal');
    const { snapshot } = await prepare(cfg.db, userId, c.get('nowMs'));
    return c.json(await buildAchievements(cfg.db, userId, snapshot));
  });

  app.get('/analysis', async (c) => {
    const { userId } = c.get('principal');
    const nowMs = c.get('nowMs');
    const { today, snapshot } = await prepare(cfg.db, userId, nowMs);
    return c.json(await buildAnalysis(cfg.db, userId, snapshot, today, nowMs));
  });

  app.get('/weekly-challenges/:week', async (c) => {
    const { userId } = c.get('principal');
    const nowMs = c.get('nowMs');
    const { today, snapshot } = await prepare(cfg.db, userId, nowMs);
    const raw = c.req.param('week') ?? '';
    const week = raw === 'latest' ? resolveWeek('latest', today) : resolveWeek(parseDay(raw), today);
    return c.json(await buildChallenges(cfg.db, userId, week, snapshot, today));
  });

  app.get('/reports/monthly/:month', async (c) => {
    const { userId } = c.get('principal');
    const month = c.req.param('month') ?? '';
    if (!/^\d{4}-\d{2}$/.test(month)) fail('VALIDATION_FAILED', 'the month must be YYYY-MM');
    await prepare(cfg.db, userId, c.get('nowMs'));
    return c.json(await buildMonthly(cfg.db, userId, month));
  });

  app.get('/ledger', async (c) => {
    const { userId } = c.get('principal');
    const nowMs = c.get('nowMs');
    const { today } = await prepare(cfg.db, userId, nowMs);
    const q = parse(QUERIES.ledger.query, {
      from: c.req.query('from') ?? addDays(today, -29),
      to: c.req.query('to') ?? today,
      ...(c.req.query('currency') ? { currency: c.req.query('currency') } : {}),
      ...(c.req.query('attribute') ? { attribute: c.req.query('attribute') } : {}),
    }) as { from: string; to: string; currency?: 'HXP' | 'AXP'; attribute?: 'STR' };
    return c.json(await buildLedger(cfg.db, userId, q.from, q.to, {
      ...(q.currency ? { currency: q.currency } : {}),
      ...(q.attribute ? { attribute: q.attribute } : {}),
    }));
  });

  // ---- history and the notification feed (board 11, D29)
  app.get('/days/:date', async (c) => {
    const { userId } = c.get('principal');
    await prepare(cfg.db, userId, c.get('nowMs'));
    return c.json(await buildDay(cfg.db, userId, parseDay(c.req.param('date') ?? '')));
  });

  app.get('/history', async (c) => {
    const { userId } = c.get('principal');
    const { today } = await prepare(cfg.db, userId, c.get('nowMs'));
    const q = parse(QUERIES.history.query, { month: c.req.query('month') ?? today.slice(0, 7) });
    return c.json(await buildHistory(cfg.db, userId, q.month));
  });

  app.get('/notifications', async (c) => {
    const { userId } = c.get('principal');
    // Reading the feed finalizes first: the windows a Hunter is owed for yesterday
    // should be waiting the moment the app opens, not a refresh later.
    await prepare(cfg.db, userId, c.get('nowMs'));
    const q = parse(QUERIES.notifications.query, {
      ...(c.req.query('unseen') ? { unseen: c.req.query('unseen') } : {}),
    });
    return c.json(await buildNotifications(cfg.db, userId, q.unseen === true));
  });

  app.post('/notifications/:id/seen', async (c) => {
    const { userId } = c.get('principal');
    const key = requireIdempotencyKey(c.req.header('idempotency-key'));
    const nowMs = c.get('nowMs');
    const id = c.req.param('id') ?? '';
    await withIdempotency(cfg.db, userId, key, `POST /notifications/${id}/seen`, async (trx) => {
      await markSeen(trx, userId, id, nowMs);
      return { ok: true };
    });
    return c.json({ ok: true });
  });

  app.post('/push-subscriptions', async (c) => {
    const { userId } = c.get('principal');
    const key = requireIdempotencyKey(c.req.header('idempotency-key'));
    const body = parse(COMMANDS.subscribePush.body, await c.req.json().catch(() => ({})));
    await withIdempotency(cfg.db, userId, key, 'POST /push-subscriptions', async (trx) => {
      await subscribePush(trx, userId, body.endpoint, body.keys);
      return { ok: true };
    });
    return c.json({ ok: true });
  });

  // ---- export and import (FR-30, NFR-08)
  app.get('/export', async (c) => {
    const { userId } = c.get('principal');
    const nowMs = c.get('nowMs');
    await prepare(cfg.db, userId, nowMs);
    const bundle = await exportAll(cfg.db, userId, nowMs);

    const table = c.req.query('table');
    if (table) {
      if (!(table in bundle.tables)) fail('NOT_FOUND', `no table ${table} in the export`);
      return new Response(toCsv(bundle.tables[table] ?? []), {
        headers: {
          'content-type': 'text/csv; charset=utf-8',
          'content-disposition': `attachment; filename="slr-${table}-${bundle.exportedAt.slice(0, 10)}.csv"`,
        },
      });
    }
    return new Response(JSON.stringify(bundle, null, 2), {
      headers: {
        'content-type': 'application/json; charset=utf-8',
        'content-disposition': `attachment; filename="slr-export-${bundle.exportedAt.slice(0, 10)}.json"`,
      },
    });
  });

  app.post('/import', async (c) => {
    const { userId } = c.get('principal');
    const key = requireIdempotencyKey(c.req.header('idempotency-key'));
    const body = await c.req.json().catch(() => null);
    const r = await withIdempotency(cfg.db, userId, key, 'POST /import', async (trx) =>
      importAll(trx, userId, body));
    return c.json(r.body);
  });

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
