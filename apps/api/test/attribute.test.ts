// The Attributes board and the mastery gates against real history (PRD 4.3).
// Gates were stubbed to false until this slice, so these tests also prove a rank can now
// actually be earned.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { AttributeView } from '@slr/contracts';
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
  const attr = async (code: string) =>
    AttributeView.parse(await (await call('GET', `/attributes/${code}`)).json());
  await call('GET', '/status');
  return { id, call, attr };
}

const log = (payload: unknown) => ({
  id: uuid(), occurredAt: new Date(nowMs).toISOString(), payload,
});

const problem = (difficulty: 'E' | 'M' | 'H', independence: 'independent' | 'hint' | 'solution', topic: string) =>
  log({ kind: 'problem', category: 'INT', name: `p${seq}`, difficulty, independence, topic, isRevision: false });

beforeAll(async () => {
  resetDatabase();
  db = connect();
});
afterAll(async () => { await db?.destroy(); });

describe('GET /attributes/:code', () => {
  it('matches its contract and names the domain', async () => {
    const h = await hunter();
    const a = await h.attr('INT');
    expect(a.attribute).toBe('INT');
    expect(a.domain).toBe('NeetCode / DSA');
    expect(a.rank).toBe('E');
    expect(a.nextRank).toBe('D');
    expect(a.stat).toBe(10);
  });

  it('404s for something that is not an attribute', async () => {
    const h = await hunter();
    const res = await h.call('GET', '/attributes/XYZ');
    expect(res.status).toBe(404);
  });

  it('accepts a lower-case code, as the Status screen links it', async () => {
    const h = await hunter();
    const a = await h.attr('int');
    expect(a.attribute).toBe('INT');
  });

  it('returns a 30-day AXP trend, zero-filled so the chart has no gaps', async () => {
    const h = await hunter();
    const a = await h.attr('STR');
    expect(a.trend).toHaveLength(30);
    expect(a.trend.at(-1)!.day).toBe('2026-12-01');
    expect(a.trend.every((p) => p.axp >= 0)).toBe(true);
  });
});

describe('4.3 — the three locks, with real progress', () => {
  it('lists the D-Rank gates for Intelligence and shows them unmet at the start', async () => {
    const h = await hunter();
    const a = await h.attr('INT');
    expect(a.locks.axp).toMatchObject({ current: 0, required: 600, met: false });
    expect(a.locks.gates.map((g) => g.id)).toEqual(['int.solved', 'int.independent']);
    expect(a.locks.gates.every((g) => !g.met)).toBe(true);
    // D needs no trial.
    expect(a.locks.trial).toBeNull();
  });

  it('counts solved problems towards the gate as they are logged', async () => {
    const h = await hunter();
    for (let i = 0; i < 12; i++) await h.call('POST', '/logs', problem('M', 'independent', 'Arrays'));
    const a = await h.attr('INT');
    const solved = a.locks.gates.find((g) => g.id === 'int.solved')!;
    const indep = a.locks.gates.find((g) => g.id === 'int.independent')!;
    expect(solved.current).toBe(12);
    expect(indep.current).toBe(12);
    expect(indep.met).toBe(true);     // 10 independent needed
    expect(solved.met).toBe(false);   // 30 solved needed
  });

  it('a hint still counts as solved but not as independent', async () => {
    const h = await hunter();
    for (let i = 0; i < 5; i++) await h.call('POST', '/logs', problem('M', 'hint', 'Graphs'));
    const a = await h.attr('INT');
    expect(a.locks.gates.find((g) => g.id === 'int.solved')!.current).toBe(5);
    expect(a.locks.gates.find((g) => g.id === 'int.independent')!.current).toBe(0);
  });

  it('a percentage with too small a sample says so rather than reading as failed', async () => {
    const h = await hunter();
    const a = await h.attr('ANA');
    const accuracy = a.locks.gates.find((g) => g.id === 'ana.accuracy')!;
    expect(accuracy.label).toContain('not enough data yet');
    expect(accuracy.met).toBe(false);
  });

  it('the C-Rank trial appears once the attribute is at D', async () => {
    const h = await hunter();
    await db.updateTable('progress_state')
      .set({ snapshot: JSON.stringify({
        totalHxp: 0, axp: { STR: 0, COM: 0, INT: 700, ANA: 0, DIS: 0 },
        ranks: { STR: 'E', COM: 'E', INT: 'D', ANA: 'E', DIS: 'E' },
        streaks: { hunter: 0, discipline: 0, attr: { STR: 0, COM: 0, INT: 0, ANA: 0 }, best: { hunter: 0, discipline: 0, STR: 0, COM: 0, INT: 0, ANA: 0 }, pendingArise: null, lastAriseDay: null, consecutiveMissed: 0, lastReturnDay: null },
        counters: {}, unlocked: {}, scaling: {}, revengeCount: 0,
        dormant: { idleDays: {}, dormant: { STR: false, COM: false, INT: false, ANA: false, DIS: false }, dormantSince: {} },
      }) as never })
      .where('user_id', '=', h.id).execute();

    const a = await h.attr('INT');
    expect(a.rank).toBe('D');
    expect(a.nextRank).toBe('C');
    expect(a.locks.trial).not.toBeNull();
    expect(a.locks.trial!.description).toBe('2 unseen Mediums, 45 minutes each');
    expect(a.locks.trial!.passed).toBe(false);
    expect(a.locks.trial!.xpOnPass).toBe(100);
  });

  it('the Discipline trial is automatic, so it needs no attempt to be recorded', async () => {
    const h = await hunter();
    await db.updateTable('progress_state')
      .set({ snapshot: JSON.stringify({
        totalHxp: 0, axp: { STR: 0, COM: 0, INT: 0, ANA: 0, DIS: 700 },
        ranks: { STR: 'E', COM: 'E', INT: 'E', ANA: 'E', DIS: 'D' },
        streaks: { hunter: 0, discipline: 0, attr: { STR: 0, COM: 0, INT: 0, ANA: 0 }, best: { hunter: 0, discipline: 0, STR: 0, COM: 0, INT: 0, ANA: 0 }, pendingArise: null, lastAriseDay: null, consecutiveMissed: 0, lastReturnDay: null },
        counters: {}, unlocked: {}, scaling: {}, revengeCount: 0,
        dormant: { idleDays: {}, dormant: { STR: false, COM: false, INT: false, ANA: false, DIS: false }, dormantSince: {} },
      }) as never })
      .where('user_id', '=', h.id).execute();

    const a = await h.attr('DIS');
    expect(a.locks.trial!.description).toBe('10 disciplined sessions in a row');
    expect(a.locks.trial!.passed).toBe(false);     // no run yet
  });
});

