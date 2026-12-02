// The Weekly Hunter Review (PRD 5.6, D25). Items 1–5 are the System's; 6–8 are the
// Hunter's. Editing it later never pays again.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { WeeklyReviewView } from '@slr/contracts';
import { createApp } from '../src/app';
import type { Db } from '../src/lib/db';
import { ALLOWED_EMAIL, JWT_SECRET, connect, resetDatabase, seedUser, tokenFor } from './db';

let db: Db;
// Sun 6 Dec 2026, 10:00 IST — the review day for the week of Mon 30 Nov.
let nowMs = Date.parse('2026-12-06T04:30:00Z');
const WEEK = '2026-11-30';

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
  const review = async (week: string = WEEK) =>
    WeeklyReviewView.parse(await (await call('GET', `/weekly-reviews/${week}`)).json());
  return { id, call, review };
}

const trade = (over: Record<string, unknown> = {}) => ({
  id: uuid(), entryAt: '2026-11-30T12:30:00.000Z', plannedDollarSlCents: 1800, exitType: 'stop', ...over,
});

/** Report on `day`, moving the clock there and back. */
async function reportOn(h: Awaited<ReturnType<typeof hunter>>, day: string, body: unknown) {
  const saved = nowMs;
  nowMs = Date.parse(`${day}T12:30:00Z`);
  await h.call('GET', '/status');
  const res = await h.call('POST', `/trading/sessions/${day}/report`, body);
  nowMs = saved;
  return res;
}

const WEEKDAYS = ['2026-11-30', '2026-12-01', '2026-12-02', '2026-12-03', '2026-12-04'];

beforeAll(async () => {
  resetDatabase();
  db = connect();
});
afterAll(async () => { await db?.destroy(); });

describe('5.6 — items 1 to 5 are filled by the System', () => {
  it('a clean week reports 5 of 5 and 100% adherence', async () => {
    const h = await hunter();
    for (const d of WEEKDAYS) await reportOn(h, d, { trades: [trade()], answers: allYes, journal: 'ok' });

    const r = await h.review();
    expect(r.weekStart).toBe(WEEK);
    expect(r.weekEnd).toBe('2026-12-06');
    expect(r.auto.sessionsEligible).toBe(5);
    expect(r.auto.sessionsVerified).toBe(5);
    expect(r.auto.followedEveryRule).toBe(5);
    expect(r.auto.revengeTrades).toBe(0);
    expect(r.auto.adherencePercent).toBe(100);
  });

  it('counts a revenge trade and a session that did not follow every rule', async () => {
    const h = await hunter();
    await reportOn(h, '2026-11-30', { trades: [trade()], answers: allYes, journal: 'ok' });
    await reportOn(h, '2026-12-01', { trades: [trade()], answers: { ...allYes, R5: false }, journal: 'revenge' });

    const r = await h.review();
    expect(r.auto.revengeTrades).toBe(1);
    expect(r.auto.followedEveryRule).toBe(1);
    expect(r.auto.adherencePercent).toBeLessThan(100);
  });

  it('item 4 includes an off-schedule incident in that Mon–Sun week', async () => {
    const h = await hunter();
    await h.call('POST', '/trading/incidents', {
      day: '2026-12-05', occurredAt: '2026-12-05T06:10:00.000Z', kind: 'off_schedule',
      trades: [{ id: uuid(), entryAt: '2026-12-05T06:10:00.000Z', plannedDollarSlCents: 2000, exitType: 'stop' }],
      answers: {}, note: 'Saturday trade.',
    });
    const r = await h.review();
    expect(r.auto.outsideWindowOrSchedule).toBe(1);
  });

  it('item 5 records Dollar SL compliance and slippage without calling either a violation', async () => {
    const h = await hunter();
    await reportOn(h, '2026-11-30', {
      trades: [trade({ actualLossCents: 2100 })], answers: allYes, journal: 'slipped',
    });
    const r = await h.review();
    expect(r.auto.risk.tradesWithinDollarSl).toBe(1);
    expect(r.auto.risk.tradesTotal).toBe(1);
    expect(r.auto.risk.slippageCents).toBe(300);
    expect(r.auto.risk.stopsWidened).toBe(0);
    expect(r.auto.risk.dailyLossVsLimit).toBeNull();   // no limit set
  });

  it('an Unverified session is excluded from adherence but counted as eligible', async () => {
    const h = await hunter();
    await reportOn(h, '2026-11-30', { trades: [trade()], answers: allYes, journal: 'ok' });
    const saved = nowMs;
    nowMs = Date.parse('2026-12-01T12:30:00Z');
    await h.call('GET', '/status');     // opens the day, never reports it
    nowMs = saved;

    const r = await h.review();
    expect(r.auto.sessionsEligible).toBeGreaterThanOrEqual(2);
    expect(r.auto.sessionsVerified).toBe(1);
    expect(r.auto.adherencePercent).toBe(100);
  });

  it('states the tier values from PRD 3.2', async () => {
    const h = await hunter();
    const r = await h.review();
    expect(r.xp).toEqual({ min: 15, std: 35, bonus: 45 });
    expect(r.axp).toEqual({ min: 10, std: 20, bonus: 25 });
  });
});

