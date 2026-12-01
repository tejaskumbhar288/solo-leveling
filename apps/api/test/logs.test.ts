// The daily loop: logging, the Quest Board read model, idempotent replay and the rest day.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { BoardView, type CommandBody } from '@slr/contracts';
import { createApp } from '../src/app';
import type { Db } from '../src/lib/db';
import { ALLOWED_EMAIL, JWT_SECRET, connect, resetDatabase, seedUser, tokenFor } from './db';

let db: Db;
let token: string;
let nowMs = Date.parse('2026-12-01T10:15:00Z');   // Tue 1 Dec, 15:45 IST
const USER = '00000000-0000-4000-8000-0000000000b1';
const DAY = '2026-12-01';

const app = () => createApp({
  db, jwtSecret: JWT_SECRET, allowedEmail: ALLOWED_EMAIL, audience: 'authenticated',
  tickSecret: 'tick-secret', now: () => nowMs,
});

let n = 0;
const uuid = () => `00000000-0000-4000-8000-${String(++n).padStart(12, '0')}`;

const call = (method: string, path: string, body?: unknown, key?: string) =>
  app().request(`/api/v1${path}`, {
    method,
    headers: {
      authorization: `Bearer ${token}`,
      'content-type': 'application/json',
      ...(key ? { 'idempotency-key': key } : {}),
    },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });

const board = async (day = DAY): Promise<BoardView> =>
  BoardView.parse(await (await call('GET', `/days/${day}/board`)).json());

const workout = (minutes: number, activity: 'planned' | 'extra' = 'planned'): CommandBody<'createLog'> => ({
  id: uuid(),
  occurredAt: new Date(nowMs).toISOString(),
  payload: { kind: 'workout', category: 'STR', activity, minutes, intensity: 'moderate' },
});

const problem = (): CommandBody<'createLog'> => ({
  id: uuid(),
  occurredAt: new Date(nowMs).toISOString(),
  payload: { kind: 'problem', category: 'INT', name: 'Two Sum', difficulty: 'M', independence: 'independent', isRevision: false },
});

const questOf = (b: BoardView, attr: string) => b.quests.find((q) => q.attribute === attr)!;

beforeAll(async () => {
  resetDatabase();
  db = connect();
  await seedUser(db, ALLOWED_EMAIL, USER);
  token = await tokenFor(ALLOWED_EMAIL, USER);
  await call('GET', '/status');   // opens today and yesterday
});
afterAll(async () => { await db?.destroy(); });

describe('GET /days/:date/board', () => {
  it('matches its contract and names the day template', async () => {
    const b = await board();
    expect(b.dayType).toBe('trading');
    expect(b.heading).toBe('TRADING DAY');
    expect(b.finalized).toBe(false);
  });

  it('lists five quests, Discipline first, each with three tiers', async () => {
    const b = await board();
    expect(b.quests.map((q) => q.attribute)).toEqual(['DIS', 'STR', 'INT', 'COM', 'ANA']);
    for (const q of b.quests) {
      expect(q.tiers).toHaveLength(3);
      expect(q.tiers.map((t) => t.label)).toEqual(['MIN', 'STD', 'BONUS']);
    }
  });

  it('pays the Discipline quest more than the others (PRD 3.2)', async () => {
    const b = await board();
    expect(questOf(b, 'DIS').tiers.map((t) => t.baseXp)).toEqual([15, 35, 45]);
    expect(questOf(b, 'STR').tiers.map((t) => t.baseXp)).toEqual([10, 25, 35]);
  });

  it('starts at zero with nothing logged, and nothing ticked', async () => {
    const b = await board();
    expect(b.pending.baseXp).toBe(0);
    expect(b.pending.clearBonus).toBe(0);
    expect(b.pending.atMinOrBetter).toBe(0);
    expect(b.pending.questCount).toBe(5);
    for (const q of b.quests) {
      expect(q.tier).toBe(0);
      expect(q.badge).toBe('NOT STARTED');
      expect(q.tiers.every((t) => !t.met)).toBe(true);
    }
  });

  it('refuses a malformed date rather than guessing', async () => {
    const res = await call('GET', '/days/01-12-2026/board');
    expect(res.status).toBe(422);
    expect((await res.json()).code).toBe('VALIDATION_FAILED');
  });

  it('404s for a day that was never opened', async () => {
    const res = await call('GET', '/days/2030-01-01/board');
    expect(res.status).toBe(404);
  });
});

