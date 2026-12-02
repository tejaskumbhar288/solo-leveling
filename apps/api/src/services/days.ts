// Day lifecycle and LAZY FINALIZATION (Stage 5 sections 8 and 10).
//
// Correctness does not depend on the cron. Every request first finalizes any overdue day,
// in date order, so if the scheduler stops for a week the next app open produces exactly
// the same result it would have produced on time.
import {
  ENGINE_VERSION, addDays, dayTypeOf, emptyLogs, finalizeDay, finalizationInstant,
  ACHIEVEMENTS, ACHIEVEMENT_CONDITION, initialSnapshot, localDayOf,
} from '@slr/engine';
import type { DayType, LedgerDraft, LocalDay, ProgressSnapshot, SystemEvent } from '@slr/engine';
import type { Db } from '../lib/db';
import { resolveConfig, riskProfileAt } from './config';
import { buildDayInputs } from './inputs';

/** How many overdue days one request will catch up on before giving up and letting the
 *  job runner finish. Thirty is about a month of neglect, well past any normal gap. */
const MAX_CATCHUP_DAYS = 400;

export async function loadSnapshot(db: Db, userId: string): Promise<{ snapshot: ProgressSnapshot; lastFinalizedDay: LocalDay | null }> {
  const row = await db
    .selectFrom('progress_state')
    .select(['snapshot', 'last_finalized_day'])
    .where('user_id', '=', userId)
    .executeTakeFirst();

  const snap = row?.snapshot as ProgressSnapshot | undefined;
  // A freshly bootstrapped account has '{}' until its first day finalizes.
  const usable = snap && typeof snap === 'object' && 'totalHxp' in snap ? snap : initialSnapshot();
  return { snapshot: usable, lastFinalizedDay: row?.last_finalized_day ?? null };
}

/** Create day D if it does not exist yet, pinning the config versions in force. */
export async function ensureDay(db: Db, userId: string, day: LocalDay, nowMs: number): Promise<{ dayType: DayType; isRest: boolean; status: string }> {
  const existing = await db
    .selectFrom('days').select(['day_type', 'is_rest', 'status'])
    .where('user_id', '=', userId).where('day', '=', day)
    .executeTakeFirst();
  if (existing) return { dayType: existing.day_type as DayType, isRest: existing.is_rest, status: existing.status };

  const cfg = await resolveConfig(db, userId, day);
  const dayType = dayTypeOf(day, cfg.day, false);
  await db
    .insertInto('days')
    .values({
      user_id: userId, day, day_type: dayType, is_rest: false, tz: cfg.day.tz,
      settings_version: cfg.settingsVersion, schedule_version: cfg.scheduleVersion,
      targets_version: cfg.targetsVersion, rule_set_version: cfg.ruleSetVersion,
      status: 'open',
      grace_ends_at: new Date(finalizationInstant(day, cfg.day)),
    })
    .onConflict((oc) => oc.columns(['user_id', 'day']).doNothing())
    .execute();
  void nowMs;
  return { dayType, isRest: false, status: 'open' };
}

export interface CatchUpResult {
  finalized: LocalDay[];
  snapshot: ProgressSnapshot;
  events: { day: LocalDay; events: SystemEvent[] }[];
}

/**
 * Finalize every day that is past its D+2 03:00 and still open, oldest first.
 *
 * Idempotent on two levels: the `days.status` check skips a day already closed, and every
 * ledger draft carries a key unique per (day, source), so a duplicate run inserts nothing.
 */
