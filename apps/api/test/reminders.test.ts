// The reminders job (Stage 5 section 10).
//
// Two things are being guarded. One is correctness: never on a rest day, never twice.
// The other is tone — this is the only message the System sends uninvited, so it must
// not warn, count what has been missed, or mention a streak at risk.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { Db } from '../src/lib/db';
import { ALLOWED_EMAIL, connect, resetDatabase, seedUser } from './db';
import { REMINDER_TEXT, dueReminders, sendReminders, vapidFromEnv } from '../src/services/reminders';
import type { VapidKeys } from '../src/lib/push';

let db: Db;
const TZ = 'Asia/Kolkata';
const KEYS: VapidKeys = { publicKey: 'p', privateKey: 'k', subject: 'mailto:h@example.com' };
const at = (iso: string) => Date.parse(iso);

let seq = 0;
const uuid = () => `00000000-0000-4000-8000-${String(++seq).padStart(12, '0')}`;

beforeAll(async () => { db = await connect(); await resetDatabase(); });
afterAll(async () => { await db.destroy(); });

const TIMES = { plan: '16:30', window: '17:00', checklist: '20:15', nudge: '21:30' };

describe('dueReminders', () => {
  it('nothing is due before its moment', () => {
    expect(dueReminders(TIMES, '2026-12-02', TZ, '03:00', at('2026-12-02T16:00:00+05:30'))).toEqual([]);
  });

  it('a moment that has passed is due', () => {
    const due = dueReminders(TIMES, '2026-12-02', TZ, '03:00', at('2026-12-02T17:05:00+05:30'));
    expect(due.map((d) => d.kind)).toEqual(['plan', 'window']);
  });

  it('a scheduler that was down still delivers the nudge late rather than swallowing it', () => {
    // Down from 16:20, back at 18:00: the plan reminder is late, not lost.
    const due = dueReminders(TIMES, '2026-12-02', TZ, '03:00', at('2026-12-02T18:00:00+05:30'));
    expect(due.map((d) => d.kind)).toContain('plan');
  });

  it('once the day has reset, its reminders are over', () => {
    expect(dueReminders(TIMES, '2026-12-02', TZ, '03:00', at('2026-12-03T04:00:00+05:30'))).toEqual([]);
  });

  it('a reminder switched off is never due', () => {
    const due = dueReminders({ ...TIMES, plan: null }, '2026-12-02', TZ, '03:00', at('2026-12-02T22:00:00+05:30'));
    expect(due.map((d) => d.kind)).toEqual(['window', 'checklist', 'nudge']);
  });
});

describe('what a reminder says', () => {
  it('never warns about a streak, a loss or what was missed', () => {
    const all = Object.values(REMINDER_TEXT).map((t) => `${t.title} ${t.body}`).join(' ').toLowerCase();
    for (const word of ['streak at risk', 'you failed', 'don’t lose', 'warning', 'missed', 'behind']) {
      expect(all).not.toContain(word);
    }
  });

  it('the session-report reminder still says honesty keeps the streak', () => {
    expect(REMINDER_TEXT.checklist.body).toContain('keeps the Hunter streak');
  });
});

describe('sendReminders', () => {
  async function hunter(opts: { rest?: boolean; dayType?: string; subscribed?: boolean } = {}) {
    const id = uuid();
    await seedUser(db, ALLOWED_EMAIL, id);
    await db.insertInto('days').values({
      user_id: id, day: '2026-12-02', day_type: opts.dayType ?? 'trading', tz: TZ,
      is_rest: opts.rest ?? false,
      settings_version: 1, schedule_version: 1, targets_version: 1, rule_set_version: 1,
      grace_ends_at: new Date('2026-12-04T21:30:00Z'),
    }).execute();
    if (opts.subscribed !== false) {
      await db.insertInto('push_subscriptions').values({
        user_id: id, endpoint: `https://push.example/${id}`,
        keys: JSON.stringify({ p256dh: 'x', auth: 'y' }) as never,
      }).execute();
    }
    return id;
  }

  const claimer = () => {
    const taken = new Set<string>();
    return async (key: string) => (taken.has(key) ? false : (taken.add(key), true));
  };

  it('sends what is due, once', async () => {
    const id = await hunter();
    const sent: string[] = [];
    const claim = claimer();
    const send = async (_s: unknown, payload: string) => { sent.push(payload); return { gone: false }; };

    const first = await sendReminders(db, id, '2026-12-02', at('2026-12-02T17:05:00+05:30'), KEYS, claim, send as never);
    expect(first).toEqual(['plan', 'window']);
    expect(sent).toHaveLength(2);

    // The next tick, fifteen minutes later: nothing new is due and nothing repeats.
    const second = await sendReminders(db, id, '2026-12-02', at('2026-12-02T17:20:00+05:30'), KEYS, claim, send as never);
    expect(second).toEqual([]);
    expect(sent).toHaveLength(2);
  });

  it('never on a rest day: not being nudged is the point of declaring one', async () => {
    const id = await hunter({ rest: true });
    const sent: string[] = [];
    const send = async (_s: unknown, payload: string) => { sent.push(payload); return { gone: false }; };
    const out = await sendReminders(db, id, '2026-12-02', at('2026-12-02T22:00:00+05:30'), KEYS, claimer(), send as never);
    expect(out).toEqual([]);
    expect(sent).toEqual([]);
  });

  it('never on a Saturday, which is not a trading day', async () => {
    const id = await hunter({ dayType: 'saturday' });
    const out = await sendReminders(db, id, '2026-12-02', at('2026-12-02T22:00:00+05:30'), KEYS, claimer(),
      (async () => ({ gone: false })) as never);
    expect(out).toEqual([]);
  });

  it('a phone that has been reset is forgotten, not retried forever', async () => {
    const id = await hunter();
    await sendReminders(db, id, '2026-12-02', at('2026-12-02T17:05:00+05:30'), KEYS, claimer(),
      (async () => ({ gone: true })) as never);
    const left = await db.selectFrom('push_subscriptions').selectAll().where('user_id', '=', id).execute();
    expect(left).toEqual([]);
  });

  it('without a subscription, or without VAPID keys, it does nothing quietly', async () => {
    const none = await hunter({ subscribed: false });
    expect(await sendReminders(db, none, '2026-12-02', at('2026-12-02T22:00:00+05:30'), KEYS, claimer(),
      (async () => ({ gone: false })) as never)).toEqual([]);

    const id = await hunter();
    expect(await sendReminders(db, id, '2026-12-02', at('2026-12-02T22:00:00+05:30'), null, claimer(),
      (async () => ({ gone: false })) as never)).toEqual([]);
  });
});

describe('vapidFromEnv', () => {
  it('is null unless all three are set, so a missing secret is never half-configured', () => {
    expect(vapidFromEnv({})).toBeNull();
    expect(vapidFromEnv({ VAPID_PUBLIC_KEY: 'p', VAPID_PRIVATE_KEY: 'k' })).toBeNull();
    expect(vapidFromEnv({ VAPID_PUBLIC_KEY: 'p', VAPID_PRIVATE_KEY: 'k', VAPID_SUBJECT: 'mailto:a@b.c' }))
      .toEqual({ publicKey: 'p', privateKey: 'k', subject: 'mailto:a@b.c' });
  });
});
