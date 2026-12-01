// The API against a real Postgres with the real migrations: auth, the allowlist, lazy
// finalization and the Status read model.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { StatusView } from '@slr/contracts';
import { createApp } from '../src/app';
import type { Db } from '../src/lib/db';
import { ALLOWED_EMAIL, JWT_SECRET, USER_ID, connect, resetDatabase, seedUser, tokenFor } from './db';

let db: Db;
let token: string;
/** Tue 1 Dec 2026, 15:45 IST — the moment the Stage 4 Status board shows. */
let nowMs = Date.parse('2026-12-01T10:15:00Z');

const app = () => createApp({
  db, jwtSecret: JWT_SECRET, allowedEmail: ALLOWED_EMAIL, audience: 'authenticated',
  tickSecret: 'tick-secret', now: () => nowMs,
});

const get = (path: string, headers: Record<string, string> = {}) =>
  app().request(`/api/v1${path}`, { headers: { authorization: `Bearer ${token}`, ...headers } });

beforeAll(async () => {
  resetDatabase();
  db = connect();
  await seedUser(db);
  token = await tokenFor();
});
afterAll(async () => { await db?.destroy(); });

describe('authentication (Stage 5 section 11)', () => {
  it('refuses a request with no token', async () => {
    const res = await app().request('/api/v1/status');
    expect(res.status).toBe(401);
    expect(res.headers.get('content-type')).toContain('application/problem+json');
    expect((await res.json()).code).toBe('UNAUTHORIZED');
  });

  it('refuses a token signed with the wrong secret', async () => {
    const forged = await tokenFor();
    const other = createApp({
      db, jwtSecret: 'a-completely-different-secret-value-x', allowedEmail: ALLOWED_EMAIL,
      audience: 'authenticated', tickSecret: 'tick-secret', now: () => nowMs,
    });
    const res = await other.request('/api/v1/status', { headers: { authorization: `Bearer ${forged}` } });
    expect(res.status).toBe(401);
  });

  it('refuses an expired token', async () => {
    const res = await get('/status');
    expect(res.status).toBe(200);
    const later = createApp({
      db, jwtSecret: JWT_SECRET, allowedEmail: ALLOWED_EMAIL, audience: 'authenticated',
      tickSecret: 'tick-secret', now: () => nowMs,
    });
    const expired = await tokenFor(ALLOWED_EMAIL, USER_ID, { expiresAt: Math.floor(Date.now() / 1000) - 10 });
    const res2 = await later.request('/api/v1/status', { headers: { authorization: `Bearer ${expired}` } });
    expect(res2.status).toBe(401);
  });

  it('refuses a VALID token for an address that is not the allowed one (NFR-09)', async () => {
    const intruder = await tokenFor('someone-else@example.com', '00000000-0000-4000-8000-000000000009');
    const res = await app().request('/api/v1/status', { headers: { authorization: `Bearer ${intruder}` } });
    expect(res.status).toBe(403);
    expect((await res.json()).code).toBe('EMAIL_NOT_ALLOWED');
  });

  it('takes the user id from the token, never from the request', async () => {
    const res = await get('/status', { 'x-user-id': '00000000-0000-4000-8000-000000000009' });
    expect(res.status).toBe(200);
    // The seeded display name proves it answered for the token's user.
    expect((await res.json()).displayName).toBe('Tejas');
  });
});

describe('the internal tick is not reachable with a user token', () => {
  it('needs its own secret', async () => {
    const res = await app().request('/api/v1/internal/tick', { method: 'POST' });
    expect(res.status).toBe(401);
  });

  it('rejects a user bearer token on that route', async () => {
    const res = await app().request('/api/v1/internal/tick', {
      method: 'POST', headers: { authorization: `Bearer ${token}` },
    });
    expect(res.status).toBe(401);
  });

  it('accepts the shared secret and reports what it finalized', async () => {
    const res = await app().request('/api/v1/internal/tick', {
      method: 'POST', headers: { 'x-tick-secret': 'tick-secret' },
    });
    expect(res.status).toBe(200);
    expect((await res.json()).ok).toBe(true);
  });

  it('refuses a secret of the right length but the wrong value', async () => {
    const res = await app().request('/api/v1/internal/tick', {
      method: 'POST', headers: { 'x-tick-secret': 'TICK-SECRET' },   // same length, different value
    });
    expect(res.status).toBe(401);
  });
});

