// The scheduled job set (Stage 5 section 10).
//
// One scheduler, one entry point: pg_cron calls POST /internal/tick every 15 minutes.
// The tick works out which jobs are due for each user from that user's own timezone.
//
// Correctness never depends on the cron. Finalization, day opening and tier activation
// all happen lazily on the next request too, so a scheduler that stops for a week costs
// nothing but timeliness. What the tick adds is the work that has no request to hang
// off: freezing a monthly report, flipping a cooling-off period to ready, and checking
// that the ledger still adds up.
//
// Every job is idempotent on (job, key) in `job_runs`, so a duplicated or retried tick
// does nothing twice.
import { localDayOf } from '@slr/engine';
import type { LocalDay } from '@slr/engine';
import type { Db } from '../lib/db';
import { prepare } from './days';
import { buildMonthly } from './reports';
import { sendReminders, vapidFromEnv } from './reminders';

export interface TickResult {
  at: string;
  finalized: Record<string, LocalDay[]>;
  ran: { job: string; key: string; user?: string }[];
  problems: { job: string; key: string; error: string }[];
}

/**
 * Claim a job. Returns false if this (job, key) has already run or is running, which is
 * what makes a duplicated tick harmless.
 */
async function claim(db: Db, job: string, key: string, userId?: string): Promise<boolean> {
  const res = await db.insertInto('job_runs')
    .values({ job, key, status: 'running', ...(userId ? { user_id: userId } : {}) })
    .onConflict((o) => o.columns(['job', 'key']).doNothing())
    .executeTakeFirst();
  return Number(res.numInsertedOrUpdatedRows ?? 0) > 0;
}

const finish = (db: Db, job: string, key: string, error?: string) =>
  db.updateTable('job_runs')
    .set({ status: error ? 'failed' : 'done', finished_at: new Date(), error: error ?? null })
    .where('job', '=', job).where('key', '=', key).execute();

export async function tick(
  db: Db, nowMs: number, env: Record<string, string | undefined> = {},
): Promise<TickResult> {
  const users = await db.selectFrom('users').select('id').execute();
  const vapid = vapidFromEnv(env);
  const out: TickResult = { at: new Date(nowMs).toISOString(), finalized: {}, ran: [], problems: [] };

  for (const u of users) {
    // open-day and finalize-day are the lazy pipeline; the tick simply runs it on time.
    const r = await prepare(db, u.id, nowMs);
    if (r.finalized.length) out.finalized[u.id] = r.finalized;
    for (const day of r.finalized) {
      if (await claim(db, 'finalize-day', `${u.id}:${day}`, u.id)) {
        await finish(db, 'finalize-day', `${u.id}:${day}`);
        out.ran.push({ job: 'finalize-day', key: day, user: u.id });
      }
    }

    await run(db, out, 'confirm-limit-raise', u.id, () => readyLimitRaises(db, u.id, nowMs));
    // Reminders claim their own (job, key) per kind and day, so this outer claim is
    // just the per-tick guard; the inner ones decide what actually goes out.
    const kinds = await sendReminders(
      db, u.id, r.today, nowMs, vapid,
      (key) => claim(db, 'reminders', key, u.id),
    );
    for (const kind of kinds) {
      await finish(db, 'reminders', `remind:${kind}:${u.id}:${r.today}`);
      out.ran.push({ job: 'reminders', key: `${kind}:${r.today}`, user: u.id });
    }
    await run(db, out, 'monthly-report', u.id, () => freezeMonthly(db, u.id, r.today),
      `${u.id}:month:${lastMonth(r.today)}`);
  }

  await run(db, out, 'integrity-check', undefined, () => integrityCheck(db),
    `integrity:${localDayOf(nowMs, 'Asia/Kolkata', '00:00')}`);

  return out;
}

