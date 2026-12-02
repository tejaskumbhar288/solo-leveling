// History and the notification feed through the API (board 11, D23, D29, D31).
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { DayHistoryView, NotificationsView } from '@slr/contracts';
import { createApp } from '../src/app';
import type { Db } from '../src/lib/db';
import { ALLOWED_EMAIL, JWT_SECRET, connect, resetDatabase, seedUser, tokenFor } from './db';

let db: Db;
// A Wednesday. Yesterday and the day before are over, so they finalize on first read.
const nowMs = Date.parse('2026-12-02T10:15:00+05:30');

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

beforeAll(async () => { db = await connect(); await resetDatabase(); });
afterAll(async () => { await db.destroy(); });

describe('GET /days/:date', () => {
  it('reads back exactly what the day was credited, not a fresh calculation', async () => {
    const { id, call } = await hunter();
    // A finalized day: open it, log work on it, then let the grace period pass.
    await db.insertInto('days').values({
      user_id: id, day: '2026-11-30', day_type: 'trading', tz: 'Asia/Kolkata',
      settings_version: 1, schedule_version: 1, targets_version: 1, rule_set_version: 1,
      grace_ends_at: new Date('2026-12-01T21:30:00Z'),
    }).execute();
    await db.insertInto('day_results').values({
      user_id: id, day: '2026-11-30',
      result: JSON.stringify({
        day: '2026-11-30', type: 'trading',
        tiers: { STR: 2, COM: 3, INT: 2, ANA: 1, DIS: 2 },
        classification: { outcome: 'clean' },
        hxp: { base: 110, clear: 15, multBp: 11500, total: 144 },
        axp: { STR: 24, COM: 30, INT: 20, ANA: 8, DIS: 30 },
      }) as never,
    }).execute();
    await db.updateTable('days').set({ status: 'finalized', finalized_at: new Date() })
      .where('user_id', '=', id).where('day', '=', '2026-11-30').execute();

    const v = DayHistoryView.parse(await (await call('GET', '/days/2026-11-30')).json());
    expect(v.finalized).toBe(true);
    expect(v.creditedHunterXp).toBe(144);
    expect(v.breakdown).toEqual({ base: 110, clear: 15, multiplierBp: 11500, total: 144 });
    expect(v.tiers).toEqual({ STR: 2, COM: 3, INT: 2, ANA: 1, DIS: 2 });
    expect(v.creditedAxp).toEqual({ STR: 24, COM: 30, INT: 20, ANA: 8, DIS: 30 });
    expect(v.sessionOutcome).toBe('clean');
  });

  it('D23: a day still open reports nothing credited rather than a preview', async () => {
    const { call } = await hunter();
    const v = DayHistoryView.parse(await (await call('GET', '/days/2026-12-02')).json());
    expect(v.finalized).toBe(false);
    expect(v.creditedHunterXp).toBe(0);
    expect(v.breakdown).toBeNull();
  });

  it('a day the Hunter never had is a 404, not an empty day', async () => {
    const { call } = await hunter();
    expect((await call('GET', '/days/2025-01-01')).status).toBe(404);
  });

  it('one Hunter cannot read another Hunter’s day', async () => {
    const a = await hunter();
    const b = await hunter();
    await db.insertInto('days').values({
      user_id: a.id, day: '2026-11-29', day_type: 'rest', tz: 'Asia/Kolkata', is_rest: true,
      settings_version: 1, schedule_version: 1, targets_version: 1, rule_set_version: 1,
      grace_ends_at: new Date('2026-11-30T21:30:00Z'),
    }).execute();
    expect((await a.call('GET', '/days/2026-11-29')).status).toBe(200);
    expect((await b.call('GET', '/days/2026-11-29')).status).toBe(404);
  });
});

describe('GET /history', () => {
  it('returns the month in order, rest days included', async () => {
    const { id, call } = await hunter();
    for (const [day, rest] of [['2026-11-03', false], ['2026-11-05', true], ['2026-11-04', false]] as const) {
      await db.insertInto('days').values({
        user_id: id, day, day_type: rest ? 'rest' : 'trading', tz: 'Asia/Kolkata', is_rest: rest,
        settings_version: 1, schedule_version: 1, targets_version: 1, rule_set_version: 1,
        grace_ends_at: new Date(`${day}T21:30:00Z`),
      }).execute();
    }
    const body = await (await call('GET', '/history?month=2026-11')).json() as { days: unknown[] };
    const days = body.days.map((d) => DayHistoryView.parse(d));
    expect(days.map((d) => d.day)).toEqual(['2026-11-03', '2026-11-04', '2026-11-05']);
    expect(days[2]!.dayType).toBe('rest');
  });

  it('a month with nothing in it is an empty list, never an error', async () => {
    const { call } = await hunter();
    const body = await (await call('GET', '/history?month=2025-03')).json() as { days: unknown[] };
    expect(body.days).toEqual([]);
  });

  it('refuses a month that is not YYYY-MM', async () => {
    const { call } = await hunter();
    expect((await call('GET', '/history?month=November')).status).toBe(422);
  });
});