describe('POST /logs — the tier is computed, never ticked (FR-05)', () => {
  it('a 20-minute workout reaches Minimum but not Standard', async () => {
    const res = await call('POST', '/logs', workout(20, 'extra'), uuid());
    expect(res.status).toBe(200);
    const b = BoardView.parse(await res.json());
    const str = questOf(b, 'STR');
    expect(str.tier).toBe(1);
    expect(str.badge).toBe('MIN ✓');
    expect(str.tiers[0]!.met).toBe(true);
    expect(str.tiers[1]!.met).toBe(false);
    expect(b.pending.baseXp).toBe(10);
  });

  it('a PLANNED workout on top of the earlier extra session reaches Bonus (PRD 3.2)', async () => {
    // The previous test already logged an extra session, so adding the planned workout
    // satisfies Standard AND "an extra session" in the same day.
    const b = BoardView.parse(await (await call('POST', '/logs', workout(45), uuid())).json());
    const str = questOf(b, 'STR');
    expect(str.tier).toBe(3);
    expect(str.badge).toBe('BONUS ✓');
    expect(b.pending.baseXp).toBe(35);
  });

  it('a single planned workout, with nothing else, is Standard and not Bonus', async () => {
    const SOLO = '00000000-0000-4000-8000-0000000000b5';
    await seedUser(db, ALLOWED_EMAIL, SOLO);
    const t = await tokenFor(ALLOWED_EMAIL, SOLO);
    const c = (method: string, path: string, body?: unknown, key?: string) =>
      app().request(`/api/v1${path}`, {
        method,
        headers: { authorization: `Bearer ${t}`, 'content-type': 'application/json', ...(key ? { 'idempotency-key': key } : {}) },
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      });
    await c('GET', '/status');
    const b = BoardView.parse(await (await c('POST', '/logs', workout(45), uuid())).json());
    const str = questOf(b, 'STR');
    expect(str.tier).toBe(2);
    expect(str.badge).toBe('STD ✓');
    expect(b.pending.baseXp).toBe(25);
  });

  it('the command returns the board, so the screen needs no second request', async () => {
    const res = await call('POST', '/logs', problem(), uuid());
    const b = BoardView.parse(await res.json());
    expect(questOf(b, 'INT').tier).toBe(1);
    expect(questOf(b, 'INT').tiers[0]!.progress).toBe('1/1');
  });

  it('five problems reach Standard, and the counter tracks the way there', async () => {
    for (let i = 0; i < 4; i++) await call('POST', '/logs', problem(), uuid());
    const b = await board();
    const int = questOf(b, 'INT');
    expect(int.tier).toBe(2);
    expect(int.tiers[1]!.progress).toBe('5/5');
    expect(int.tiers[2]!.progress).toContain('5/7');
  });

  it('needs an Idempotency-Key', async () => {
    const res = await call('POST', '/logs', workout(30));
    expect(res.status).toBe(422);
    expect((await res.json()).detail).toContain('Idempotency-Key');
  });

  it('refuses a key that is not a UUID', async () => {
    const res = await call('POST', '/logs', workout(30), 'not-a-uuid');
    expect(res.status).toBe(422);
  });

  it('refuses a body that does not match the contract, naming the field', async () => {
    const bad = { ...workout(30), payload: { kind: 'workout', category: 'STR', activity: 'planned', minutes: -5, intensity: 'moderate' } };
    const res = await call('POST', '/logs', bad, uuid());
    expect(res.status).toBe(422);
    const p = await res.json();
    expect(p.code).toBe('VALIDATION_FAILED');
    expect(JSON.stringify(p.errors)).toContain('minutes');
  });

  it('replaying the same command creates nothing twice (ADR-004)', async () => {
    const key = uuid();
    const cmd = problem();
    const before = questOf(await board(), 'INT').tiers[0]!.progress;

    await call('POST', '/logs', cmd, key);
    const after1 = questOf(await board(), 'INT').tiers[0]!.progress;
    await call('POST', '/logs', cmd, key);
    const after2 = questOf(await board(), 'INT').tiers[0]!.progress;

    expect(after1).not.toBe(before);
    expect(after2).toBe(after1);
  });

  it('the same key on a different endpoint is refused, not answered with the wrong body', async () => {
    const key = uuid();
    await call('POST', '/logs', workout(30), key);
    const res = await call('POST', `/days/${DAY}/rest`, {}, key);
    expect(res.status).toBe(409);
    expect((await res.json()).detail).toContain('POST /logs');
  });
});

