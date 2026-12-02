// Recalculation after a late report (D29, D34, PRD 8).
//
// A Hunter who reports an off-schedule trade three weeks late is doing the honest thing,
// and the System's answer has to be honest back: the history is restated, and NOTHING is
// taken away. That rule is what shapes every line here.
//
//   - The ledger is replayed, not rewritten. Every draft carries a key unique per
//     (day, source), so an entry already paid conflicts and does nothing. A day whose
//     restated value is LOWER keeps what it was paid; a day that now earns something it
//     did not before gets the new entry. Nothing is ever subtracted.
//   - `day_results` is restated and `status_version` counts the amendments; the audit log
//     keeps the outcome each version had.
//   - Achievements go through the engine's `reconcileStatuses`: one whose criteria no
//     longer hold is tagged `historically_invalidated`, keeping its unlock date and its
//     Hunter XP. If the criteria hold again later it is `restored`. It is never deleted
//     and never paid twice.
import {
  ENGINE_VERSION, initialSnapshot, reconcileStatuses,
} from '@slr/engine';
import type { LocalDay, ProgressSnapshot, UnlockRecord } from '@slr/engine';
import type { Db } from '../lib/db';
import { finalizeOneDay, loadSnapshot } from './days';

export interface RecalcResult {
  /** Days replayed, oldest first. */
  days: LocalDay[];
  /** Achievements whose status changed, with the status they changed to. */
  statusChanges: { code: string; status: string }[];
  /** Extra Hunter XP the replay added. Never negative: the replay cannot subtract. */
  addedHunterXp: number;
}

/**
 * Replay every finalized day from `fromDay` onwards.
 *
 * It starts from the snapshot as it stood BEFORE `fromDay`, which is reconstructed by
 * replaying from the beginning — a snapshot is a fold over the days, and the System
 * keeps only the latest one. A few hundred days is a handful of queries per day and
 * runs inside one request; it is also the only version of this that is obviously right.
 */
export async function recalculateFrom(
  db: Db, userId: string, fromDay: LocalDay, cause: string, nowMs: number,
): Promise<RecalcResult> {
  const rows = await db.selectFrom('days').select(['day', 'day_type', 'is_rest'])
    .where('user_id', '=', userId).where('status', '=', 'finalized')
    .orderBy('day', 'asc').execute();
  if (rows.length === 0) return { days: [], statusChanges: [], addedHunterXp: 0 };

  const before = await hunterXpTotal(db, userId);
  const { snapshot: current } = await loadSnapshot(db, userId);
  const runRow = await db.insertInto('recalc_runs')
    .values({ user_id: userId, trigger: 'late_incident', from_day: fromDay, started_at: new Date(nowMs) })
    .returning('id').executeTakeFirstOrThrow();

  let snap: ProgressSnapshot = initialSnapshot();
  const replayed: LocalDay[] = [];

  for (const row of rows) {
    if (row.day < fromDay) {
      // Days before the incident are unaffected; fold them to rebuild the snapshot
      // without touching a single stored row.
      snap = (await finalizeOneDay(db, userId, row, snap, { write: false })).next;
      continue;
    }
    const out = await finalizeOneDay(db, userId, row, snap, { write: true });
    snap = out.next;
    replayed.push(row.day);
  }

  // Achievement statuses are judged against the counters as they stand AFTER the whole
  // replay, which is the only point at which the history is consistent again.
  const reconciled = reconcileStatuses(
    snap.counters,
    current.unlocked as Record<string, UnlockRecord>,
    fromDay,
    cause,
  );
  const statusChanges = await writeStatusChanges(db, userId, current.unlocked as Record<string, UnlockRecord>, reconciled, nowMs);

  await db.updateTable('progress_state')
    .set({
      snapshot: JSON.stringify({ ...snap, unlocked: reconciled }) as never,
      engine_version: ENGINE_VERSION,
      updated_at: new Date(nowMs),
    })
    .where('user_id', '=', userId).execute();

  await db.insertInto('audit_log').values({
    user_id: userId, actor: 'system', action: 'recalculate', entity: 'days', entity_id: fromDay,
    after: JSON.stringify({ from: fromDay, cause, days: replayed.length, statusChanges }) as never,
  }).execute();

  const after = await hunterXpTotal(db, userId);
  await db.updateTable('recalc_runs')
    .set({
      finished_at: new Date(nowMs),
      // What the replay changed, kept beside the run so a difference is explainable
      // later without replaying it again.
      diff: JSON.stringify({ days: replayed, statusChanges, addedHunterXp: after - before }) as never,
    })
    .where('id', '=', runRow.id).execute();
  return { days: replayed, statusChanges, addedHunterXp: after - before };
}

const hunterXpTotal = async (db: Db, userId: string): Promise<number> => {
  const rows = await db.selectFrom('ledger_entries').select(['amount'])
    .where('user_id', '=', userId).where('currency', '=', 'HXP').execute();
  return rows.reduce((n, r) => n + Number(r.amount), 0);
};

/** Append-only: a status change is a new row, never an edit to the last one (D29). */
async function writeStatusChanges(
  db: Db, userId: string,
  before: Record<string, UnlockRecord>,
  after: Record<string, UnlockRecord>,
  nowMs: number,
): Promise<{ code: string; status: string }[]> {
  const changed: { code: string; status: string }[] = [];
  for (const [code, rec] of Object.entries(after)) {
    const was = before[code]?.status ?? 'valid';
    if (rec.status === was) continue;
    changed.push({ code, status: rec.status });
    await db.insertInto('achievement_status_events').values({
      user_id: userId, code, status: rec.status, at: new Date(nowMs),
    }).execute();
    await db.insertInto('notifications').values({
      user_id: userId, kind: 'review_amended',
      payload: JSON.stringify({ kind: 'review_amended', code, status: rec.status }) as never,
    }).execute();
  }
  return changed;
}
