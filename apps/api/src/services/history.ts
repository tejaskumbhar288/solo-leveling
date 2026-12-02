// History: one finalized day, a month of them, and the notification feed
// (Stage 4 board 11, D23, D29, D31).
//
// A finalized day is read from `day_results`, which is what was actually credited. It is
// never recomputed on the way out: a day shown differently from the day that was paid
// would be a second opinion on a settled question.
import type { Attr, LocalDay, Tier } from '@slr/engine';
import type { DayHistoryView, NotificationView } from '@slr/contracts';
import type { Db } from '../lib/db';
import { fail } from '../lib/idempotency';

interface StoredResult {
  day: LocalDay;
  type: string;
  tiers: Record<Attr, Tier> | null;
  classification: { outcome: string } | null;
  hxp: { base: number; clear: number; multBp: number; total: number } | null;
  axp: Record<Attr, number>;
}

const viewOf = (
  day: LocalDay,
  stored: StoredResult | null,
  row: { day_type: string; is_rest: boolean; finalized_at: Date | null } | undefined,
  original: string | null,
): DayHistoryView => {
  const finalized = !!row?.finalized_at;
  const axp: Partial<Record<Attr, number>> = {};
  for (const [k, v] of Object.entries(stored?.axp ?? {})) if (v) axp[k as Attr] = v;

  return {
    day,
    dayType: (row?.is_rest ? 'rest' : (stored?.type ?? row?.day_type ?? 'trading')) as 'trading',
    finalized,
    tiers: stored?.tiers ?? {},
    creditedHunterXp: stored?.hxp?.total ?? 0,
    creditedAxp: axp,
    breakdown: stored?.hxp
      ? {
        base: stored.hxp.base, clear: stored.hxp.clear,
        multiplierBp: stored.hxp.multBp, total: stored.hxp.total,
      }
      : null,
    sessionOutcome: stored?.classification?.outcome ?? null,
    // D29: the status as first recorded, kept beside the current one.
    originalSessionOutcome: original,
  };
};

/**
 * The outcome a day was FIRST finalized with. `day_results` carries only the current
 * one, so the original comes from the audit trail; where there is none, the day has
 * never been amended and the two are the same. Today nothing restates a closed day, so
 * the two always agree — the screen reads this so that it will not need changing when
 * recalculation lands.
 */
async function originalOutcomes(db: Db, userId: string, from: LocalDay, to: LocalDay) {
  const rows = await db.selectFrom('audit_log').selectAll()
    .where('user_id', '=', userId).where('entity', '=', 'days')
    .where('action', '=', 'finalize_day')
    .orderBy('id', 'asc').execute();
  const first = new Map<string, string | null>();
  for (const r of rows) {
    const after = r.after as { day?: string; classification?: { outcome?: string } } | null;
    const day = after?.day ?? r.entity_id;
    if (!day || day < from || day > to) continue;
    if (!first.has(day)) first.set(day, after?.classification?.outcome ?? null);
  }
  return first;
}

export async function buildDay(db: Db, userId: string, day: LocalDay): Promise<DayHistoryView> {
  const [row, result, first] = await Promise.all([
    db.selectFrom('days').select(['day_type', 'is_rest', 'finalized_at'])
      .where('user_id', '=', userId).where('day', '=', day).executeTakeFirst(),
    db.selectFrom('day_results').select('result')
      .where('user_id', '=', userId).where('day', '=', day).executeTakeFirst(),
    originalOutcomes(db, userId, day, day),
  ]);
  if (!row && !result) fail('NOT_FOUND', `the Hunter has no day ${day}`);

  const stored = (result?.result as StoredResult | undefined) ?? null;
  return viewOf(day, stored, row, first.get(day) ?? stored?.classification?.outcome ?? null);
}

/** A whole month, including the days that opened and were never finalized. */
export async function buildHistory(db: Db, userId: string, month: string): Promise<{ days: DayHistoryView[] }> {
  const [y, m] = month.split('-').map(Number) as [number, number];
  const last = new Date(Date.UTC(y, m, 0)).getUTCDate();
  const from = `${month}-01`;
  const to = `${month}-${String(last).padStart(2, '0')}`;

  const [rows, results, first] = await Promise.all([
    db.selectFrom('days').select(['day', 'day_type', 'is_rest', 'finalized_at'])
      .where('user_id', '=', userId).where('day', '>=', from).where('day', '<=', to)
      .orderBy('day', 'asc').execute(),
    db.selectFrom('day_results').select(['day', 'result'])
      .where('user_id', '=', userId).where('day', '>=', from).where('day', '<=', to).execute(),
    originalOutcomes(db, userId, from, to),
  ]);

  const byDay = new Map(results.map((r) => [r.day, r.result as StoredResult]));
  return {
    days: rows.map((r) => {
      const stored = byDay.get(r.day) ?? null;
      return viewOf(r.day, stored, r, first.get(r.day) ?? stored?.classification?.outcome ?? null);
    }),
  };
}

// ---------------------------------------------------------------------------
// Notifications (board 11)
// ---------------------------------------------------------------------------

export async function buildNotifications(
  db: Db, userId: string, unseenOnly: boolean,
): Promise<{ notifications: NotificationView[] }> {
  let q = db.selectFrom('notifications').selectAll().where('user_id', '=', userId);
  if (unseenOnly) q = q.where('seen_at', 'is', null);
  const rows = await q.orderBy('created_at', 'desc').limit(50).execute();

  return {
    notifications: rows.map((r) => ({
      id: r.id,
      kind: r.kind as NotificationView['kind'],
      payload: (r.payload ?? {}) as Record<string, unknown>,
      requiresAck: r.requires_ack,
      createdAt: r.created_at.toISOString(),
      seenAt: r.seen_at ? r.seen_at.toISOString() : null,
    })),
  };
}

/**
 * Marking one seen is idempotent in the plainest way: the first time wins, so a second
 * tap cannot move the time it was acknowledged. A risk-overrun notice needs its
 * acknowledgement recorded exactly once (D32).
 */
export async function markSeen(db: Db, userId: string, id: string, nowMs: number): Promise<void> {
  const row = await db.selectFrom('notifications').select(['id', 'seen_at'])
    .where('user_id', '=', userId).where('id', '=', id).executeTakeFirst();
  if (!row) fail('NOT_FOUND', 'no such notification');
  if (row!.seen_at) return;
  await db.updateTable('notifications').set({ seen_at: new Date(nowMs) })
    .where('user_id', '=', userId).where('id', '=', id).where('seen_at', 'is', null)
    .execute();
}

export async function subscribePush(
  db: Db, userId: string, endpoint: string, keys: unknown,
): Promise<void> {
  await db.insertInto('push_subscriptions')
    .values({ user_id: userId, endpoint, keys: JSON.stringify(keys) as never })
    .onConflict((o) => o.column('endpoint').doUpdateSet({ user_id: userId, keys: JSON.stringify(keys) as never }))
    .execute();
}
