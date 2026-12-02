// Export and import (FR-30, NFR-08).
//
// The export is the Hunter's own copy of everything the System knows about them: every
// row of every table, keyed by table name, plus a CSV of each. It is deliberately dumb —
// no reshaping, no summarising — because the point of an export is to be restorable and
// readable without this code.
//
// The import is the other half and is deliberately narrow: it restores into an EMPTY
// account only. Merging two histories would mean deciding which of two ledgers is true,
// and there is no honest way to decide that.
import { sql } from 'kysely';
import type { Db } from '../lib/db';
import { fail } from '../lib/idempotency';

/**
 * Every table holding this user's data, in dependency order so a restore can insert
 * them one after another without deferring constraints.
 */
export const EXPORT_TABLES = [
  'users',
  'settings_versions', 'trading_schedule_versions', 'market_holidays',
  'quest_target_versions', 'rule_set_versions',
  'dollar_sl_tiers', 'risk_profile_versions', 'limit_change_requests',
  'days', 'activity_logs', 'activity_log_revisions',
  'vocab_words', 'strength_baselines',
  'trading_sessions', 'trade_entries', 'trading_incidents', 'risk_overruns',
  'weekly_reviews', 'weekly_review_amendments', 'trial_attempts',
  'ledger_entries', 'tier_changes', 'scaling_assessments',
  'achievement_unlocks', 'achievement_status_events', 'rank_events',
  'report_snapshots', 'recalc_runs',
  'progress_state', 'day_results', 'notifications',
  'audit_log',
] as const;

export type ExportTable = typeof EXPORT_TABLES[number];

/** Tables whose rows belong to a user through a parent row rather than a `user_id`. */
const VIA_SESSION = new Set<string>(['trade_entries']);

/**
 * Tables `bootstrap_user()` seeds with defaults when an account is created. A restore
 * replaces those defaults rather than colliding with them: an account with nothing but
 * the starting configuration is still an empty account, and the bundle's own versions
 * are the ones that belong to this history.
 */
const SEEDED_BY_BOOTSTRAP = [
  'settings_versions', 'trading_schedule_versions', 'quest_target_versions',
  'rule_set_versions', 'dollar_sl_tiers', 'risk_profile_versions', 'progress_state',
] as const;

export interface ExportBundle {
  format: 'slr-export';
  version: 1;
  exportedAt: string;
  userId: string;
  tables: Record<string, unknown[]>;
  counts: Record<string, number>;
}

export async function exportAll(db: Db, userId: string, nowMs: number): Promise<ExportBundle> {
  const tables: Record<string, unknown[]> = {};
  const counts: Record<string, number> = {};

  for (const table of EXPORT_TABLES) {
    const rows = VIA_SESSION.has(table)
      ? await db.selectFrom('trade_entries').selectAll()
        .where('session_id', 'in', (q) => q.selectFrom('trading_sessions').select('id').where('user_id', '=', userId))
        .execute()
      : table === 'users'
        ? await db.selectFrom('users').selectAll().where('id', '=', userId).execute()
        : await db.selectFrom(table as 'days').selectAll().where('user_id', '=', userId).execute();
    tables[table] = rows;
    counts[table] = rows.length;
  }

  return {
    format: 'slr-export',
    version: 1,
    exportedAt: new Date(nowMs).toISOString(),
    userId,
    tables,
    counts,
  };
}

/**
 * One table as CSV. Dates and JSON columns are written as their JSON form, so a column
 * is never silently flattened into something that cannot be read back.
 */