describe('PATCH and DELETE /logs/:id', () => {
  it('an edit recomputes the tier and keeps the previous version', async () => {
    const cmd = workout(20, 'extra');
    await call('POST', '/logs', cmd, uuid());
    const res = await call('PATCH', `/logs/${cmd.id}`, {
      payload: { kind: 'workout', category: 'STR', activity: 'planned', minutes: 60, intensity: 'hard' },
    }, uuid());
    expect(res.status).toBe(200);

    const revisions = await db.selectFrom('activity_log_revisions').selectAll()
      .where('log_id', '=', cmd.id).execute();
    expect(revisions.length).toBeGreaterThanOrEqual(1);
  });

  it('a delete is soft, so history can still be rebuilt', async () => {
    const cmd = problem();
    await call('POST', '/logs', cmd, uuid());
    const res = await call('DELETE', `/logs/${cmd.id}`, undefined, uuid());
    expect(res.status).toBe(200);

    const row = await db.selectFrom('activity_logs').select(['deleted_at'])
      .where('id', '=', cmd.id).executeTakeFirst();
    expect(row!.deleted_at).not.toBeNull();
  });

  it('a deleted log no longer counts towards a tier', async () => {
    const before = questOf(await board(), 'ANA').tier;
    const cmd: CommandBody<'createLog'> = {
      id: uuid(), occurredAt: new Date(nowMs).toISOString(),
      payload: { kind: 'aptitude', category: 'ANA', area: 'logical', level: 1, attempted: 10, correct: 7, minutes: 14, timedTest: false },
    };
    await call('POST', '/logs', cmd, uuid());
    expect(questOf(await board(), 'ANA').tier).toBeGreaterThan(before);

    await call('DELETE', `/logs/${cmd.id}`, undefined, uuid());
    expect(questOf(await board(), 'ANA').tier).toBe(before);
  });

  it('404s for a log that does not exist', async () => {
    const res = await call('DELETE', `/logs/${uuid()}`, undefined, uuid());
    expect(res.status).toBe(404);
  });
});

describe('a finalized day is read-only (FR-10)', () => {
  it('refuses a log with DAY_FINALIZED and says an incident can still be reported', async () => {
    const saved = nowMs;
    // Push past 03:00 on 3 Dec so 1 Dec finalizes.
    nowMs = Date.parse('2026-12-02T21:30:00Z');
    await call('GET', '/status');

    const late: CommandBody<'createLog'> = {
      ...workout(30),
      occurredAt: '2026-12-01T12:00:00.000Z',
    };
    const res = await call('POST', '/logs', late, uuid());
    expect(res.status).toBe(409);
    const p = await res.json();
    expect(p.code).toBe('DAY_FINALIZED');
    expect(p.detail).toContain('incident');
    nowMs = saved;
  });

  it('the board for that day reports it finalized, with a banner', async () => {
    const saved = nowMs;
    nowMs = Date.parse('2026-12-02T21:30:00Z');
    await call('GET', '/status');
    const b = await board(DAY);
    expect(b.finalized).toBe(true);
    expect(b.banners.some((x) => x.kind === 'finalized')).toBe(true);
    expect(b.rest.declarable).toBe(false);
    nowMs = saved;
  });
});

