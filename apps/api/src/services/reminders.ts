// The reminders job (Stage 5 section 10).
//
// Four nudges on a trading day: write the plan, the window is open, file the session
// report, and the quests still open before the day resets. Never on a rest day, never
// on a non-trading day, and never twice — `job_runs` keys each one to its own day.
//
// Tone matters here more than anywhere else in the system, because this is the one
// message that arrives uninvited. A reminder states the fact and the time. It does not
// warn, it does not count what has been missed, and it never mentions a streak.
import { zonedInstant } from '@slr/engine';
import type { LocalDay } from '@slr/engine';
import type { Db } from '../lib/db';
import { resolveConfig } from './config';
import { sendPush } from '../lib/push';
import type { PushSubscription, VapidKeys } from '../lib/push';

export type ReminderKind = 'plan' | 'window' | 'checklist' | 'nudge';

/** What each reminder says. Fixed text: a reminder is not a place for a verdict. */
export const REMINDER_TEXT: Record<ReminderKind, { title: string; body: string }> = {
  plan: {
    title: 'Write your plan',
    body: 'The trading window opens soon. A plan saved before it opens counts for Planned Hunter.',
  },
  window: {
    title: 'The window is open',
    body: 'Trading is in session.',
  },
  checklist: {
    title: 'Session report',
    body: 'File the report while the session is fresh. Reporting honestly keeps the Hunter streak whatever it says.',
  },
  nudge: {
    title: 'Quests still open',
    body: 'The day resets at 03:00. Anything logged before then still counts.',
  },
};

const ORDER: ReminderKind[] = ['plan', 'window', 'checklist', 'nudge'];

export interface DueReminder { kind: ReminderKind; at: string }

/**
 * Which reminders are due for a day, given the time now.
 *
 * "Due" means the moment has passed and the tick has not sent it yet; it deliberately
 * does NOT mean "within the last 15 minutes". A scheduler that stops at 16:20 and
 * returns at 18:00 should still deliver the plan nudge late rather than swallow it —
 * late is a reminder, silent is a bug. The 03:00 reset is the cutoff.
 */
export function dueReminders(
  times: Partial<Record<ReminderKind, string | null>>,
  day: LocalDay,
  tz: string,
  resetTime: string,
  nowMs: number,
): DueReminder[] {
  const out: DueReminder[] = [];
  for (const kind of ORDER) {
    const at = times[kind];
    if (!at) continue; // switched off
    const moment = zonedInstant(day, at, tz);
    if (nowMs < moment) continue;
    // Past the day's own reset: that day is over and its reminders with it.
    if (nowMs >= zonedInstant(day, resetTime, tz) + 24 * 60 * 60 * 1000) continue;
    out.push({ kind, at });
  }
  return out;
}

export interface ReminderSender {
  (sub: PushSubscription, payload: string, keys: VapidKeys, nowMs: number): Promise<{ gone: boolean }>;
}

/**
 * Send the reminders due for one Hunter today. Returns the kinds actually delivered,
 * which is what the tick records.
 */
export async function sendReminders(
  db: Db, userId: string, today: LocalDay, nowMs: number,
  keys: VapidKeys | null,
  claim: (key: string) => Promise<boolean>,
  send: ReminderSender = (sub, payload, k, at) => sendPush(sub, payload, k, at),
): Promise<ReminderKind[]> {
  if (!keys) return []; // no VAPID keys configured; nothing to send with

  const cfg = await resolveConfig(db, userId, today);
  const dayRow = await db.selectFrom('days').select(['day_type', 'is_rest'])
    .where('user_id', '=', userId).where('day', '=', today).executeTakeFirst();
  // A rest day is rest. The whole point of declaring one is not being nudged.
  if (!dayRow || dayRow.is_rest || dayRow.day_type !== 'trading') return [];

  const subs = await db.selectFrom('push_subscriptions').selectAll()
    .where('user_id', '=', userId).execute();
  if (subs.length === 0) return [];

  const due = dueReminders(cfg.reminders, today, cfg.day.tz, cfg.day.resetTime, nowMs);
  const sent: ReminderKind[] = [];

  for (const { kind } of due) {
    if (!(await claim(`remind:${kind}:${userId}:${today}`))) continue;
    const text = REMINDER_TEXT[kind];
    const payload = JSON.stringify({ kind, day: today, ...text });
    for (const row of subs) {
      const sub: PushSubscription = {
        endpoint: row.endpoint,
        keys: row.keys as { p256dh: string; auth: string },
      };
      const r = await send(sub, payload, keys, nowMs);
      // A phone that has been reset is an ordinary event, not an error.
      if (r.gone) {
        await db.deleteFrom('push_subscriptions').where('endpoint', '=', row.endpoint).execute();
      }
    }
    sent.push(kind);
  }
  return sent;
}

/** The VAPID keys from the environment, or null when push is not configured. */
export function vapidFromEnv(env: Record<string, string | undefined>): VapidKeys | null {
  const publicKey = env.VAPID_PUBLIC_KEY;
  const privateKey = env.VAPID_PRIVATE_KEY;
  const subject = env.VAPID_SUBJECT;
  if (!publicKey || !privateKey || !subject) return null;
  return { publicKey, privateKey, subject };
}