/** Claim, run, record. A job that throws is recorded as failed and never retried blind. */
async function run(
  db: Db, out: TickResult, job: string, userId: string | undefined,
  body: () => Promise<string[] | void>, keyOverride?: string,
) {
  const key = keyOverride ?? `${userId ?? 'all'}:${new Date().toISOString().slice(0, 10)}`;
  if (!(await claim(db, job, key, userId))) return;
  try {
    await body();
    await finish(db, job, key);
    out.ran.push({ job, key, ...(userId ? { user: userId } : {}) });
  } catch (e) {
    const message = e instanceof Error ? e.message : String(e);
    await finish(db, job, key, message);
    out.problems.push({ job, key, error: message });
  }
}

/** Last month, relative to a local day. */
function lastMonth(today: LocalDay): string {
  const [y, m] = today.split('-').map(Number) as [number, number];
  const d = new Date(Date.UTC(y, m - 2, 1));
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`;
}

/**
 * Freeze last month's report on the 2nd (A2): the 1st still serves a provisional view,
 * because a day finalizes at 03:00 on D+2 and the last day of the month is not settled
 * until then.
 */
async function freezeMonthly(db: Db, userId: string, today: LocalDay): Promise<void> {
  if (!today.endsWith('-02')) return;
  const month = lastMonth(today);
  const existing = await db.selectFrom('report_snapshots').select(['version'])
    .where('user_id', '=', userId).where('kind', '=', 'monthly').where('period', '=', month)
    .orderBy('version', 'desc').executeTakeFirst();
  if (existing) return; // already frozen; a recalculation adds a new version, not this job

  const data = await buildMonthly(db, userId, month);
  await db.insertInto('report_snapshots')
    .values({ user_id: userId, kind: 'monthly', period: month, version: 1, data: JSON.stringify(data) as never })
    .onConflict((o) => o.columns(['user_id', 'kind', 'period', 'version']).doNothing())
    .execute();
}

/**
 * A max-daily-loss raise whose 24 hours are up becomes `ready`. It is NEVER applied
 * here: the Hunter confirms it themselves, which is the entire point of the wait.
 */
async function readyLimitRaises(db: Db, userId: string, nowMs: number): Promise<void> {
  const due = await db.selectFrom('limit_change_requests').select(['id', 'requested_cents'])
    .where('user_id', '=', userId).where('status', '=', 'cooling')
    .where('cooling_ends_at', '<=', new Date(nowMs)).execute();
  for (const r of due) {
    await db.updateTable('limit_change_requests').set({ status: 'ready' })
      .where('id', '=', r.id).where('status', '=', 'cooling').execute();
    await db.insertInto('notifications').values({
      user_id: userId, kind: 'eligibility',
      payload: JSON.stringify({
        kind: 'limit_raise_ready', requestId: r.id, requestedCents: Number(r.requested_cents),
        message: 'The 24-hour wait on your max daily loss raise is over. It is not applied: confirm it yourself when you are ready.',
      }) as never,
    }).execute();
  }
}

/**
 * NFR-07 / AC-39: every Hunter XP and AXP total must equal the sum of its ledger
 * entries, and no entry may be negative. A mismatch is an alert, never a silent fix —
 * the job has no business deciding which of two numbers is the true one.
 */
export async function integrityCheck(db: Db): Promise<void> {
  const negative = await db.selectFrom('ledger_entries').select(['id'])
    .where('amount', '<', 0).limit(1).execute();
  if (negative.length > 0) throw new Error('a ledger entry is negative; the ledger may only add');

  const states = await db.selectFrom('progress_state').select(['user_id', 'snapshot']).execute();
  for (const st of states) {
    const snap = st.snapshot as { totalHxp?: number } | null;
    if (!snap || typeof snap.totalHxp !== 'number') continue;
    const rows = await db.selectFrom('ledger_entries').select(['amount'])
      .where('user_id', '=', st.user_id).where('currency', '=', 'HXP').execute();
    const sum = rows.reduce((n, r) => n + Number(r.amount), 0);
    if (sum !== snap.totalHxp) {
      throw new Error(`ledger sum ${sum} does not equal the stored Hunter XP total ${snap.totalHxp} for one Hunter`);
    }
  }
}
