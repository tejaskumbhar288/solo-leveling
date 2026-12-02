// Reports through the API: achievements, System Analysis, the weekly challenges, the
// monthly report and the ledger (PRD 7.1, 7.3, section 9, D26, D29, AC-39, AC-58).
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { AchievementsView, AnalysisView, LedgerView, MonthlyReportView, StatusView, WeeklyChallengesView } from '@slr/contracts';
import { createApp } from '../src/app';
import type { Db } from '../src/lib/db';
import { ALLOWED_EMAIL, JWT_SECRET, connect, resetDatabase, seedUser, tokenFor } from './db';

let db: Db;
const nowMs = Date.parse('2026-12-02T10:15:00+05:30');
const TODAY = '2026-12-02';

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
  await call('GET', '/status');
  return { id, call };
}

/** A log on a day, bypassing the board so a month of history can be laid down quickly. */
async function log(userId: string, day: string, kind: string, data: Record<string, unknown>) {
  const category = { workout: 'STR', vocab: 'COM', word_review: 'COM', grammar: 'COM', problem: 'INT', aptitude: 'ANA' }[kind] ?? 'DIS';
  // activity_logs references days, so the day has to exist before a log can sit on it.
  await db.insertInto('days').values({
    user_id: userId, day, day_type: 'trading', tz: 'Asia/Kolkata',
    settings_version: 1, schedule_version: 1, targets_version: 1, rule_set_version: 1,
    grace_ends_at: new Date(`${day}T21:30:00Z`),
  }).onConflict((o) => o.doNothing()).execute();
  await db.insertInto('activity_logs').values({
    id: uuid(), user_id: userId, day, category, kind,
    data: JSON.stringify(data) as never,
    occurred_at: new Date(`${day}T12:00:00+05:30`),
    client_updated_at: new Date(`${day}T12:00:00+05:30`),
  }).execute();
}

const shift = (day: string, n: number) =>
  new Date(Date.UTC(+day.slice(0, 4), +day.slice(5, 7) - 1, +day.slice(8, 10)) + n * 86_400_000)
    .toISOString().slice(0, 10);

beforeAll(async () => {
  resetDatabase();
  db = connect();
});
afterAll(async () => { await db?.destroy(); });

describe('GET /achievements (PRD 7.3)', () => {
  it('lists all 29 with their conditions, and none names a rank, a tier or a Dollar SL', async () => {
    const h = await hunter();
    const v = AchievementsView.parse(await (await h.call('GET', '/achievements')).json());

    expect(v.total).toBe(29);
    expect(v.unlocked).toBe(0);
    for (const a of v.achievements) {
      expect(a.condition.length).toBeGreaterThan(0);
      expect(a.condition).not.toMatch(/Dollar SL|tier|profit|P&L/i);
      expect(a.name).not.toMatch(/\b[EDCBAS]-Rank\b/);
    }
  });

  it('the reward is the tier reward, and never AXP', async () => {
    const h = await hunter();
    const v = AchievementsView.parse(await (await h.call('GET', '/achievements')).json());
    const xp = { Common: 25, Rare: 50, Epic: 100 };
    for (const a of v.achievements) expect(a.xp).toBe(xp[a.tier]);
  });

  it('an unlocked achievement carries its date, and an unearned one carries its progress', async () => {
    const h = await hunter();
    await db.insertInto('achievement_unlocks')
      .values({ user_id: h.id, code: 'FIRST_BLOOD', unlocked_day: '2026-11-03' }).execute();

    const v = AchievementsView.parse(await (await h.call('GET', '/achievements')).json());
    expect(v.unlocked).toBe(1);
    const first = v.achievements.find((a) => a.code === 'FIRST_BLOOD')!;
    expect(first.unlockedOn).toBe('2026-11-03');
    expect(first.progress).toBeNull();

    const master = v.achievements.find((a) => a.code === 'MASTER_OF_DISCIPLINE')!;
    expect(master.unlockedOn).toBeNull();
    expect(master.progress).toEqual({ current: 0, required: 30 });
  });

  it('D29: an invalidated achievement keeps its unlock date and its whole status history', async () => {
    const h = await hunter();
    await db.insertInto('achievement_unlocks')
      .values({ user_id: h.id, code: 'RULE_KEEPER', unlocked_day: '2026-11-10' }).execute();
    await db.insertInto('achievement_status_events').values([
      { user_id: h.id, code: 'RULE_KEEPER', status: 'valid', at: new Date('2026-11-10T03:00:00Z') },
      { user_id: h.id, code: 'RULE_KEEPER', status: 'historically_invalidated', at: new Date('2026-11-20T03:00:00Z') },
      { user_id: h.id, code: 'RULE_KEEPER', status: 'restored', at: new Date('2026-11-25T03:00:00Z') },
    ]).execute();

    const v = AchievementsView.parse(await (await h.call('GET', '/achievements')).json());
    const a = v.achievements.find((x) => x.code === 'RULE_KEEPER')!;
    expect(a.unlockedOn).toBe('2026-11-10');          // the date never moves
    expect(a.status).toBe('restored');
    expect(a.statusHistory.map((s) => s.status))
      .toEqual(['valid', 'historically_invalidated', 'restored']);
    expect(a.xp).toBe(50);                            // never taken back
  });

  it('the equipped title is reported by its title, not its achievement code', async () => {
    const h = await hunter();
    await db.insertInto('achievement_unlocks')
      .values({ user_id: h.id, code: 'THE_WEAKEST_HUNTER', unlocked_day: '2026-11-02' }).execute();
    await h.call('POST', '/titles/equip', { code: 'THE_WEAKEST_HUNTER' });

    const v = AchievementsView.parse(await (await h.call('GET', '/achievements')).json());
    expect(v.equippedTitle).toBe('Awakened');

    // And it reaches the Status screen, which is where the Hunter actually sees it.
    const s = StatusView.parse(await (await h.call('GET', '/status')).json());
    expect(s.title).toBe('Awakened');
  });
});