describe('GET /status', () => {
  it('matches its contract exactly', async () => {
    const res = await get('/status');
    expect(res.status).toBe(200);
    const parsed = StatusView.safeParse(await res.json());
    expect(parsed.success, JSON.stringify(parsed.error)).toBe(true);
  });

  it('a brand-new Hunter is Level 1, E-Rank, with nothing credited', async () => {
    const s = StatusView.parse(await (await get('/status')).json());
    expect(s.level).toBe(1);
    expect(s.totalHunterXp).toBe(0);
    expect(s.hunterRank).toBe('E');
    expect(s.streaks.hunter).toBe(0);
    expect(s.streaks.hunterMultiplierBp).toBe(100);
    for (const a of s.attributes) {
      expect(a.axp).toBe(0);
      expect(a.rank).toBe('E');
      expect(a.stat).toBe(10);
    }
  });

  it('lists Discipline first, as the primary attribute', async () => {
    const s = StatusView.parse(await (await get('/status')).json());
    expect(s.attributes[0]!.attribute).toBe('DIS');
    expect(s.attributes.map((a) => a.attribute)).toEqual(['DIS', 'STR', 'COM', 'INT', 'ANA']);
  });

  it('names the binding cap, so the Status board can say what is holding the rank', async () => {
    const s = StatusView.parse(await (await get('/status')).json());
    expect(['LEVEL', 'MEDIAN', 'WEAKEST', 'DIS']).toContain(s.cappedBy);
    expect(s.nextHunterRank!.rank).toBe('D');
    expect(s.nextHunterRank!.needs.map((n) => n.label)).toEqual([
      'Level 10', 'median attribute D', 'weakest attribute E', 'Discipline D',
    ]);
  });

  it("reports today separately as in progress, never as credited (D23)", async () => {
    const s = StatusView.parse(await (await get('/status')).json());
    expect(s.today.day).toBe('2026-12-01');
    expect(s.today.dayType).toBe('trading');
    expect(s.today.inProgress).toBe(true);
    expect(s.today.questsAtMinOrBetter).toBe(0);
    expect(s.today.questCount).toBe(5);
  });

  it('reports the trading window and the approved Dollar SL from PRD 5.2', async () => {
    const s = StatusView.parse(await (await get('/status')).json());
    expect(s.trading.isTradingDay).toBe(true);
    expect(s.trading.windowStart).toBe('17:00');
    expect(s.trading.windowEnd).toBe('20:00');
    expect(s.trading.approvedDollarSlCents).toBe(2000);
    // 15:45 IST: the window opens in 1 h 15 m.
    expect(s.trading.opensInSeconds).toBe(75 * 60);
    expect(s.trading.closesInSeconds).toBeNull();
  });

  it('switches to closing once the window is open', async () => {
    const saved = nowMs;
    nowMs = Date.parse('2026-12-01T12:42:00Z');   // 18:12 IST
    const s = StatusView.parse(await (await get('/status')).json());
    expect(s.trading.opensInSeconds).toBeNull();
    expect(s.trading.closesInSeconds).toBe(108 * 60);
    nowMs = saved;
  });

  it('calls Saturday a non-trading day', async () => {
    const saved = nowMs;
    nowMs = Date.parse('2026-12-05T10:15:00Z');   // Sat 5 Dec
    const s = StatusView.parse(await (await get('/status')).json());
    expect(s.today.dayType).toBe('saturday');
    expect(s.trading.isTradingDay).toBe(false);
    expect(s.trading.opensInSeconds).toBeNull();
    nowMs = saved;
  });
});