export async function catchUp(db: Db, userId: string, nowMs: number): Promise<CatchUpResult> {
  const { snapshot } = await loadSnapshot(db, userId);
  let snap = snapshot;
  const finalized: LocalDay[] = [];
  const events: CatchUpResult['events'] = [];

  const open = await db
    .selectFrom('days')
    .select(['day', 'day_type', 'is_rest', 'tz'])
    .where('user_id', '=', userId)
    .where('status', '=', 'open')
    .orderBy('day', 'asc')
    .limit(MAX_CATCHUP_DAYS)
    .execute();

  for (const row of open) {
    const cfg = await resolveConfig(db, userId, row.day);
    if (nowMs < finalizationInstant(row.day, cfg.day)) continue; // still inside its grace window

    const out = await runDay(db, userId, row, snap);
    await writeFinalization(db, userId, row.day, out.ledger, out.next, out.dayResult, out.events);
    snap = out.next;
    finalized.push(row.day);
    events.push({ day: row.day, events: out.events });
  }

  return { finalized, snapshot: snap, events };
}

/**
 * One day through the engine, reading the config and risk profile pinned to that day.
 * `write: false` folds the day into the snapshot without touching a stored row, which
 * is how a replay rebuilds the state as it stood before the day it has to restate.
 */
export async function finalizeOneDay(
  db: Db,
  userId: string,
  row: { day: LocalDay; day_type: string; is_rest: boolean },
  prior: ProgressSnapshot,
  opts: { write: boolean },
) {
  const out = await runDay(db, userId, row, prior);
  if (opts.write) {
    await writeFinalization(db, userId, row.day, out.ledger, out.next, out.dayResult, out.events, {
      // A replay must not greet the Hunter again with windows they already dismissed,
      // and it runs over days that are finalized by definition.
      notify: false, restate: true,
    });
  }
  return out;
}

async function runDay(
  db: Db,
  userId: string,
  row: { day: LocalDay; day_type: string; is_rest: boolean },
  prior: ProgressSnapshot,
) {
  const cfg = await resolveConfig(db, userId, row.day);
  const risk = await riskProfileAt(db, userId, new Date(finalizationInstant(row.day, cfg.day)));
  const inputs = await buildDayInputs(db, userId, row.day, cfg);
  return finalizeDay({
    day: row.day,
    type: row.is_rest ? 'rest' : (row.day_type as DayType),
    sundayIsRest: inputs.sundayIsRest,
    logs: inputs.logs ?? emptyLogs(),
    session: inputs.session,
    approvedDollarSlCents: risk.approvedDollarSlCents,
    maxDailyLossCents: risk.maxDailyLossCents,
    gatesPassed: inputs.gatesPassed,
    trialPassed: inputs.trialPassed,
    prior,
  });
}

const describe = (code: string) => {
  const def = ACHIEVEMENTS.find((a) => a.code === code);
  return def
    ? { name: def.name, tier: def.tier, condition: ACHIEVEMENT_CONDITION[def.code] ?? '', title: def.title ?? null }
    : {};
};

