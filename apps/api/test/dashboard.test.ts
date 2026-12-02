// The Trading Discipline dashboard (PRD 5.5, 5.8). Adherence averages VERIFIED sessions;
// P&L is displayed and nothing else.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { DisciplineDashboard } from '@slr/contracts';
import { createApp } from '../src/app';
import type { Db } from '../src/lib/db';
import { ALLOWED_EMAIL, JWT_SECRET, connect, resetDatabase, seedUser, tokenFor } from './db';

let db: Db;
let nowMs = Date.parse('2026-12-01T12:30:00Z');

const app = () => createApp({
  db, jwtSecret: JWT_SECRET, allowedEmail: ALLOWED_EMAIL, audience: 'authenticated',
  tickSecret: 'tick-secret', now: () => nowMs,
});

let seq = 0;
const uuid = () => `00000000-0000-4000-8000-${String(++seq).padStart(12, '0')}`;

const allYes = { R1: true, R2: true, R3b: true, R4: true, R5: true, R6: true, R7: true, R8: true };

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
  const dash = async () => DisciplineDashboard.parse(await (await call('GET', '/discipline/dashboard')).json());
  return { id, call, dash };
}

/** Report a session on `day`, moving the clock there and back. */
async function reportOn(
  h: Awaited<ReturnType<typeof hunter>>,
  day: string,
  body: unknown,
  path: 'report' | 'no-trade' = 'report',
) {
  const saved = nowMs;
  nowMs = Date.parse(`${day}T12:30:00Z`);
  await h.call('GET', '/status');
  if (path === 'no-trade') {
    await h.call('POST', `/trading/sessions/${day}/check-in`, { at: new Date(nowMs).toISOString() });
  }
  const res = await h.call('POST', `/trading/sessions/${day}/${path}`, body);
  nowMs = saved;
  return res;
}

const trade = (over: Record<string, unknown> = {}) => ({
  id: uuid(), entryAt: '2026-11-25T12:30:00.000Z', plannedDollarSlCents: 1800, exitType: 'stop', ...over,
});

beforeAll(async () => {
  resetDatabase();
  db = connect();
});
afterAll(async () => { await db?.destroy(); });

describe('GET /discipline/dashboard', () => {
  it('matches its contract on a brand-new account', async () => {
    const h = await hunter();
    const d = await h.dash();
    expect(d.rank.rank).toBe('E');
    expect(d.sessionStreak).toBe(0);
    expect(d.adherence.allTime).toBeNull();     // no verified session yet: no average
    expect(d.violationsByRule).toEqual([]);
    expect(d.disciplineVsOutcome).toBeNull();   // no P&L logged
  });

  it('reports the risk panel from PRD 5.2', async () => {
    const h = await hunter();
    const d = await h.dash();
    expect(d.risk.approvedDollarSlCents).toBe(2000);
    expect(d.risk.maxDailyLossCents).toBeNull();
    expect(d.risk.overruns).toBe(0);
    expect(d.risk.riskReviewOutstanding).toBe(false);
  });

  it('shows a three-week calendar with the weekend marked', async () => {
    const h = await hunter();
    const d = await h.dash();
    expect(d.calendar).toHaveLength(21);
    const sat = d.calendar.find((c) => c.day === '2026-11-28')!;
    expect(sat.cell).toBe('weekend');
    expect(d.calendar.some((c) => c.cell === 'future')).toBe(true);
  });
});

describe('5.5 — adherence averages verified sessions', () => {
  it('a clean week is 100%', async () => {
    const h = await hunter();
    for (const day of ['2026-11-23', '2026-11-24', '2026-11-25']) {
      await reportOn(h, day, { trades: [trade()], answers: allYes, journal: 'ok' });
    }
    const d = await h.dash();
    expect(d.adherence.allTime).toBe(100);
    expect(d.adherence.series).toHaveLength(3);
    expect(d.adherence.series.every((p) => p.outcome === 'clean')).toBe(true);
  });

  it('a broken rule lowers it, and the rule is named in the breakdown', async () => {
    const h = await hunter();
    await reportOn(h, '2026-11-23', { trades: [trade()], answers: allYes, journal: 'ok' });
    await reportOn(h, '2026-11-24', { trades: [trade()], answers: { ...allYes, R7: false }, journal: 'ok' });

    const d = await h.dash();
    expect(d.adherence.allTime).toBeLessThan(100);
    expect(d.violationsByRule.find((r) => r.id === 'R7')).toMatchObject({ count: 1, severity: 'minor' });
  });

  it('an Unverified session is excluded from adherence but counted and shown', async () => {
    const h = await hunter();
    await reportOn(h, '2026-11-23', { trades: [trade()], answers: allYes, journal: 'ok' });
    // 24 Nov is simply never reported.
    const saved = nowMs;
    nowMs = Date.parse('2026-11-24T12:30:00Z');
    await h.call('GET', '/status');
    nowMs = saved;

    const d = await h.dash();
    expect(d.adherence.allTime).toBe(100);      // the clean day only
    expect(d.calendar.find((c) => c.day === '2026-11-24')!.cell).toBe('unverified');
    // Two: 24 Nov, and 30 Nov which prepare() opened as yesterday and which was never
    // reported either. Every opened trading day without a report counts, by design -
    // hiding them would flatter the picture.
    expect(d.unverifiedSessions).toBe(2);
  });

  it('today is shown but never counted in the average, because it is still in progress', async () => {
    const h = await hunter();
    await reportOn(h, '2026-11-23', { trades: [trade()], answers: allYes, journal: 'ok' });
    await h.call('POST', '/trading/sessions/2026-12-01/report', {
      trades: [trade()], answers: { ...allYes, R4: false }, journal: 'bad day',
    });
    const d = await h.dash();
    expect(d.adherence.allTime).toBe(100);
    expect(d.today!.outcome).toBe('violation');
    expect(d.today!.pending).toBe(true);
  });
});

