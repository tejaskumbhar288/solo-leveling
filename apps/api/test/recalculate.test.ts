// Recalculation after a late report (D29, D34).
//
// The rule being guarded is the one a Hunter has to be able to rely on before they
// report something awkward three weeks late: the history is restated, and nothing is
// taken away.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../src/app';
import type { Db } from '../src/lib/db';
import { ALLOWED_EMAIL, JWT_SECRET, connect, resetDatabase, seedUser, tokenFor } from './db';

let db: Db;
// Thursday 10 December. The incident below lands on Saturday 5 December, long closed.
let nowMs = Date.parse('2026-12-10T10:15:00+05:30');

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
  return { id, call };
}

/** A day with a workout on it, so it finalizes to something rather than nothing. */
async function workedDay(userId: string, day: string) {
  await db.insertInto('days').values({
    user_id: userId, day, day_type: 'trading', tz: 'Asia/Kolkata',
    settings_version: 1, schedule_version: 1, targets_version: 1, rule_set_version: 1,
    grace_ends_at: new Date(`${day}T21:30:00Z`),
  }).onConflict((o) => o.doNothing()).execute();
  await db.insertInto('activity_logs').values({
    id: uuid(), user_id: userId, day, category: 'STR', kind: 'workout',
    data: JSON.stringify({ kind: 'workout', category: 'STR', minutes: 45, intensity: 'moderate' }) as never,
    occurred_at: new Date(`${day}T12:00:00Z`), client_updated_at: new Date(`${day}T12:00:00Z`),
  }).execute();
}

const hunterXp = async (userId: string) => {
  const rows = await db.selectFrom('ledger_entries').select('amount')
    .where('user_id', '=', userId).where('currency', '=', 'HXP').execute();
  return rows.reduce((n, r) => n + Number(r.amount), 0);
};

beforeAll(async () => { db = await connect(); await resetDatabase(); });
afterAll(async () => { await db.destroy(); });

describe('a late incident restates the history', () => {
  it('D34: the Hunter XP already credited is never taken back', async () => {
    const h = await hunter();
    for (const d of ['2026-12-03', '2026-12-04', '2026-12-05', '2026-12-06', '2026-12-07']) {
      await workedDay(h.id, d);
    }
    await h.call('GET', '/status'); // finalizes all five

    const before = await hunterXp(h.id);
    expect(before).toBeGreaterThan(0);

    const res = await h.call('POST', '/trading/incidents', {
      day: '2026-12-05', occurredAt: '2026-12-05T06:10:00.000Z', kind: 'off_schedule',
      trades: [{ id: uuid(), entryAt: '2026-12-05T06:10:00.000Z', plannedDollarSlCents: 2000, exitType: 'stop' }],
      answers: { R4: false },
      note: 'Opened charts out of boredom at the weekend. No trading apps at weekends.',
    });
    expect(res.status).toBe(200);

    // The replay may ADD, never subtract. This is the whole promise.
    expect(await hunterXp(h.id)).toBeGreaterThanOrEqual(before);

    // And no ledger entry is ever negative.
    const negative = await db.selectFrom('ledger_entries').select('amount')
      .where('user_id', '=', h.id).where('amount', '<', 0).execute();
    expect(negative).toEqual([]);
  });

  it('the days from the incident onwards are replayed, the ones before are not', async () => {
    const h = await hunter();
    for (const d of ['2026-12-03', '2026-12-04', '2026-12-05', '2026-12-06']) await workedDay(h.id, d);
    await h.call('GET', '/status');

    await h.call('POST', '/trading/incidents', {
      day: '2026-12-05', occurredAt: '2026-12-05T06:10:00.000Z', kind: 'off_schedule',
      trades: [{ id: uuid(), entryAt: '2026-12-05T06:10:00.000Z', plannedDollarSlCents: 2000, exitType: 'stop' }],
      answers: { R4: false }, note: 'Reported late, three days after the fact.',
    });

    const rows = await db.selectFrom('day_results').select(['day', 'status_version'])
      .where('user_id', '=', h.id).orderBy('day').execute();
    const version = new Map(rows.map((r) => [r.day, r.status_version]));
    // Untouched: still on their first version.
    expect(version.get('2026-12-03')).toBe(1);
    expect(version.get('2026-12-04')).toBe(1);
    // Restated: a second version.
    expect(version.get('2026-12-05')).toBe(2);
    expect(version.get('2026-12-06')).toBe(2);
  });

  it('the audit log keeps the recalculation, naming what caused it', async () => {
    const h = await hunter();
    await workedDay(h.id, '2026-12-04');
    await h.call('GET', '/status');
    const res = await h.call('POST', '/trading/incidents', {
      day: '2026-12-04', occurredAt: '2026-12-04T06:10:00.000Z', kind: 'late_session',
      trades: [{ id: uuid(), entryAt: '2026-12-04T06:10:00.000Z', plannedDollarSlCents: 2000, exitType: 'stop' }],
      answers: { R1: false }, note: 'Forgot to file the report on the day itself.',
    });
    expect(res.status).toBe(200);

    const row = await db.selectFrom('audit_log').selectAll()
      .where('user_id', '=', h.id).where('action', '=', 'recalculate').executeTakeFirst();
    expect(row).toBeTruthy();
    expect((row!.after as { cause: string }).cause).toContain('2026-12-04');
  });

  it('a replay does not greet the Hunter again with windows they already dismissed', async () => {
    const h = await hunter();
    await workedDay(h.id, '2026-12-04');
    await h.call('GET', '/status');
    const before = await db.selectFrom('notifications').selectAll().where('user_id', '=', h.id).execute();

    await h.call('POST', '/trading/incidents', {
      day: '2026-12-04', occurredAt: '2026-12-04T06:10:00.000Z', kind: 'off_schedule',
      trades: [{ id: uuid(), entryAt: '2026-12-04T06:10:00.000Z', plannedDollarSlCents: 2000, exitType: 'stop' }],
      answers: { R4: false }, note: 'An off-schedule trade, reported late and honestly.',
    });

    const after = await db.selectFrom('notifications').selectAll().where('user_id', '=', h.id).execute();
    // Only an amendment notice may be added; no day_finalized, level_up or achievement
    // window may be raised a second time.
    const added = after.filter((a) => !before.some((b) => b.id === a.id));
    expect(added.every((a) => a.kind === 'review_amended')).toBe(true);
  });

  it('an incident on a day that was never finalized changes nothing stored', async () => {
    const h = await hunter();
    await h.call('GET', '/status');
    const res = await h.call('POST', '/trading/incidents', {
      day: '2026-12-09', occurredAt: '2026-12-09T06:10:00.000Z', kind: 'off_schedule',
      trades: [{ id: uuid(), entryAt: '2026-12-09T06:10:00.000Z', plannedDollarSlCents: 2000, exitType: 'stop' }],
      answers: { R4: false }, note: 'Yesterday, still inside its grace period.',
    });
    expect(res.status).toBe(200);
    const results = await db.selectFrom('day_results').select('status_version')
      .where('user_id', '=', h.id).execute();
    expect(results.every((r) => r.status_version === 1)).toBe(true);
  });
});