async function writeFinalization(
  db: Db, userId: string, day: LocalDay,
  ledger: LedgerDraft[], next: ProgressSnapshot,
  dayResult: { classification?: { outcome?: string } | null }, events: SystemEvent[],
  opts: { notify?: boolean; restate?: boolean } = {},
): Promise<void> {
  await db.transaction().execute(async (trx) => {
    // Re-check inside the transaction: two concurrent requests must not both finalize.
    const still = await trx
      .selectFrom('days').select('status')
      .where('user_id', '=', userId).where('day', '=', day)
      .forUpdate()
      .executeTakeFirst();
    // A replay (`restate`) deliberately runs over a day that is already finalized; a
    // normal finalization must not.
    if (!still || (still.status === 'finalized' && opts.restate !== true)) return;

    for (const l of ledger) {
      await trx
        .insertInto('ledger_entries')
        .values({
          user_id: userId, currency: l.currency, attribute: l.attribute, amount: l.amount,
          day: l.day, source_type: l.sourceType, rule_ref: l.ruleRef,
          engine_version: ENGINE_VERSION,
          meta: (l.meta ? JSON.stringify(l.meta) : null) as never,
          idempotency_key: l.idempotencyKey,
        })
        // The unique (user_id, idempotency_key) index is the real guard; this keeps a
        // retried finalization from erroring instead of being a no-op.
        .onConflict((oc) => oc.columns(['user_id', 'idempotency_key']).doNothing())
        .execute();
    }

    for (const e of events) {
      if (e.kind === 'rank_up') {
        await trx.insertInto('rank_events').values({
          user_id: userId, attribute: e.attr, from_rank: e.from, to_rank: e.to, day,
        }).execute();
      }
      if (e.kind === 'achievement') {
        await trx.insertInto('achievement_unlocks').values({
          user_id: userId, code: e.code, unlocked_day: day,
        }).onConflict((oc) => oc.columns(['user_id', 'code']).doNothing()).execute();
        await trx.insertInto('achievement_status_events').values({
          user_id: userId, code: e.code, status: 'valid',
        }).execute();
      }
      if (opts.notify === false) continue;
      await trx.insertInto('notifications').values({
        user_id: userId, kind: e.kind,
        // The window shows the achievement by name and tier, which the event does not
        // carry. Resolving it here keeps the engine's table off the phone's bundle.
        payload: JSON.stringify(e.kind === 'achievement' ? { ...e, ...describe(e.code) } : e) as never,
      }).execute();
    }

    // `day_results` holds the CURRENT answer for a day. So that an amendment can never
    // erase the first one, the previous outcome goes to the audit log and the status
    // version counts how many times the day has been restated. Nothing re-finalizes a
    // closed day yet (see the recalculation item in CHECKLIST.md); this is the record
    // that makes it possible to, without a migration after the fact.
    const previous = await trx.selectFrom('day_results').select(['result', 'status_version'])
      .where('user_id', '=', userId).where('day', '=', day).executeTakeFirst();
    const statusVersion = (previous?.status_version ?? 0) + 1;

    await trx
      .insertInto('day_results')
      .values({ user_id: userId, day, result: JSON.stringify(dayResult) as never, status_version: 1 })
      .onConflict((oc) => oc.columns(['user_id', 'day']).doUpdateSet({
        result: JSON.stringify(dayResult) as never,
        status_version: statusVersion,
      }))
      .execute();

    await trx
      .updateTable('days')
      .set({ status: 'finalized', finalized_at: new Date() })
      .where('user_id', '=', userId).where('day', '=', day)
      .execute();

    await trx
      .insertInto('progress_state')
      .values({
        user_id: userId, snapshot: JSON.stringify(next) as never,
        last_finalized_day: day, engine_version: ENGINE_VERSION,
      })
      .onConflict((oc) => oc.column('user_id').doUpdateSet({
        snapshot: JSON.stringify(next) as never,
        last_finalized_day: day,
        engine_version: ENGINE_VERSION,
        updated_at: new Date(),
      }))
      .execute();

    await trx.insertInto('audit_log').values({
      user_id: userId, actor: 'system', action: 'finalize_day', entity: 'days', entity_id: day,
      before: (previous ? JSON.stringify({
        outcome: (previous.result as { classification?: { outcome?: string } }).classification?.outcome ?? null,
      }) : null) as never,
      after: JSON.stringify({
        day,
        ledgerEntries: ledger.length,
        statusVersion,
        outcome: dayResult.classification?.outcome ?? null,
      }) as never,
    }).execute();
  });
}

/**
 * Everything a request does first: open today (and yesterday, which is still editable),
 * then finalize whatever is overdue.
 */
export async function prepare(db: Db, userId: string, nowMs: number): Promise<{ today: LocalDay; snapshot: ProgressSnapshot; finalized: LocalDay[] }> {
  const cfgNow = await resolveConfig(db, userId, localDayOf(nowMs, 'UTC', '00:00'));
  const today = localDayOf(nowMs, cfgNow.day.tz, cfgNow.day.resetTime);

  await ensureDay(db, userId, addDays(today, -1), nowMs);
  await ensureDay(db, userId, today, nowMs);

  const result = await catchUp(db, userId, nowMs);
  return { today, snapshot: result.snapshot, finalized: result.finalized };
}