describe('5.6 — pattern detection is evidence-gated', () => {
  it('finds nothing in a first, clean week', async () => {
    const h = await hunter();
    for (const d of WEEKDAYS) await reportOn(h, d, { trades: [trade()], answers: allYes, journal: 'ok' });
    const r = await h.review();
    expect(r.patterns.filter((p) => p.kind === 'day_of_week_cluster')).toEqual([]);
    expect(r.patterns.filter((p) => p.kind === 'recurring_mistake')).toEqual([]);
  });

  it('names the most-broken rule once there is something to name', async () => {
    const h = await hunter();
    for (const d of WEEKDAYS.slice(0, 3)) {
      await reportOn(h, d, { trades: [trade()], answers: { ...allYes, R7: false }, journal: 'fear exit' });
    }
    const r = await h.review();
    const p = r.patterns.find((x) => x.kind === 'most_broken_rule');
    expect(p!.title).toBe('Most-broken rule: R7');
  });
});

describe('5.6 — items 6 to 8 are the Hunter’s', () => {
  it('submits, and the review comes back with what was written', async () => {
    const h = await hunter();
    for (const d of WEEKDAYS) await reportOn(h, d, { trades: [trade()], answers: allYes, journal: 'ok' });

    const res = await h.call('POST', `/weekly-reviews/${WEEK}/submit`, {
      acknowledged: true,
      mistakeTags: ['early_entry'],
      learnings: 'Entries after a full 15m close held better.',
      focus: 'Wait for the 15m candle close before entering at a zone.',
    });
    expect(res.status).toBe(200);
    const r = WeeklyReviewView.parse(await res.json());
    expect(r.submitted!.focus).toBe('Wait for the 15m candle close before entering at a zone.');
    expect(r.submittedAt).not.toBeNull();
  });

  it('refuses a submission that has not acknowledged the summary', async () => {
    const h = await hunter();
    const res = await h.call('POST', `/weekly-reviews/${WEEK}/submit`, { acknowledged: false, mistakeTags: [] });
    expect(res.status).toBe(422);
    expect((await res.json()).detail).toContain('acknowledge');
  });

  it('editing it later never moves the submission time, so it cannot pay twice', async () => {
    const h = await hunter();
    await h.call('POST', `/weekly-reviews/${WEEK}/submit`, {
      acknowledged: true, mistakeTags: [], focus: 'First focus.',
    });
    const first = (await h.review()).submittedAt;

    nowMs += 3600_000;
    await h.call('POST', `/weekly-reviews/${WEEK}/submit`, {
      acknowledged: true, mistakeTags: ['fomo'], focus: 'Edited focus.',
    });
    const after = await h.review();
    expect(after.submittedAt).toBe(first);
    expect(after.submitted!.focus).toBe('Edited focus.');
  });

  it("last week's focus is shown so it can be graded", async () => {
    const h = await hunter();
    await h.call('POST', '/weekly-reviews/2026-11-23/submit', {
      acknowledged: true, mistakeTags: [], focus: "Don't enter in the first 15 minutes.",
    });
    const r = await h.review();
    expect(r.lastFocus!.text).toBe("Don't enter in the first 15 minutes.");
    expect(r.lastFocus!.grade).toBeNull();
  });

  it('a week key that is not a Monday is normalised to its Monday', async () => {
    const h = await hunter();
    const r = await h.review('2026-12-03');   // a Thursday
    expect(r.weekStart).toBe(WEEK);
  });

  it("'latest' resolves to the week the review is for", async () => {
    const h = await hunter();
    const r = await h.review('latest');
    // Sunday 6 Dec reviews the week that started Monday 30 Nov.
    expect(r.weekStart).toBe(WEEK);
  });
});