describe('5.8 — the risk panel and the incident count', () => {
  it('records slippage without calling it a violation (D24)', async () => {
    const h = await hunter();
    await reportOn(h, '2026-11-25', {
      trades: [trade({ actualLossCents: 2100 })], answers: allYes, journal: 'slipped 3 dollars',
    });
    const d = await h.dash();
    expect(d.risk.slippageCents).toBe(300);
    expect(d.risk.slippageTrades).toBe(1);
    expect(d.violationsByRule).toEqual([]);
  });

  it('counts a widened stop as its own figure (R3b)', async () => {
    const h = await hunter();
    await reportOn(h, '2026-11-25', {
      trades: [trade()], answers: { ...allYes, R3b: false }, journal: 'moved my stop',
    });
    const d = await h.dash();
    expect(d.risk.stopsWidened).toBe(1);
    expect(d.violationsByRule.find((r) => r.id === 'R3b')!.severity).toBe('major');
  });

  it('counts off-schedule incidents separately from sessions', async () => {
    const h = await hunter();
    await h.call('POST', '/trading/incidents', {
      day: '2026-11-28', occurredAt: '2026-11-28T06:10:00.000Z', kind: 'off_schedule',
      trades: [{ id: uuid(), entryAt: '2026-11-28T06:10:00.000Z', plannedDollarSlCents: 2000, exitType: 'stop' }],
      answers: {}, note: 'Weekend trade out of boredom.',
    });
    const d = await h.dash();
    expect(d.offScheduleIncidents).toBe(1);
    expect(d.calendar.find((c) => c.day === '2026-11-28')!.cell).toBe('weekend_incident');
    // It is not a session, so adherence is untouched.
    expect(d.adherence.allTime).toBeNull();
  });

  it('days since the last revenge trade counts from the day it happened', async () => {
    const h = await hunter();
    await reportOn(h, '2026-11-24', {
      trades: [trade()], answers: { ...allYes, R5: false }, journal: 'revenge',
    });
    const d = await h.dash();
    expect(d.daysWithoutRevenge).toBe(7);   // 24 Nov to 1 Dec
  });
});

describe('P&L is displayed and nothing else (PRD 1)', () => {
  it('the panel appears only once P&L is logged', async () => {
    const h = await hunter();
    await reportOn(h, '2026-11-23', { trades: [trade()], answers: allYes, journal: 'no pnl' });
    expect((await h.dash()).disciplineVsOutcome).toBeNull();

    await reportOn(h, '2026-11-24', {
      trades: [trade({ actualLossCents: 1800, pnlCents: -1800 })], answers: allYes, journal: 'logged pnl',
    });
    expect((await h.dash()).disciplineVsOutcome).not.toBeNull();
  });

  it('a disciplined loss and an undisciplined win sit in the right cells', async () => {
    const h = await hunter();
    await reportOn(h, '2026-11-23', {
      trades: [trade({ actualLossCents: 1800, pnlCents: -1800 })], answers: allYes, journal: 'followed the plan',
    });
    await reportOn(h, '2026-11-24', {
      trades: [trade({ exitType: 'target', pnlCents: 5000 })], answers: { ...allYes, R4: false }, journal: 'chased it',
    });
    const d = (await h.dash()).disciplineVsOutcome!;
    expect(d.disciplinedLoss).toBe(1);
    expect(d.undisciplinedWin).toBe(1);
    expect(d.disciplinedWin).toBe(0);
  });

  it('a profitable violation does not improve adherence', async () => {
    const h = await hunter();
    await reportOn(h, '2026-11-24', {
      trades: [trade({ exitType: 'target', pnlCents: 9000 })], answers: { ...allYes, R4: false }, journal: 'x',
    });
    const d = await h.dash();
    expect(d.adherence.allTime).toBeLessThan(100);
    expect(d.violationsByRule.find((r) => r.id === 'R4')!.count).toBe(1);
  });
});