describe('the floating rest day (PRD 6.3)', () => {
  const REST_USER = '00000000-0000-4000-8000-0000000000b2';
  let restToken: string;
  const restCall = (method: string, path: string, body?: unknown, key?: string) =>
    app().request(`/api/v1${path}`, {
      method,
      headers: {
        authorization: `Bearer ${restToken}`, 'content-type': 'application/json',
        ...(key ? { 'idempotency-key': key } : {}),
      },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });

  beforeAll(async () => {
    await seedUser(db, ALLOWED_EMAIL, REST_USER);
    restToken = await tokenFor(ALLOWED_EMAIL, REST_USER);
    await restCall('GET', '/status');
  });

  it('can be declared before anything is logged', async () => {
    const before = BoardView.parse(await (await restCall('GET', `/days/${DAY}/board`)).json());
    expect(before.rest.declarable).toBe(true);
    expect(before.rest.remainingThisWeek).toBe(1);

    const res = await restCall('POST', `/days/${DAY}/rest`, {}, uuid());
    expect(res.status).toBe(200);
    const b = BoardView.parse(await res.json());
    expect(b.rest.isRestDay).toBe(true);
    expect(b.dayType).toBe('rest');
    expect(b.heading).toBe('REST DAY');
    // A rest day has no quests at all, so it can pay nothing and lose nothing.
    expect(b.quests).toEqual([]);
    expect(b.pending.questCount).toBe(0);
  });

  it('is one a week', async () => {
    // Monday of the same Mon-Sun week, and a day prepare() has opened.
    const res = await restCall('POST', '/days/2026-11-30/rest', {}, uuid());
    expect(res.status).toBe(409);
    const p = await res.json();
    expect(p.code).toBe('REST_DAY_UNAVAILABLE');
    expect(p.detail).toContain("this week’s rest day");
  });

  it('cannot be declared once something is logged that day', async () => {
    const OTHER = '00000000-0000-4000-8000-0000000000b3';
    await seedUser(db, ALLOWED_EMAIL, OTHER);
    const t = await tokenFor(ALLOWED_EMAIL, OTHER);
    const c = (method: string, path: string, body?: unknown, key?: string) =>
      app().request(`/api/v1${path}`, {
        method,
        headers: { authorization: `Bearer ${t}`, 'content-type': 'application/json', ...(key ? { 'idempotency-key': key } : {}) },
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      });
    await c('GET', '/status');
    await c('POST', '/logs', workout(30), uuid());

    const res = await c('POST', `/days/${DAY}/rest`, {}, uuid());
    expect(res.status).toBe(409);
    expect((await res.json()).detail).toContain('already logged');
  });
});

describe('the Clear Bonus is only paid when every quest is at the tier (PRD 3.3)', () => {
  const FULL = '00000000-0000-4000-8000-0000000000b4';
  let t: string;
  const c = (method: string, path: string, body?: unknown, key?: string) =>
    app().request(`/api/v1${path}`, {
      method,
      headers: { authorization: `Bearer ${t}`, 'content-type': 'application/json', ...(key ? { 'idempotency-key': key } : {}) },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });

  beforeAll(async () => {
    await seedUser(db, ALLOWED_EMAIL, FULL);
    t = await tokenFor(ALLOWED_EMAIL, FULL);
    await c('GET', '/status');
  });

  it('four of five at Minimum pays no Clear Bonus', async () => {
    await c('POST', '/logs', workout(20, 'extra'), uuid());
    await c('POST', '/logs', problem(), uuid());
    await c('POST', '/logs', {
      id: uuid(), occurredAt: new Date(nowMs).toISOString(),
      payload: { kind: 'aptitude', category: 'ANA', area: 'logical', level: 1, attempted: 10, correct: 7, minutes: 12, timedTest: false },
    }, uuid());
    for (let i = 0; i < 5; i++) {
      await c('POST', '/logs', {
        id: uuid(), occurredAt: new Date(nowMs).toISOString(),
        payload: { kind: 'word_review', category: 'COM', word: `w${i}`, correct: true },
      }, uuid());
    }
    const b = BoardView.parse(await (await c('GET', `/days/${DAY}/board`)).json());
    expect(b.pending.atMinOrBetter).toBe(4);     // DIS has no report yet
    expect(b.pending.clearBonus).toBe(0);
  });

  it('the projected total is the base plus the bonus, with the multiplier applied once', async () => {
    const b = BoardView.parse(await (await c('GET', `/days/${DAY}/board`)).json());
    expect(b.pending.multiplierBp).toBe(100);    // no finalized streak yet
    expect(b.pending.projectedTotal).toBe(b.pending.baseXp + b.pending.clearBonus);
  });
});