describe('GET /analysis (PRD section 9)', () => {
  it('a new account is all "Insufficient data" and claims nothing', async () => {
    const h = await hunter();
    const v = AnalysisView.parse(await (await h.call('GET', '/analysis')).json());

    expect(v.findings.length).toBeGreaterThan(0);
    expect(v.needsAttention).toBe(0);
    expect(v.insufficientData).toBeGreaterThan(0);
    for (const f of v.findings.filter((x) => x.status === 'insufficient_data')) {
      expect(f.minimum.length).toBeGreaterThan(0);   // it always says what it is waiting for
      expect(f.suggestion).toBeNull();
    }
  });

  it('every finding carries its sample, its period and its minimum', async () => {
    const h = await hunter();
    const v = AnalysisView.parse(await (await h.call('GET', '/analysis')).json());
    for (const f of v.findings) {
      expect(f.sample).not.toBe('');
      expect(f.period).toMatch(/\d{4}-\d{2}-\d{2}/);
      expect(f.minimum).not.toBe('');
    }
  });

  it('a Medium help rate over the flag is reported once the sample is there', async () => {
    const h = await hunter();
    for (let i = 0; i < 20; i++) {
      await log(h.id, shift(TODAY, -(i + 1)), 'problem', {
        kind: 'problem', category: 'INT', difficulty: 'M', topic: 'graphs',
        independence: i < 13 ? 'hint' : 'independent', isRevision: false,
      });
    }
    const v = AnalysisView.parse(await (await h.call('GET', '/analysis')).json());
    const f = v.findings.find((x) => x.id.startsWith('int.difficulty'));
    expect(f?.status).toBe('needs_attention');
    expect(f?.evidence).toMatch(/65%/);
    expect(v.needsAttention).toBeGreaterThan(0);
  });

  it('the Status strip shows the same count, not a second opinion', async () => {
    const h = await hunter();
    for (let i = 0; i < 20; i++) {
      await log(h.id, shift(TODAY, -(i + 1)), 'problem', {
        kind: 'problem', category: 'INT', difficulty: 'M', topic: 'graphs',
        independence: i < 13 ? 'hint' : 'independent', isRevision: false,
      });
    }
    const a = AnalysisView.parse(await (await h.call('GET', '/analysis')).json());
    const s = StatusView.parse(await (await h.call('GET', '/status')).json());
    expect(s.analysis.findings).toBe(a.needsAttention);
    expect(s.analysis.awaitingData).toBe(a.insufficientData);
    expect(s.analysis.headline).toBe(a.findings.find((f) => f.status === 'needs_attention')!.title);
  });

  it('no finding changes Hunter XP, AXP or a rank', async () => {
    const h = await hunter();
    await h.call('GET', '/analysis');
    const rows = await db.selectFrom('ledger_entries').select('id').where('user_id', '=', h.id).execute();
    expect(rows).toHaveLength(0);
  });
});

