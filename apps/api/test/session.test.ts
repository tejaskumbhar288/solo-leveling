// Trading sessions through the API: PRD 5.1–5.4, D24, D32, D33, AC-30.
// P&L is logged but must never change a status, a tier or an eligibility.
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { SessionView } from '@slr/contracts';
import { createApp } from '../src/app';
import type { Db } from '../src/lib/db';
import { ALLOWED_EMAIL, JWT_SECRET, connect, resetDatabase, seedUser, tokenFor } from './db';

let db: Db;
let nowMs = Date.parse('2026-12-01T12:30:00Z');   // Tue 1 Dec, 18:00 IST — inside the window
const DAY = '2026-12-01';

const app = () => createApp({
  db, jwtSecret: JWT_SECRET, allowedEmail: ALLOWED_EMAIL, audience: 'authenticated',
  tickSecret: 'tick-secret', now: () => nowMs,
});

let seq = 0;
const uuid = () => `00000000-0000-4000-8000-${String(++seq).padStart(12, '0')}`;

/** Each test gets its own account, so one test's session never decides another's. */
async function freshHunter() {
  const id = uuid();
  await seedUser(db, ALLOWED_EMAIL, id);
  const token = await tokenFor(ALLOWED_EMAIL, id);
  const call = (method: string, path: string, body?: unknown, key = uuid()) =>
    app().request(`/api/v1${path}`, {
      method,
      headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json', 'idempotency-key': key },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
  await call('GET', '/status');
  const session = async (day = DAY) => SessionView.parse(await (await call('GET', `/trading/sessions/${day}`)).json());
  return { id, call, session };
}

const trade = (over: Partial<{ plannedDollarSlCents: number; actualLossCents: number | null; exitType: string; pnlCents: number | null }> = {}) => ({
  id: uuid(),
  entryAt: new Date(nowMs).toISOString(),
  plannedDollarSlCents: 1800,
  exitType: 'stop',
  ...over,
});

const allYes = {
  R1: true, R2: true, R3b: true, R4: true, R5: true, R6: true, R7: true, R8: true,
};

beforeAll(async () => {
  resetDatabase();
  db = connect();
});
afterAll(async () => { await db?.destroy(); });
beforeEach(() => { nowMs = Date.parse('2026-12-01T12:30:00Z'); });

describe('GET /trading/sessions/:date', () => {
  it('matches its contract and reports the window and the approved Dollar SL', async () => {
    const h = await freshHunter();
    const s = await h.session();
    expect(s.window).toMatchObject({ start: '17:00', end: '20:00', open: true });
    expect(s.approvedDollarSlCents).toBe(2000);
    expect(s.maxDailyLossCents).toBeNull();
    expect(s.pending).toBe(true);
    expect(s.status).toBeNull();
  });

  it('lists the 11 rules of PRD 5.3, with R3a auto-checked and R3c inactive', async () => {
    const h = await freshHunter();
    const s = await h.session();
    expect(s.rules.map((r) => r.id)).toEqual(['R1', 'R2', 'R3a', 'R3b', 'R3c', 'R4', 'R5', 'R6', 'R7', 'R8', 'J']);
    expect(s.rules.find((r) => r.id === 'R3a')!.autoChecked).toBe(true);
    // R3c stays inactive until a max daily loss is set (PRD 5.2).
    expect(s.rules.find((r) => r.id === 'R3c')!.inactive).toBe(true);
    expect(s.rules.filter((r) => r.severity === 'minor').map((r) => r.id)).toEqual(['R7', 'R8', 'J']);
  });
});

describe('the plan (PRD 5.1, AC-30)', () => {
  it('saves and is marked as before the window when it is', async () => {
    const h = await freshHunter();
    nowMs = Date.parse('2026-12-01T11:10:00Z');   // 16:40 IST, before 17:00
    const res = await h.call('POST', `/trading/sessions/${DAY}/plan`, {
      bias: 'long', levels: ['2648'], setups: ['15m close at demand'],
      maxTrades: 2, plannedDollarSlCents: 1800,
    });
    expect(res.status).toBe(200);
    const s = SessionView.parse(await res.json());
    expect(s.planSavedAt).not.toBeNull();
    expect(s.planBeforeWindow).toBe(true);
  });

  it('a plan saved INSIDE the window does not earn the Bonus condition', async () => {
    const h = await freshHunter();
    const s = SessionView.parse(await (await h.call('POST', `/trading/sessions/${DAY}/plan`, {
      bias: 'neutral', levels: [], setups: [], maxTrades: 2, plannedDollarSlCents: 1500,
    })).json());
    expect(s.planBeforeWindow).toBe(false);
  });

  it('refuses a plan that would raise the approved Dollar SL (AC-30)', async () => {
    const h = await freshHunter();
    const res = await h.call('POST', `/trading/sessions/${DAY}/plan`, {
      bias: 'long', levels: [], setups: [], maxTrades: 2, plannedDollarSlCents: 5000,
    });
    expect(res.status).toBe(409);
    const p = await res.json();
    expect(p.code).toBe('SCALING_REQUIRED');
    expect(p.detail).toContain('scaling flow');
  });
});

describe('the check-in (A9)', () => {
  it('is recorded when it is inside the window', async () => {
    const h = await freshHunter();
    const s = SessionView.parse(await (await h.call('POST', `/trading/sessions/${DAY}/check-in`, {
      at: new Date(nowMs).toISOString(),
    })).json());
    expect(s.checkInInWindow).toBe(true);
  });

  it('is refused outside the window, rather than recorded misleadingly', async () => {
    const h = await freshHunter();
    const res = await h.call('POST', `/trading/sessions/${DAY}/check-in`, {
      at: '2026-12-01T09:00:00.000Z',   // 14:30 IST
    });
    expect(res.status).toBe(409);
    expect((await res.json()).code).toBe('OUTSIDE_WINDOW');
  });
});

describe('the session report (PRD 5.4)', () => {
  it('all rules followed is a Clean, Disciplined session', async () => {
    const h = await freshHunter();
    const s = SessionView.parse(await (await h.call('POST', `/trading/sessions/${DAY}/report`, {
      trades: [trade()], answers: allYes, journal: 'Waited for the 15m close.',
    })).json());
    expect(s.status).toBe('disciplined');
    expect(s.outcome).toBe('clean');
    expect(s.pending).toBe(true);     // nothing is credited until the day finalizes
  });

  it('a major rule broken is a Violation', async () => {
    const h = await freshHunter();
    const s = SessionView.parse(await (await h.call('POST', `/trading/sessions/${DAY}/report`, {
      trades: [trade()], answers: { ...allYes, R5: false }, journal: 'Revenge trade after the first stop.',
    })).json());
    expect(s.status).toBe('violation');
    expect(s.outcome).toBe('violation');
  });

  it('only a minor rule broken is a Minor slip, still Disciplined', async () => {
    const h = await freshHunter();
    const s = SessionView.parse(await (await h.call('POST', `/trading/sessions/${DAY}/report`, {
      trades: [trade()], answers: { ...allYes, R7: false }, journal: 'Exited early out of fear.',
    })).json());
    expect(s.status).toBe('disciplined');
    expect(s.outcome).toBe('minor');
  });

  it('a missing journal is a Minor slip, not a violation', async () => {
    const h = await freshHunter();
    const s = SessionView.parse(await (await h.call('POST', `/trading/sessions/${DAY}/report`, {
      trades: [trade()], answers: allYes,
    })).json());
    expect(s.outcome).toBe('minor');
  });

  it('R3a is auto-checked: a planned Dollar SL over the approved maximum is a violation', async () => {
    const h = await freshHunter();
    const s = SessionView.parse(await (await h.call('POST', `/trading/sessions/${DAY}/report`, {
      // Every answer says Yes, but the trade itself exceeds $20.
      trades: [trade({ plannedDollarSlCents: 2500 })], answers: allYes, journal: 'x',
    })).json());
    expect(s.status).toBe('violation');
  });

  it('D24: slippage on a stop placed at entry is recorded and is NOT a violation', async () => {
    const h = await freshHunter();
    const s = SessionView.parse(await (await h.call('POST', `/trading/sessions/${DAY}/report`, {
      trades: [trade({ plannedDollarSlCents: 1800, actualLossCents: 2100 })],
      answers: allYes, journal: 'Stop filled 3 dollars worse on the news spike.',
    })).json());
    expect(s.status).toBe('disciplined');
    expect(s.outcome).toBe('clean');
    expect(s.trades[0]!.actualLossCents).toBe(2100);
  });

  it('a profitable session with a major violation is still a Violation (PRD 1)', async () => {
    const h = await freshHunter();
    const s = SessionView.parse(await (await h.call('POST', `/trading/sessions/${DAY}/report`, {
      trades: [trade({ exitType: 'target', pnlCents: 9000 })],
      answers: { ...allYes, R4: false }, journal: 'Chased it and got lucky.',
      pnlCents: 9000,
    })).json());
    expect(s.status).toBe('violation');
  });

  it('a losing session with every rule followed is Clean (PRD 1)', async () => {
    const h = await freshHunter();
    const s = SessionView.parse(await (await h.call('POST', `/trading/sessions/${DAY}/report`, {
      trades: [trade({ actualLossCents: 1800, pnlCents: -1800 })],
      answers: allYes, journal: 'Followed the plan; it did not work.',
    })).json());
    expect(s.outcome).toBe('clean');
  });

  it('resubmitting replaces the trades rather than adding to them', async () => {
    const h = await freshHunter();
    await h.call('POST', `/trading/sessions/${DAY}/report`, { trades: [trade(), trade()], answers: allYes, journal: 'x' });
    const s = SessionView.parse(await (await h.call('POST', `/trading/sessions/${DAY}/report`, {
      trades: [trade()], answers: allYes, journal: 'Corrected: only one trade.',
    })).json());
    expect(s.trades).toHaveLength(1);
  });
});

describe('the no-trade report (PRD 5.4)', () => {
  it('a justified abstention with a check-in is Disciplined and earns Patient Hunter credit', async () => {
    const h = await freshHunter();
    await h.call('POST', `/trading/sessions/${DAY}/check-in`, { at: new Date(nowMs).toISOString() });
    const s = SessionView.parse(await (await h.call('POST', `/trading/sessions/${DAY}/no-trade`, {
      reason: 'no_valid_setup', hesitation: false, observations: 'Chopped mid-range all session.',
    })).json());
    expect(s.status).toBe('disciplined');
    expect(s.outcome).toBe('abstention');
    expect(s.checkInInWindow).toBe(true);
  });

  it('hesitation makes it a Minor slip, never a major violation', async () => {
    const h = await freshHunter();
    await h.call('POST', `/trading/sessions/${DAY}/check-in`, { at: new Date(nowMs).toISOString() });
    const s = SessionView.parse(await (await h.call('POST', `/trading/sessions/${DAY}/no-trade`, {
      reason: 'no_valid_setup', hesitation: true, observations: 'The setup was there; I froze.',
    })).json());
    expect(s.status).toBe('disciplined');
    expect(s.outcome).toBe('minor');
  });

  it("'other' needs the reason in one line", async () => {
    const h = await freshHunter();
    const res = await h.call('POST', `/trading/sessions/${DAY}/no-trade`, { reason: 'other', hesitation: false });
    expect(res.status).toBe(422);
    expect(JSON.stringify((await res.json()).errors)).toContain('note');
  });

  it('A10: the no-trade note counts as the journal, so there is no missing-journal slip', async () => {
    const h = await freshHunter();
    await h.call('POST', `/trading/sessions/${DAY}/check-in`, { at: new Date(nowMs).toISOString() });
    const s = SessionView.parse(await (await h.call('POST', `/trading/sessions/${DAY}/no-trade`, {
      reason: 'conditions_unclear', hesitation: false, note: 'News day; stayed out.',
    })).json());
    expect(s.outcome).toBe('abstention');
  });

  it('switching from a traded report to a no-trade clears the trades', async () => {
    const h = await freshHunter();
    await h.call('POST', `/trading/sessions/${DAY}/report`, { trades: [trade()], answers: allYes, journal: 'x' });
    const s = SessionView.parse(await (await h.call('POST', `/trading/sessions/${DAY}/no-trade`, {
      reason: 'no_valid_setup', hesitation: false, observations: 'Logged by mistake; I did not trade.',
    })).json());
    expect(s.trades).toEqual([]);
    expect(s.outcome).toBe('abstention');
  });
});

describe('a non-trading day has no session (PRD 5.1)', () => {
  it('refuses a report on a Saturday and points at the incident flow', async () => {
    const h = await freshHunter();
    nowMs = Date.parse('2026-12-05T12:30:00Z');   // Sat 5 Dec
    await h.call('GET', '/status');
    const res = await h.call('POST', '/trading/sessions/2026-12-05/report', {
      trades: [trade()], answers: allYes, journal: 'x',
    });
    expect(res.status).toBe(409);
    const p = await res.json();
    expect(p.code).toBe('OUTSIDE_WINDOW');
    expect(p.detail).toContain('off-schedule incident');
  });

  it('an off-schedule trade is reported as an incident, with no deadline (D31)', async () => {
    const h = await freshHunter();
    nowMs = Date.parse('2026-12-14T06:00:00Z');   // two weekends later
    await h.call('GET', '/status');
    const res = await h.call('POST', '/trading/incidents', {
      day: '2026-12-05', occurredAt: '2026-12-05T06:10:00.000Z', kind: 'off_schedule',
      trades: [{ id: uuid(), entryAt: '2026-12-05T06:10:00.000Z', plannedDollarSlCents: 2000, exitType: 'stop' }],
      answers: { R4: false },
      note: 'Opened charts out of boredom. Next time: no trading apps at the weekend.',
    });
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.incidentId).toBeTruthy();

    const row = await db.selectFrom('trading_incidents').selectAll()
      .where('id', '=', body.incidentId).executeTakeFirstOrThrow();
    // R1 is always broken by an off-schedule trade; R4 came from the answers.
    expect([...row.rules_broken].sort()).toEqual(['R1', 'R4']);
  });
});

describe('D32 / D33 — the risk overrun process', () => {
  /** A Hunter with a max daily loss of $40 set. */
  async function withLimit() {
    const h = await freshHunter();
    await db.insertInto('risk_profile_versions').values({
      user_id: h.id, approved_dollar_sl_cents: '2000', max_daily_loss_cents: '4000',
      tier_no: 1, effective_at: new Date(Date.parse('2026-11-01T00:00:00Z')), source: 'limit_first_set',
    }).execute();
    return h;
  }

  it('an actual loss past the limit records an overrun, which is NOT a violation', async () => {
    const h = await withLimit();
    const s = SessionView.parse(await (await h.call('POST', `/trading/sessions/${DAY}/report`, {
      trades: [
        trade({ plannedDollarSlCents: 1800, actualLossCents: 2500 }),
        trade({ plannedDollarSlCents: 1800, actualLossCents: 2000 }),
      ],
      answers: { ...allYes, R3c: true }, journal: 'Two stops, slippage on the first.',
    })).json());
    // Every rule was followed, so the session itself is still Disciplined.
    expect(s.status).toBe('disciplined');

    const overruns = await db.selectFrom('risk_overruns').selectAll().where('user_id', '=', h.id).execute();
    expect(overruns).toHaveLength(1);
    expect(Number(overruns[0]!.amount_over_cents)).toBe(500);
    expect(overruns[0]!.slippage_contributed).toBe(true);

    const note = await db.selectFrom('notifications').selectAll()
      .where('user_id', '=', h.id).where('kind', '=', 'risk_overrun').executeTakeFirst();
    expect(note!.requires_ack).toBe(true);
    expect(JSON.stringify(note!.payload)).toContain('not a violation');
  });

  it('the overrun is recorded once, however many times the report is resubmitted', async () => {
    const h = await withLimit();
    const body = {
      trades: [trade({ plannedDollarSlCents: 1800, actualLossCents: 2500 }), trade({ plannedDollarSlCents: 1800, actualLossCents: 2000 })],
      answers: { ...allYes, R3c: true }, journal: 'x',
    };
    await h.call('POST', `/trading/sessions/${DAY}/report`, body);
    await h.call('POST', `/trading/sessions/${DAY}/report`, body);
    const overruns = await db.selectFrom('risk_overruns').select('id').where('user_id', '=', h.id).execute();
    expect(overruns).toHaveLength(1);
  });

  it('D33: the next session is blocked until the risk review is done', async () => {
    const h = await withLimit();
    await h.call('POST', `/trading/sessions/${DAY}/report`, {
      trades: [trade({ plannedDollarSlCents: 1800, actualLossCents: 2500 }), trade({ plannedDollarSlCents: 1800, actualLossCents: 2000 })],
      answers: { ...allYes, R3c: true }, journal: 'x',
    });

    nowMs = Date.parse('2026-12-02T12:30:00Z');   // the next trading day
    await h.call('GET', '/status');
    const next = await h.session('2026-12-02');
    expect(next.blocks.map((b) => b.code)).toContain('RISK_REVIEW_OUTSTANDING');

    const planned = await h.call('POST', '/trading/sessions/2026-12-02/plan', {
      bias: 'long', levels: [], setups: [], maxTrades: 1, plannedDollarSlCents: 1500,
    });
    expect(planned.status).toBe(409);
    expect((await planned.json()).code).toBe('RISK_REVIEW_OUTSTANDING');
  });

  it('D33: trading anyway is ACCEPTED and recorded as a risk-control bypass', async () => {
    const h = await withLimit();
    await h.call('POST', `/trading/sessions/${DAY}/report`, {
      trades: [trade({ plannedDollarSlCents: 1800, actualLossCents: 2500 }), trade({ plannedDollarSlCents: 1800, actualLossCents: 2000 })],
      answers: { ...allYes, R3c: true }, journal: 'x',
    });

    nowMs = Date.parse('2026-12-02T12:30:00Z');
    await h.call('GET', '/status');
    // Refusing the report would punish honesty, so it is taken and marked.
    const res = await h.call('POST', '/trading/sessions/2026-12-02/report', {
      trades: [trade()], answers: allYes, journal: 'Traded before doing the review.',
    });
    expect(res.status).toBe(200);
    const s = SessionView.parse(await res.json());
    expect(s.status).toBe('violation');

    const row = await db.selectFrom('trading_sessions').select('risk_control_bypass')
      .where('user_id', '=', h.id).where('day', '=', '2026-12-02').executeTakeFirstOrThrow();
    expect(row.risk_control_bypass).toBe(true);
  });

  it('completing the review clears the block', async () => {
    const h = await withLimit();
    await h.call('POST', `/trading/sessions/${DAY}/report`, {
      trades: [trade({ plannedDollarSlCents: 1800, actualLossCents: 2500 }), trade({ plannedDollarSlCents: 1800, actualLossCents: 2000 })],
      answers: { ...allYes, R3c: true }, journal: 'x',
    });
    const overrun = await db.selectFrom('risk_overruns').select('id').where('user_id', '=', h.id).executeTakeFirstOrThrow();

    await h.call('POST', `/trading/risk-overruns/${overrun.id}/acknowledge`, {
      reason: 'Slippage on a news spike.', slippageContributed: true,
    });
    await h.call('POST', '/trading/risk-reviews', {
      overrunId: overrun.id,
      whatHappened: 'Two stops, the first slipped 7 dollars.',
      whatChanges: 'No trading in the first 10 minutes after a red-folder release.',
      limitStillRight: true,
    });

    nowMs = Date.parse('2026-12-02T12:30:00Z');
    await h.call('GET', '/status');
    const next = await h.session('2026-12-02');
    expect(next.blocks.map((b) => b.code)).not.toContain('RISK_REVIEW_OUTSTANDING');

    const planned = await h.call('POST', '/trading/sessions/2026-12-02/plan', {
      bias: 'long', levels: [], setups: [], maxTrades: 1, plannedDollarSlCents: 1500,
    });
    expect(planned.status).toBe(200);
  });

  it('R6: a trade entered after the overrun is marked, so continuing to trade is caught', async () => {
    const h = await withLimit();
    await h.call('POST', `/trading/sessions/${DAY}/report`, {
      trades: [
        trade({ plannedDollarSlCents: 1800, actualLossCents: 2500 }),
        trade({ plannedDollarSlCents: 1800, actualLossCents: 2000 }),
        trade({ plannedDollarSlCents: 1800, actualLossCents: 1800 }),
      ],
      answers: { ...allYes, R3c: true }, journal: 'Kept going after the limit.',
    });
    const rows = await db.selectFrom('trade_entries')
      .innerJoin('trading_sessions', 'trading_sessions.id', 'trade_entries.session_id')
      .select(['trade_entries.entered_after_overrun'])
      .where('trading_sessions.user_id', '=', h.id)
      .orderBy('trade_entries.entry_at')
      .execute();
    expect(rows.map((r) => r.entered_after_overrun)).toEqual([false, false, true]);
  });

  it('with no max daily loss set, no overrun can occur (PRD 5.2)', async () => {
    const h = await freshHunter();
    await h.call('POST', `/trading/sessions/${DAY}/report`, {
      trades: [trade({ actualLossCents: 9000 })], answers: allYes, journal: 'x',
    });
    const overruns = await db.selectFrom('risk_overruns').select('id').where('user_id', '=', h.id).execute();
    expect(overruns).toHaveLength(0);
  });
});

describe('a finalized day is read-only', () => {
  it('refuses a report and says an incident can still be reported', async () => {
    const h = await freshHunter();
    nowMs = Date.parse('2026-12-03T21:30:00Z');   // past 03:00 on D+2 for 1 Dec
    await h.call('GET', '/status');
    const res = await h.call('POST', `/trading/sessions/${DAY}/report`, {
      trades: [trade()], answers: allYes, journal: 'x',
    });
    expect(res.status).toBe(409);
    const p = await res.json();
    expect(p.code).toBe('DAY_FINALIZED');
    expect(p.detail).toContain('incident');
  });
});