describe('achievement statuses after a recalculation (D29)', () => {
  it('an achievement whose criteria no longer hold keeps its date and its XP', async () => {
    const h = await hunter();
    for (const d of ['2026-12-03', '2026-12-04', '2026-12-05']) await workedDay(h.id, d);
    await h.call('GET', '/status');

    // Hand the Hunter an achievement that cannot possibly still hold: 30 Clean sessions
    // when there are none at all. The replay must tag it, not delete it.
    const snap = await db.selectFrom('progress_state').select('snapshot')
      .where('user_id', '=', h.id).executeTakeFirstOrThrow();
    const s = snap.snapshot as { unlocked: Record<string, unknown> };
    s.unlocked.MASTER_OF_DISCIPLINE = {
      code: 'MASTER_OF_DISCIPLINE', unlockedOn: '2026-12-03', status: 'valid', history: [],
    };
    await db.updateTable('progress_state').set({ snapshot: JSON.stringify(s) as never })
      .where('user_id', '=', h.id).execute();
    await db.insertInto('achievement_unlocks')
      .values({ user_id: h.id, code: 'MASTER_OF_DISCIPLINE', unlocked_day: '2026-12-03' }).execute();
    await db.insertInto('achievement_status_events')
      .values({ user_id: h.id, code: 'MASTER_OF_DISCIPLINE', status: 'valid' }).execute();
    const xpBefore = await hunterXp(h.id);

    await h.call('POST', '/trading/incidents', {
      day: '2026-12-04', occurredAt: '2026-12-04T06:10:00.000Z', kind: 'off_schedule',
      trades: [{ id: uuid(), entryAt: '2026-12-04T06:10:00.000Z', plannedDollarSlCents: 2000, exitType: 'stop' }],
      answers: { R4: false }, note: 'An off-schedule trade reported several days late.',
    });

    const events = await db.selectFrom('achievement_status_events').selectAll()
      .where('user_id', '=', h.id).where('code', '=', 'MASTER_OF_DISCIPLINE')
      .orderBy('at', 'asc').execute();
    expect(events.map((e) => e.status)).toEqual(['valid', 'historically_invalidated']);

    // The unlock row is untouched and the XP was not clawed back.
    const unlock = await db.selectFrom('achievement_unlocks').selectAll()
      .where('user_id', '=', h.id).where('code', '=', 'MASTER_OF_DISCIPLINE').executeTakeFirstOrThrow();
    expect(unlock.unlocked_day).toBe('2026-12-03');
    expect(await hunterXp(h.id)).toBeGreaterThanOrEqual(xpBefore);

    // And the screen shows it as such.
    const view = await (await h.call('GET', '/achievements')).json() as {
      achievements: { code: string; status: string | null; unlockedOn: string | null }[];
    };
    const a = view.achievements.find((x) => x.code === 'MASTER_OF_DISCIPLINE')!;
    expect(a.status).toBe('historically_invalidated');
    expect(a.unlockedOn).toBe('2026-12-03');
  });
});