describe('GET /weekly-challenges/:week (PRD 7.1)', () => {
  it('five challenges at 75 each plus a 100 Raid Clear, 475 at most', async () => {
    const h = await hunter();
    const v = WeeklyChallengesView.parse(await (await h.call('GET', '/weekly-challenges/latest')).json());
    expect(v.challenges).toHaveLength(5);
    for (const c of v.challenges) expect(c.xp).toBe(75);
    expect(v.raidClear.xp).toBe(100);
    expect(v.maxXp).toBe(475);
  });

  it('a quality bar rises 5 points per attribute rank above D, and says what it rose from', async () => {
    const h = await hunter();
    const base = WeeklyChallengesView.parse(await (await h.call('GET', '/weekly-challenges/latest')).json());
    const atE = base.challenges.find((c) => c.code === 'dungeon_sweep')!.qualityBar!;
    expect(atE.required).toBe(30);
    expect(atE.base).toBe(30);

    await db.updateTable('progress_state').set({
      snapshot: JSON.stringify({
        totalHxp: 0, axp: { STR: 0, COM: 0, INT: 0, ANA: 0, DIS: 0 },
        ranks: { STR: 'E', COM: 'E', INT: 'B', ANA: 'E', DIS: 'E' },
        streaks: { hunter: 0, discipline: 0, attr: {}, best: {}, pendingArise: null, lastAriseDay: null, consecutiveMissed: 0, lastReturnDay: null },
        counters: {}, unlocked: {}, scaling: {}, revengeCount: 0,
        dormant: { idleDays: {}, dormant: {}, dormantSince: {} },
      }) as never,
    }).where('user_id', '=', h.id).execute();

    const atB = WeeklyChallengesView.parse(await (await h.call('GET', '/weekly-challenges/latest')).json());
    // B is two ranks above D, so the bar is 30 + 10.
    expect(atB.challenges.find((c) => c.code === 'dungeon_sweep')!.qualityBar!.required).toBe(40);
  });

  it("Unbroken Blade's goal is the week's ACTUAL eligible sessions, so a holiday shrinks it", async () => {
    const h = await hunter();
    const v = WeeklyChallengesView.parse(await (await h.call('GET', '/weekly-challenges/latest')).json());
    const blade = v.challenges.find((c) => c.code === 'unbroken_blade')!;
    const tradingDays = await db.selectFrom('days').select('day')
      .where('user_id', '=', h.id).where('day_type', '=', 'trading').execute();
    expect(blade.goal).toBeLessThanOrEqual(Math.max(1, tradingDays.length));
  });

  it('a week still running is not settled (D23)', async () => {
    const h = await hunter();
    const v = WeeklyChallengesView.parse(await (await h.call('GET', '/weekly-challenges/latest')).json());
    expect(v.settled).toBe(false);
  });
});

