// Dollar SL scaling through the API (PRD 5.7, FR-40, FR-46, FR-47, D28).
// Safety rule 1: a tier change earns 0 Hunter XP, 0 AXP and no achievement.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { ScalingState } from '@slr/contracts';
import { createApp } from '../src/app';
import type { Db } from '../src/lib/db';
import { ALLOWED_EMAIL, JWT_SECRET, connect, resetDatabase, seedUser, tokenFor } from './db';

let db: Db;
let nowMs = Date.parse('2026-12-01T10:15:00Z');

const app = () => createApp({
  db, jwtSecret: JWT_SECRET, allowedEmail: ALLOWED_EMAIL, audience: 'authenticated',
  tickSecret: 'tick-secret', now: () => nowMs,
});

let seq = 0;
const uuid = () => `00000000-0000-4000-8000-${String(++seq).padStart(12, '0')}`;

async function hunter() {
  const id = uuid();
  await seedUser(db, ALLOWED_EMAIL, id);
  const token = await tokenFor(ALLOWED_EMAIL, id);
  const call = (method: string, path: string, body?: unknown) =>
    app().request(`/api/v1${path}`, {
      method,
      headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json', 'idempotency-key': uuid() },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
  const state = async () => ScalingState.parse(await (await call('GET', '/scaling/state')).json());
  await call('GET', '/status');
  return { id, call, state };
}

/** Configure tier 2 and put the Hunter at C-Rank Discipline with a long clean run. */
async function readyToScale(h: Awaited<ReturnType<typeof hunter>>, opts: { run?: number; limit?: boolean } = {}) {
  const run = opts.run ?? 30;
  await db.updateTable('dollar_sl_tiers')
    .set({ dollar_sl_cents: '3000', max_daily_loss_cents: '6000' })
    .where('user_id', '=', h.id).where('tier_no', '=', 2).execute();

  if (opts.limit !== false) {
    await db.insertInto('risk_profile_versions').values({
      user_id: h.id, approved_dollar_sl_cents: '2000', max_daily_loss_cents: '4000',
      tier_no: 1, effective_at: new Date(Date.parse('2026-10-01T00:00:00Z')), source: 'limit_first_set',
    }).execute();
  }

  await db.updateTable('progress_state').set({ snapshot: JSON.stringify({
    totalHxp: 5000, axp: { STR: 0, COM: 0, INT: 0, ANA: 0, DIS: 2000 },
    ranks: { STR: 'E', COM: 'E', INT: 'E', ANA: 'E', DIS: 'C' },
    streaks: { hunter: 0, discipline: run, attr: { STR: 0, COM: 0, INT: 0, ANA: 0 }, best: { hunter: 0, discipline: run, STR: 0, COM: 0, INT: 0, ANA: 0 }, pendingArise: null, lastAriseDay: null, consecutiveMissed: 0, lastReturnDay: null },
    counters: {}, unlocked: {}, scaling: {}, revengeCount: 0,
    dormant: { idleDays: {}, dormant: { STR: false, COM: false, INT: false, ANA: false, DIS: false }, dormantSince: {} },
  }) as never }).where('user_id', '=', h.id).execute();

  // A run of finalized, clean sessions behind it.
  await seedCleanSessions(h.id, run);
}

/** Write `n` finalized trading days with a clean session each, ending before today. */
async function seedCleanSessions(userId: string, n: number) {
  const answers = { R1: true, R2: true, R3b: true, R3c: true, R4: true, R5: true, R6: true, R7: true, R8: true };
  let cursor = Date.parse('2026-12-01T00:00:00Z') - 86_400_000;
  let made = 0;
  while (made < n) {
    const d = new Date(cursor);
    const wd = d.getUTCDay();
    if (wd !== 0 && wd !== 6) {
      const day = d.toISOString().slice(0, 10);
      await db.insertInto('days').values({
        user_id: userId, day, day_type: 'trading', tz: 'Asia/Kolkata',
        settings_version: 1, schedule_version: 1, targets_version: 1, rule_set_version: 1,
        status: 'open', grace_ends_at: new Date(cursor + 2 * 86_400_000),
      }).onConflict((o) => o.columns(['user_id', 'day']).doUpdateSet({ status: 'open' })).execute();
      const s = await db.insertInto('trading_sessions').values({
        user_id: userId, day,
        answers: JSON.stringify(answers) as never,
        journal: 'Followed the plan.',
        report_submitted_at: new Date(cursor + 20 * 3600_000),
        check_in_at: new Date(cursor + 17 * 3600_000),
      }).returning('id').executeTakeFirstOrThrow();
      await db.insertInto('trade_entries').values({
        id: uuid(), user_id: userId, session_id: s.id,
        entry_at: new Date(cursor + 17.5 * 3600_000),
        planned_dollar_sl_cents: '1800', exit_type: 'target',
      }).execute();
      await db.updateTable('days').set({ status: 'finalized', finalized_at: new Date(cursor) })
        .where('user_id', '=', userId).where('day', '=', day).execute();
      made += 1;
    }
    cursor -= 86_400_000;
  }
}

beforeAll(async () => {
  resetDatabase();
  db = connect();
});
afterAll(async () => { await db?.destroy(); });

describe('GET /scaling/state', () => {
  it('a new Hunter is Tier 1 at $20, with max daily loss Not set (PRD 5.2)', async () => {
    const h = await hunter();
    const s = await h.state();
    expect(s.currentTier).toBe(1);
    expect(s.approvedDollarSlCents).toBe(2000);
    expect(s.maxDailyLossCents).toBeNull();
    expect(s.phase).toBe('stable');
    expect(s.pending).toBeNull();
  });

  it('is not eligible, and says exactly why', async () => {
    const h = await hunter();
    const s = await h.state();
    expect(s.eligibility.eligible).toBe(false);
    expect(s.eligibility.failed).toContain('Requires C-Rank');
    expect(s.eligibility.failed).toContain('Set a max daily loss first');
    expect(s.eligibility.failed.some((f) => f.includes('Run 0 of 30'))).toBe(true);
  });

  it('offers no preview while the next tier has no amounts, because they are never invented', async () => {
    const h = await hunter();
    expect((await h.state()).preview).toBeNull();
  });

  it('lists the rank ladder as availability, never as an expectation', async () => {
    const h = await hunter();
    const p = await (await h.call('GET', '/scaling/progression')).json();
    expect(p.ladder.map((l: { rank: string }) => l.rank)).toEqual(['E', 'D', 'C', 'B', 'A', 'S']);
    expect(p.ladder.find((l: { rank: string }) => l.rank === 'C').meaning).toContain('May take');
    expect(p.ladder.find((l: { rank: string }) => l.rank === 'D').meaning).toContain('No scaling');
  });
});

describe('5.7 — the automatic checks', () => {
  it('a full run at C-Rank with a limit set is eligible', async () => {
    const h = await hunter();
    await readyToScale(h);
    const s = await h.state();
    expect(s.eligibility.tierNo).toBe(2);
    expect(s.eligibility.run).toBe(30);
    expect(s.eligibility.requiredRun).toBe(30);
    expect(s.eligibility.failed).toEqual([]);
    expect(s.eligibility.eligible).toBe(true);
  });

  it('a short run is not eligible, and the shortfall is named', async () => {
    const h = await hunter();
    await readyToScale(h, { run: 12 });
    const s = await h.state();
    expect(s.eligibility.eligible).toBe(false);
    expect(s.eligibility.failed.some((f) => f.includes('Run 12 of 30'))).toBe(true);
  });

  it('no max daily loss blocks eligibility however long the run (PRD 5.2)', async () => {
    const h = await hunter();
    await readyToScale(h, { limit: false });
    const s = await h.state();
    expect(s.eligibility.eligible).toBe(false);
    expect(s.eligibility.failed).toContain('Set a max daily loss first');
  });

  it('shows the next tier in plain dollars for the deliberate review', async () => {
    const h = await hunter();
    await readyToScale(h);
    const s = await h.state();
    expect(s.preview).toMatchObject({
      tierNo: 2, dollarSlCents: 3000, maxDailyLossCents: 6000,
      threeStopOutsCents: 9000, oneMaxLossDayCents: 6000,
    });
  });
});

describe('FR-40 — assessment, approval, cooling-off, activation', () => {
  it('refuses an assessment that is not eligible, listing the failed checks', async () => {
    const h = await hunter();
    const res = await h.call('POST', '/scaling/assessments', { tierNo: 2 });
    expect(res.status).toBe(409);
    const p = await res.json();
    expect(p.code).toBe('NOT_ELIGIBLE');
    expect(p.failed.length).toBeGreaterThan(0);
  });

  it('refuses an approval before the deliberate review is done', async () => {
    const h = await hunter();
    await readyToScale(h);
    const res = await h.call('POST', '/scaling/approvals', {
      tierNo: 2, confirmToken: uuid(), acknowledgedDollarSlCents: 3000, acknowledgedMaxDailyLossCents: 6000,
    });
    expect(res.status).toBe(409);
    expect((await res.json()).failed).toContain('Deliberate review not completed');
  });

  it('approves into exactly 24 h of cooling-off, then the next 03:00', async () => {
    const h = await hunter();
    await readyToScale(h);
    const started = await (await h.call('POST', '/scaling/assessments', { tierNo: 2 })).json();
    await h.call('POST', `/scaling/assessments/${started.assessmentId}/review`, {
      canAcceptLosses: true,
      executionChanges: 'Half size for the first week at the new Dollar SL.',
      stepDownTrigger: 'Two risk slips in a fortnight.',
    });

    const res = await h.call('POST', '/scaling/approvals', {
      tierNo: 2, confirmToken: uuid(), acknowledgedDollarSlCents: 3000, acknowledgedMaxDailyLossCents: 6000,
    });
    expect(res.status).toBe(200);
    const s = ScalingState.parse(await res.json());
    expect(s.phase).toBe('cooling');
    expect(s.pending!.toTier).toBe(2);
    expect(Date.parse(s.pending!.coolingEndsAt) - nowMs).toBe(24 * 3600_000);
    // Activation is the first 03:00 IST after cooling-off ends.
    expect(new Date(s.pending!.effectiveAt).toISOString()).toBe('2026-12-02T21:30:00.000Z');
    expect(s.pending!.cancellable).toBe(true);
    // The Dollar SL has NOT moved yet.
    expect(s.approvedDollarSlCents).toBe(2000);
  });

  it('can be cancelled right up to activation', async () => {
    const h = await hunter();
    await readyToScale(h);
    const started = await (await h.call('POST', '/scaling/assessments', { tierNo: 2 })).json();
    await h.call('POST', `/scaling/assessments/${started.assessmentId}/review`, {
      canAcceptLosses: true, executionChanges: 'x', stepDownTrigger: 'y',
    });
    await h.call('POST', '/scaling/approvals', {
      tierNo: 2, confirmToken: uuid(), acknowledgedDollarSlCents: 3000, acknowledgedMaxDailyLossCents: 6000,
    });

    const s = ScalingState.parse(await (await h.call('POST', '/scaling/approvals/x/cancel', {})).json());
    expect(s.phase).toBe('stable');
    expect(s.pending).toBeNull();
    expect(s.currentTier).toBe(1);
  });

  it('activates at the appointed moment and starts probation, with no cron involved', async () => {
    const h = await hunter();
    await readyToScale(h);
    const started = await (await h.call('POST', '/scaling/assessments', { tierNo: 2 })).json();
    await h.call('POST', `/scaling/assessments/${started.assessmentId}/review`, {
      canAcceptLosses: true, executionChanges: 'x', stepDownTrigger: 'y',
    });
    await h.call('POST', '/scaling/approvals', {
      tierNo: 2, confirmToken: uuid(), acknowledgedDollarSlCents: 3000, acknowledgedMaxDailyLossCents: 6000,
    });

    const saved = nowMs;
    nowMs = Date.parse('2026-12-02T21:30:00Z');
    const s = await h.state();
    expect(s.currentTier).toBe(2);
    expect(s.approvedDollarSlCents).toBe(3000);
    expect(s.maxDailyLossCents).toBe(6000);
    expect(s.phase).toBe('probation');
    expect(s.probation).toMatchObject({ of: 10 });

    const note = await db.selectFrom('notifications').selectAll()
      .where('user_id', '=', h.id).where('kind', '=', 'tier_activated').executeTakeFirst();
    expect(JSON.stringify(note!.payload)).toContain('stepping down is always available');
    nowMs = saved;
  });

  it('FR-46: not one of these steps writes a ledger entry', async () => {
    const h = await hunter();
    await readyToScale(h);
    const started = await (await h.call('POST', '/scaling/assessments', { tierNo: 2 })).json();
    await h.call('POST', `/scaling/assessments/${started.assessmentId}/review`, {
      canAcceptLosses: true, executionChanges: 'x', stepDownTrigger: 'y',
    });
    await h.call('POST', '/scaling/approvals', {
      tierNo: 2, confirmToken: uuid(), acknowledgedDollarSlCents: 3000, acknowledgedMaxDailyLossCents: 6000,
    });
    const saved = nowMs;
    nowMs = Date.parse('2026-12-02T21:30:00Z');
    await h.state();
    nowMs = saved;

    const ledger = await db.selectFrom('ledger_entries').selectAll().where('user_id', '=', h.id).execute();
    expect(ledger).toEqual([]);
    const unlocks = await db.selectFrom('achievement_unlocks').selectAll().where('user_id', '=', h.id).execute();
    expect(unlocks).toEqual([]);
  });
});

describe('5.7 / D28 — stepping down', () => {
  it('is refused at Tier 1, because there is nowhere below it', async () => {
    const h = await hunter();
    const res = await h.call('POST', '/scaling/step-down', {});
    expect(res.status).toBe(422);
  });

  it('is immediate and lowers the approved Dollar SL at once', async () => {
    const h = await hunter();
    await readyToScale(h);
    const started = await (await h.call('POST', '/scaling/assessments', { tierNo: 2 })).json();
    await h.call('POST', `/scaling/assessments/${started.assessmentId}/review`, {
      canAcceptLosses: true, executionChanges: 'x', stepDownTrigger: 'y',
    });
    await h.call('POST', '/scaling/approvals', {
      tierNo: 2, confirmToken: uuid(), acknowledgedDollarSlCents: 3000, acknowledgedMaxDailyLossCents: 6000,
    });
    nowMs = Date.parse('2026-12-02T21:30:00Z');
    expect((await h.state()).currentTier).toBe(2);

    const s = ScalingState.parse(await (await h.call('POST', '/scaling/step-down', {})).json());
    expect(s.currentTier).toBe(1);
    expect(s.approvedDollarSlCents).toBe(2000);
    nowMs = Date.parse('2026-12-01T10:15:00Z');
  });

  it('is recorded as never penalised', async () => {
    const h = await hunter();
    await readyToScale(h);
    const started = await (await h.call('POST', '/scaling/assessments', { tierNo: 2 })).json();
    await h.call('POST', `/scaling/assessments/${started.assessmentId}/review`, {
      canAcceptLosses: true, executionChanges: 'x', stepDownTrigger: 'y',
    });
    await h.call('POST', '/scaling/approvals', {
      tierNo: 2, confirmToken: uuid(), acknowledgedDollarSlCents: 3000, acknowledgedMaxDailyLossCents: 6000,
    });
    nowMs = Date.parse('2026-12-02T21:30:00Z');
    await h.state();
    await h.call('POST', '/scaling/step-down', {});

    const p = await (await h.call('GET', '/scaling/progression')).json();
    const down = p.history.find((x: { type: string }) => x.type === 'step_down');
    expect(down.note).toContain('never penalised');
    nowMs = Date.parse('2026-12-01T10:15:00Z');
  });
});

describe('FR-47 — the max daily loss', () => {
  it('setting it for the first time is immediate', async () => {
    const h = await hunter();
    const res = await h.call('PUT', '/limits/max-daily-loss', { cents: 4000 });
    expect(res.status).toBe(200);
    const s = ScalingState.parse(await res.json());
    expect(s.maxDailyLossCents).toBe(4000);
  });

  it('lowering it is immediate too', async () => {
    const h = await hunter();
    await h.call('PUT', '/limits/max-daily-loss', { cents: 4000 });
    const s = ScalingState.parse(await (await h.call('PUT', '/limits/max-daily-loss', { cents: 3000 })).json());
    expect(s.maxDailyLossCents).toBe(3000);
  });

  it('raising it needs its review, then 24 h, then an explicit confirmation', async () => {
    const h = await hunter();
    await h.call('PUT', '/limits/max-daily-loss', { cents: 4000 });

    const noReview = await h.call('PUT', '/limits/max-daily-loss', { cents: 8000 });
    expect(noReview.status).toBe(422);

    const res = await h.call('PUT', '/limits/max-daily-loss', {
      cents: 8000,
      review: { whyRaising: 'The account grew.', whatChanges: 'Stop after two losers.' },
    });
    const body = await res.json();
    expect(body.immediate).toBe(false);
    expect(body.maxDailyLossCents).toBe(4000);   // unchanged until confirmed

    const early = await h.call('POST', '/limits/max-daily-loss/confirm', {
      requestId: body.requestId, confirmToken: uuid(),
    });
    expect(early.status).toBe(409);
    expect((await early.json()).code).toBe('COOLING_OFF_ACTIVE');

    nowMs += 24 * 3600_000 + 1000;
    const ok = await h.call('POST', '/limits/max-daily-loss/confirm', {
      requestId: body.requestId, confirmToken: uuid(),
    });
    expect(ok.status).toBe(200);
    expect(ScalingState.parse(await ok.json()).maxDailyLossCents).toBe(8000);
    nowMs = Date.parse('2026-12-01T10:15:00Z');
  });
});

describe('the assessment record is append-only history', () => {
  it('the review is a NEW row, so the record of when the checks ran is never overwritten', async () => {
    const h = await hunter();
    await readyToScale(h);
    const started = await (await h.call('POST', '/scaling/assessments', { tierNo: 2 })).json();
    const res = await h.call('POST', `/scaling/assessments/${started.assessmentId}/review`, {
      canAcceptLosses: true, executionChanges: 'Half size for a week.', stepDownTrigger: 'Two risk slips.',
    });
    expect(res.status).toBe(200);

    const rows = await db.selectFrom('scaling_assessments').selectAll()
      .where('user_id', '=', h.id).orderBy('created_at', 'asc').execute();
    expect(rows).toHaveLength(2);
    expect(rows[0]!.id).toBe(started.assessmentId);
    expect(rows[0]!.review_answers).toBeNull();        // the original is untouched
    expect(rows[1]!.review_answers).not.toBeNull();
  });

  it('the database itself refuses an update to that table', async () => {
    const h = await hunter();
    await readyToScale(h);
    const started = await (await h.call('POST', '/scaling/assessments', { tierNo: 2 })).json();
    await expect(
      db.updateTable('scaling_assessments').set({ result: 'fail' }).where('id', '=', started.assessmentId).execute(),
    ).rejects.toThrow(/append-only/);
  });
});