export function toCsv(rows: unknown[]): string {
  if (rows.length === 0) return '';
  const cols = [...new Set(rows.flatMap((r) => Object.keys(r as object)))];
  const cell = (v: unknown): string => {
    if (v === null || v === undefined) return '';
    const text = v instanceof Date ? v.toISOString()
      : (typeof v === 'object' ? JSON.stringify(v) : String(v));
    return /[",\n]/.test(text) ? `"${text.replaceAll('"', '""')}"` : text;
  };
  return [
    cols.join(','),
    ...rows.map((r) => cols.map((c) => cell((r as Record<string, unknown>)[c])).join(',')),
  ].join('\n');
}

/**
 * Which columns are jsonb, read from the database rather than from a list kept here.
 * A jsonb value has to be handed to Postgres as JSON text; a `text[]` must not be. The
 * two are indistinguishable in a JSON bundle, so the schema is the only honest source.
 */
async function jsonColumns(db: Db): Promise<Map<string, Set<string>>> {
  return byTable(db, sql<{ table_name: string; column_name: string }>`
    select table_name, column_name from information_schema.columns
    where table_schema = 'public' and data_type in ('json', 'jsonb')
  `);
}

/**
 * Columns filled from a sequence. Their values are the old database's counters and mean
 * nothing in a new one, so a restore drops them and lets the sequence assign. Read from
 * the schema for the same reason as the jsonb columns: a list kept here would rot.
 */
async function sequenceColumns(db: Db): Promise<Map<string, Set<string>>> {
  return byTable(db, sql<{ table_name: string; column_name: string }>`
    select table_name, column_name from information_schema.columns
    where table_schema = 'public' and column_default like 'nextval(%'
  `);
}

async function byTable(
  db: Db, q: { execute: (db: Db) => Promise<{ rows: { table_name: string; column_name: string }[] }> },
): Promise<Map<string, Set<string>>> {
  const rows = await q.execute(db);
  const out = new Map<string, Set<string>>();
  for (const r of rows.rows) {
    const set = out.get(r.table_name) ?? new Set<string>();
    set.add(r.column_name);
    out.set(r.table_name, set);
  }
  return out;
}

export interface ImportResult {
  restored: Record<string, number>;
  total: number;
}

/**
 * Restore a bundle into an account with no history of its own.
 *
 * It refuses an account that already has days, a ledger or logs. That restriction is
 * the honest one: there is no safe way to merge two histories of the same life, and a
 * half-merged ledger is worse than no restore at all.
 *
 * `db` must be a transaction: a restore that stops halfway has to leave nothing behind.
 * The route gets that from `withIdempotency`, which is also what makes a retried import
 * a replay rather than a second one.
 */
export async function importAll(
  db: Db, userId: string, bundle: unknown,
): Promise<ImportResult> {
  const b = bundle as Partial<ExportBundle>;
  if (b?.format !== 'slr-export' || b.version !== 1 || typeof b.tables !== 'object' || !b.tables) {
    fail('VALIDATION_FAILED', 'that is not an SLR export (expected format "slr-export", version 1)');
  }

  for (const table of ['days', 'ledger_entries', 'activity_logs'] as const) {
    const existing = await db.selectFrom(table).select('user_id')
      .where('user_id', '=', userId).limit(1).execute();
    if (existing.length > 0) {
      fail('CONFLICT',
        'this account already has a history. An import restores into an empty account only: '
        + 'merging two histories would mean deciding which ledger is the true one.');
    }
  }

  const tables = b.tables as Record<string, Record<string, unknown>[]>;
  const [jsonCols, seqCols] = await Promise.all([jsonColumns(db), sequenceColumns(db)]);
  const restored: Record<string, number> = {};
  let total = 0;

  {
    const trx = db;
    for (const table of SEEDED_BY_BOOTSTRAP) {
      if ((tables[table] ?? []).length === 0) continue;
      await trx.deleteFrom(table).where('user_id', '=', userId).execute();
    }

    for (const table of EXPORT_TABLES) {
      // `users` already exists for the signed-in Hunter; restoring it would overwrite
      // the row the session is authenticated against.
      if (table === 'users') continue;
      const rows = tables[table] ?? [];
      if (rows.length === 0) continue;

      const json = jsonCols.get(table) ?? new Set<string>();
      const sequences = seqCols.get(table) ?? new Set<string>();
      // A finalized day refuses new logs — that trigger exists to stop a Hunter editing
      // a settled day, not to stop a restore rebuilding one. So days go in open and are
      // set back to their real status once their rows are all in place.
      const reopen = table === 'days';
      const owned = rows.map((r) => {
        const row: Record<string, unknown> = VIA_SESSION.has(table) ? { ...r } : { ...r, user_id: userId };
        for (const col of json) {
          if (row[col] !== undefined && row[col] !== null) row[col] = JSON.stringify(row[col]);
        }
        for (const col of sequences) delete row[col];
        if (reopen) { row.status = 'open'; row.finalized_at = null; }
        return row;
      });
      // In batches, because a year of activity logs is thousands of rows and one
      // statement with thousands of parameter groups is not a statement Postgres likes.
      for (let i = 0; i < owned.length; i += 200) {
        await trx.insertInto(table as 'days')
          .values(owned.slice(i, i + 200) as never)
          .execute();
      }
      restored[table] = owned.length;
      total += owned.length;
    }

    // Now put the days back the way the bundle had them.
    for (const d of tables.days ?? []) {
      if (d.status === 'open') continue;
      await trx.updateTable('days')
        .set({
          status: String(d.status),
          finalized_at: d.finalized_at ? new Date(String(d.finalized_at)) : null,
        })
        .where('user_id', '=', userId).where('day', '=', String(d.day))
        .execute();
    }
  }

  return { restored, total };
}