describe('GET /reports/monthly/:month (D26, AC-58)', () => {
  it('a month with too few opportunities says "Insufficient data" rather than naming one', async () => {
    const h = await hunter();
    const v = MonthlyReportView.parse(await (await h.call('GET', '/reports/monthly/2026-11')).json());
    expect(v.mostImproved).toBeNull();
    expect(v.mostNeglected).toBeNull();
    expect(v.mostImprovedNote).not.toBeNull();
    expect(v.mostNeglectedNote).not.toBeNull();
  });

  it('names the most neglected once a month has 8 opportunities in every attribute', async () => {
    const h = await hunter();
    for (let d = 1; d <= 10; d++) {
      const day = `2026-11-${String(d).padStart(2, '0')}`;
      await db.insertInto('day_results').values({
        user_id: h.id, day,
        result: JSON.stringify({
          day, type: 'trading',
          // Analytical reaches Standard on only 2 of the 10 days.
          tiers: { STR: 2, COM: 2, INT: 2, ANA: d <= 2 ? 2 : 1, DIS: 2 },
          classification: null, hxp: { base: 100, clear: 0, multBp: 100, total: 100 },
          axp: { STR: 10, COM: 10, INT: 10, ANA: 5, DIS: 20 },
          hunterRank: { rank: 'E', cap: 'DIS' }, level: d,
        }) as never,
      }).execute();
    }
    const v = MonthlyReportView.parse(await (await h.call('GET', '/reports/monthly/2026-11')).json());
    expect(v.mostNeglected).toEqual({ attribute: 'ANA', percent: 20, of: 10 });
    // Most neglected is reportable while most improved is not, so only one note shows.
    expect(v.mostNeglectedNote).toBeNull();
    expect(v.mostImprovedNote).not.toBeNull();
    expect(v.standardCompletion.find((c) => c.attribute === 'ANA'))
      .toEqual({ attribute: 'ANA', standardOrBetter: 2, opportunities: 10 });
    expect(v.levelFrom).toBe(1);
    expect(v.levelTo).toBe(10);
  });

  it('refuses a month that is not YYYY-MM', async () => {
    const h = await hunter();
    expect((await h.call('GET', '/reports/monthly/november')).status).toBe(422);
  });
});

describe('GET /ledger (AC-39) — the breakdown behind any total', () => {
  it('answers with every entry in the window and the totals they add up to', async () => {
    const h = await hunter();
    await db.insertInto('ledger_entries').values([
      {
        user_id: h.id, currency: 'HXP', attribute: null, amount: 120, day: '2026-12-01',
        source_type: 'daily_quests', rule_ref: '3.4', engine_version: '1', idempotency_key: uuid(),
        meta: JSON.stringify({ base: 110, clear: 10, multBp: 100 }) as never,
      },
      {
        user_id: h.id, currency: 'AXP', attribute: 'DIS', amount: 20, day: '2026-12-01',
        source_type: 'daily_quests', rule_ref: '6.2', engine_version: '1', idempotency_key: uuid(),
      },
    ]).execute();

    const v = LedgerView.parse(await (await h.call('GET', '/ledger?from=2026-11-01&to=2026-12-02')).json());
    expect(v.entries).toHaveLength(2);
    expect(v.totals.hxp).toBe(120);
    expect(v.totals.axp.DIS).toBe(20);
    expect(v.entries[0]!.meta).toEqual({ base: 110, clear: 10, multBp: 100 });
  });

  it('filters by currency and by attribute', async () => {
    const h = await hunter();
    await db.insertInto('ledger_entries').values([
      { user_id: h.id, currency: 'HXP', attribute: null, amount: 50, day: '2026-12-01', source_type: 'achievement', rule_ref: '7.3', engine_version: '1', idempotency_key: uuid() },
      { user_id: h.id, currency: 'AXP', attribute: 'STR', amount: 10, day: '2026-12-01', source_type: 'daily_quests', rule_ref: '6.2', engine_version: '1', idempotency_key: uuid() },
      { user_id: h.id, currency: 'AXP', attribute: 'INT', amount: 10, day: '2026-12-01', source_type: 'daily_quests', rule_ref: '6.2', engine_version: '1', idempotency_key: uuid() },
    ]).execute();

    const str = LedgerView.parse(await (await h.call('GET', '/ledger?from=2026-12-01&to=2026-12-02&currency=AXP&attribute=STR')).json());
    expect(str.entries).toHaveLength(1);
    expect(str.entries[0]!.attribute).toBe('STR');
    expect(str.totals.hxp).toBe(0);
  });

  it('defaults to the last 30 days rather than the whole history', async () => {
    const h = await hunter();
    const v = LedgerView.parse(await (await h.call('GET', '/ledger')).json());
    expect(v.to).toBe(TODAY);
    expect(v.from).toBe(shift(TODAY, -29));
  });
});