describe('the 03:00 reset (AC-35)', () => {
  it('02:59 IST still belongs to the previous day', async () => {
    const saved = nowMs;
    nowMs = Date.parse('2026-12-02T21:29:00Z');   // 02:59 IST on 3 Dec
    const s = StatusView.parse(await (await get('/status')).json());
    expect(s.today.day).toBe('2026-12-02');
    nowMs = saved;
  });

  it('03:00 IST starts the new day', async () => {
    const saved = nowMs;
    nowMs = Date.parse('2026-12-02T21:30:00Z');   // 03:00 IST on 3 Dec
    const s = StatusView.parse(await (await get('/status')).json());
    expect(s.today.day).toBe('2026-12-03');
    nowMs = saved;
  });
});

describe('lazy finalization (Stage 5 section 10)', () => {
  // Its own account: these tests move the clock, and a jump past a boundary in one must
  // not decide whether another's day is still open.
  const LAZY_USER = '00000000-0000-4000-8000-0000000000aa';
  let lazyToken: string;
  const lazyGet = (path: string) =>
    app().request(`/api/v1${path}`, { headers: { authorization: `Bearer ${lazyToken}` } });

  beforeAll(async () => {
    await seedUser(db, ALLOWED_EMAIL, LAZY_USER);
    lazyToken = await tokenFor(ALLOWED_EMAIL, LAZY_USER);
  });

  it('opens today and yesterday on the first request', async () => {
    await lazyGet('/status');
    const rows = await db.selectFrom('days').select('day').where('user_id', '=', LAZY_USER).orderBy('day').execute();
    expect(rows.map((r) => r.day)).toContain('2026-12-01');
    expect(rows.map((r) => r.day)).toContain('2026-11-30');
  });

  it('a day is still open inside its grace window, and closes at D+2 03:00', async () => {
    const saved = nowMs;
    const dayOf = async (d: string) =>
      (await db.selectFrom('days').select('status').where('user_id', '=', LAZY_USER).where('day', '=', d).executeTakeFirst())?.status;

    // 1 Dec is editable through 2 Dec and finalizes at 03:00 on 3 Dec.
    nowMs = Date.parse('2026-12-02T21:29:00Z');   // 02:59 IST on 3 Dec
    await lazyGet('/status');
    expect(await dayOf('2026-12-01')).toBe('open');

    nowMs = Date.parse('2026-12-02T21:30:00Z');   // 03:00 IST on 3 Dec
    await lazyGet('/status');
    expect(await dayOf('2026-12-01')).toBe('finalized');
    nowMs = saved;
  });

  it('catches up a week of neglect in date order, with the same result (section 10)', async () => {
    const saved = nowMs;
    nowMs = Date.parse('2026-12-12T10:15:00Z');   // ten days later
    const res = await lazyGet('/status');
    expect(res.status).toBe(200);

    const rows = await db.selectFrom('days')
      .select(['day', 'status']).where('user_id', '=', LAZY_USER)
      .where('day', '<=', '2026-12-09').orderBy('day').execute();
    for (const r of rows) expect(r.status, r.day).toBe('finalized');
    nowMs = saved;
  });

  it('finalizing twice credits nothing twice', async () => {
    const before = await db.selectFrom('ledger_entries').select(db.fn.countAll<string>().as('n'))
      .where('user_id', '=', LAZY_USER).executeTakeFirst();
    await lazyGet('/status');
    await lazyGet('/status');
    const after = await db.selectFrom('ledger_entries').select(db.fn.countAll<string>().as('n'))
      .where('user_id', '=', LAZY_USER).executeTakeFirst();
    expect(after!.n).toBe(before!.n);
  });

  it('a missed day with no logs pays nothing, and the totals stay at zero', async () => {
    const s = StatusView.parse(await (await lazyGet('/status')).json());
    expect(s.totalHunterXp).toBe(0);
    const sum = await db.selectFrom('ledger_entries')
      .select(db.fn.sum<string>('amount').as('total'))
      .where('user_id', '=', LAZY_USER).where('currency', '=', 'HXP')
      .executeTakeFirst();
    expect(Number(sum?.total ?? 0)).toBe(0);
  });
});