describe('gates now actually open, so a rank can be earned', () => {
  it('finalization grants D-Rank once the AXP and the gates are both there', async () => {
    const h = await hunter();

    // 30 problems, 10 of them independent: the INT D gate.
    for (let i = 0; i < 20; i++) await h.call('POST', '/logs', problem('M', 'hint', 'Arrays'));
    for (let i = 0; i < 10; i++) await h.call('POST', '/logs', problem('M', 'independent', 'Graphs'));

    const before = await h.attr('INT');
    expect(before.locks.gates.every((g) => g.met)).toBe(true);
    expect(before.rank).toBe('E');     // AXP is the lock still closed

    // Hand it the AXP it would take weeks to earn, then let the day finalize.
    await db.updateTable('progress_state')
      .set({ snapshot: JSON.stringify({
        totalHxp: 0, axp: { STR: 0, COM: 0, INT: 600, ANA: 0, DIS: 0 },
        ranks: { STR: 'E', COM: 'E', INT: 'E', ANA: 'E', DIS: 'E' },
        streaks: { hunter: 0, discipline: 0, attr: { STR: 0, COM: 0, INT: 0, ANA: 0 }, best: { hunter: 0, discipline: 0, STR: 0, COM: 0, INT: 0, ANA: 0 }, pendingArise: null, lastAriseDay: null, consecutiveMissed: 0, lastReturnDay: null },
        counters: {}, unlocked: {}, scaling: {}, revengeCount: 0,
        dormant: { idleDays: {}, dormant: { STR: false, COM: false, INT: false, ANA: false, DIS: false }, dormantSince: {} },
      }) as never })
      .where('user_id', '=', h.id).execute();

    nowMs = Date.parse('2026-12-03T21:30:00Z');   // past 03:00 on D+2
    await h.call('GET', '/status');

    const after = await h.attr('INT');
    expect(after.rank).toBe('D');

    const event = await db.selectFrom('rank_events').selectAll()
      .where('user_id', '=', h.id).where('attribute', '=', 'INT').executeTakeFirst();
    expect(event).toMatchObject({ from_rank: 'E', to_rank: 'D' });
    nowMs = Date.parse('2026-12-01T10:15:00Z');
  });

  it('a closed gate still holds the rank back, however much AXP there is', async () => {
    const h = await hunter();
    await db.updateTable('progress_state')
      .set({ snapshot: JSON.stringify({
        totalHxp: 0, axp: { STR: 0, COM: 0, INT: 99_999, ANA: 0, DIS: 0 },
        ranks: { STR: 'E', COM: 'E', INT: 'E', ANA: 'E', DIS: 'E' },
        streaks: { hunter: 0, discipline: 0, attr: { STR: 0, COM: 0, INT: 0, ANA: 0 }, best: { hunter: 0, discipline: 0, STR: 0, COM: 0, INT: 0, ANA: 0 }, pendingArise: null, lastAriseDay: null, consecutiveMissed: 0, lastReturnDay: null },
        counters: {}, unlocked: {}, scaling: {}, revengeCount: 0,
        dormant: { idleDays: {}, dormant: { STR: false, COM: false, INT: false, ANA: false, DIS: false }, dormantSince: {} },
      }) as never })
      .where('user_id', '=', h.id).execute();

    nowMs = Date.parse('2026-12-03T21:30:00Z');
    await h.call('GET', '/status');
    const a = await h.attr('INT');
    expect(a.rank).toBe('E');                     // no problems logged: the gate is shut
    expect(a.locks.axp.met).toBe(true);
    nowMs = Date.parse('2026-12-01T10:15:00Z');
  });
});