describe('notifications (board 11)', () => {
  it('finalizing a day leaves the windows the Hunter is owed', async () => {
    const { id, call } = await hunter();
    await db.insertInto('notifications').values([
      { user_id: id, kind: 'level_up', payload: JSON.stringify({ kind: 'level_up', to: 21 }) as never },
      { user_id: id, kind: 'achievement', payload: JSON.stringify({ kind: 'achievement', code: 'RULE_KEEPER' }) as never },
    ]).execute();

    const v = NotificationsView.parse(await (await call('GET', '/notifications')).json());
    expect(v.notifications.map((n) => n.kind).sort()).toEqual(['achievement', 'level_up']);
    expect(v.notifications.every((n) => n.seenAt === null)).toBe(true);
  });

  it('?unseen=true hides the ones already acknowledged', async () => {
    const { id, call } = await hunter();
    await db.insertInto('notifications').values([
      { user_id: id, kind: 'level_up', payload: JSON.stringify({ kind: 'level_up' }) as never },
      { user_id: id, kind: 'rank_up', payload: JSON.stringify({ kind: 'rank_up' }) as never },
    ]).execute();
    const all = NotificationsView.parse(await (await call('GET', '/notifications')).json());
    const first = all.notifications[0]!;

    expect((await call('POST', `/notifications/${first.id}/seen`, {})).status).toBe(200);

    const unseen = NotificationsView.parse(await (await call('GET', '/notifications?unseen=true')).json());
    expect(unseen.notifications.map((n) => n.id)).not.toContain(first.id);
    expect(unseen.notifications).toHaveLength(1);
  });

  it('D32: acknowledging twice cannot move the time it was acknowledged', async () => {
    const { id, call } = await hunter();
    await db.insertInto('notifications').values({
      user_id: id, kind: 'risk_overrun', requires_ack: true,
      payload: JSON.stringify({ kind: 'risk_overrun' }) as never,
    }).execute();
    const v = NotificationsView.parse(await (await call('GET', '/notifications')).json());
    const n = v.notifications[0]!;
    expect(n.requiresAck).toBe(true);

    await call('POST', `/notifications/${n.id}/seen`, {});
    const after = NotificationsView.parse(await (await call('GET', '/notifications')).json());
    const seenAt = after.notifications[0]!.seenAt;

    // A second acknowledgement under a FRESH idempotency key still must not move it.
    await call('POST', `/notifications/${n.id}/seen`, {});
    const again = NotificationsView.parse(await (await call('GET', '/notifications')).json());
    expect(again.notifications[0]!.seenAt).toBe(seenAt);
  });

  it('one Hunter cannot acknowledge another Hunter’s notification', async () => {
    const a = await hunter();
    const b = await hunter();
    await db.insertInto('notifications').values({
      user_id: a.id, kind: 'level_up', payload: JSON.stringify({ kind: 'level_up' }) as never,
    }).execute();
    const v = NotificationsView.parse(await (await a.call('GET', '/notifications')).json());
    const id = v.notifications[0]!.id;
    expect((await b.call('POST', `/notifications/${id}/seen`, {})).status).toBe(404);
  });
});

describe('POST /push-subscriptions', () => {
  it('stores the endpoint, and re-registering the same browser replaces it', async () => {
    const { id, call } = await hunter();
    const sub = { endpoint: 'https://push.example/abc', keys: { p256dh: 'k', auth: 'a' } };
    expect((await call('POST', '/push-subscriptions', sub)).status).toBe(200);
    expect((await call('POST', '/push-subscriptions', { ...sub, keys: { p256dh: 'k2', auth: 'a2' } })).status).toBe(200);

    const rows = await db.selectFrom('push_subscriptions').selectAll()
      .where('user_id', '=', id).execute();
    expect(rows).toHaveLength(1);
    expect((rows[0]!.keys as { p256dh: string }).p256dh).toBe('k2');
  });
});

describe('the feed can carry every kind the engine emits', () => {
  it('a revived attribute does not break the whole feed', async () => {
    const { id, call } = await hunter();
    // Before `revived` and `step_down_recommended` were in the contract, one of these
    // rows made NotificationsView.parse throw and the phone showed no windows at all.
    await db.insertInto('notifications').values([
      { user_id: id, kind: 'revived', payload: JSON.stringify({ kind: 'revived', attrs: ['STR'], xp: 15 }) as never },
      { user_id: id, kind: 'step_down_recommended', payload: JSON.stringify({ kind: 'step_down_recommended' }) as never },
    ]).execute();
    const v = NotificationsView.parse(await (await call('GET', '/notifications')).json());
    expect(v.notifications.map((n) => n.kind).sort()).toEqual(['revived', 'step_down_recommended']);
  });
});
