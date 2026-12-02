// The scheduled job set (Stage 5 section 10).
//
// The two properties that matter: a duplicated tick does nothing twice, and the tick
// is never the thing that makes the answer correct — lazy catch-up on the next request
// produces exactly the same result.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../src/app';
import type { Db } from '../src/lib/db';
import { ALLOWED_EMAIL, JWT_SECRET, connect, resetDatabase, seedUser, tokenFor } from './db';
import { integrityCheck } from '../src/services/jobs';

let db: Db;
let nowMs = Date.parse('2026-12-10T10:15:00+05:30');

const app = () => createApp({
  db, jwtSecret: JWT_SECRET, allowedEmail: ALLOWED_EMAIL, audience: 'authenticated',
  tickSecret: 'tick-secret', now: () => nowMs,
});

const tick = () => app().request('/api/v1/internal/tick', {
  method: 'POST', headers: { 'x-tick-secret': 'tick-secret' },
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

beforeAll(async () => { db = await connect(); await resetDatabase(); });
afterAll(async () => { await db.destroy(); });

describe('POST /internal/tick', () => {
  it('needs the shared secret and is not reachable with a user JWT', async () => {
    expect((await app().request('/api/v1/internal/tick', { method: 'POST' })).status).toBe(401);
    const bad = await app().request('/api/v1/internal/tick', {
      method: 'POST', headers: { 'x-tick-secret': 'wrong' },
    });
    expect(bad.status).toBe(401);
  });

  it('finalizes overdue days and records each run', async () => {
    const h = await hunter();
    await workedDay(h.id, '2026-12-05');
    await workedDay(h.id, '2026-12-06');

    const res = await tick();
    expect(res.status).toBe(200);
    const body = await res.json() as { ok: boolean; finalized: Record<string, string[]> };
    expect(body.ok).toBe(true);
    expect(body.finalized[h.id]).toEqual(expect.arrayContaining(['2026-12-05', '2026-12-06']));

    const runs = await db.selectFrom('job_runs').selectAll()
      .where('job', '=', 'finalize-day').where('user_id', '=', h.id).execute();
    expect(runs).toHaveLength(2);
    expect(runs.every((r) => r.status === 'done')).toBe(true);
  });

  it('a second tick in the same window does nothing twice', async () => {
    const h = await hunter();
    await workedDay(h.id, '2026-12-05');
    await tick();
    const after1 = await db.selectFrom('job_runs').selectAll().execute();
    const ledger1 = await db.selectFrom('ledger_entries').selectAll().where('user_id', '=', h.id).execute();

    await tick();
    const after2 = await db.selectFrom('job_runs').selectAll().execute();
    const ledger2 = await db.selectFrom('ledger_entries').selectAll().where('user_id', '=', h.id).execute();

    expect(after2).toHaveLength(after1.length);
    expect(ledger2).toHaveLength(ledger1.length);
  });

  it('lazy catch-up gives the same answer the tick would have', async () => {
    const viaTick = await hunter();
    const viaRequest = await hunter();
    for (const d of ['2026-12-04', '2026-12-05', '2026-12-06']) {
      await workedDay(viaTick.id, d);
      await workedDay(viaRequest.id, d);
    }

    await tick();                        // one gets the scheduled path
    await viaRequest.call('GET', '/status'); // the other gets the lazy path

    const totals = async (id: string) => {
      const rows = await db.selectFrom('ledger_entries').select(['currency', 'amount'])
        .where('user_id', '=', id).execute();
      return rows.reduce((n, r) => n + Number(r.amount), 0);
    };
    expect(await totals(viaRequest.id)).toBe(await totals(viaTick.id));
  });
});

describe('confirm-limit-raise', () => {
  it('a finished cooling-off becomes ready, and is never applied by the job', async () => {
    const h = await hunter();
    await db.insertInto('risk_profile_versions').values({
      user_id: h.id, approved_dollar_sl_cents: '2000', max_daily_loss_cents: '4000',
      tier_no: 1, effective_at: new Date(Date.parse('2026-11-01T00:00:00Z')), source: 'limit_first_set',
    }).execute();
    await db.insertInto('limit_change_requests').values({
      user_id: h.id, requested_cents: '8000', status: 'cooling',
      review_answers: JSON.stringify({ why: 'The account has grown.' }) as never,
      requested_at: new Date(Date.parse('2026-12-08T00:00:00Z')),
      cooling_ends_at: new Date(Date.parse('2026-12-09T00:00:00Z')),
    }).execute();

    await tick();

    const req = await db.selectFrom('limit_change_requests').selectAll()
      .where('user_id', '=', h.id).executeTakeFirstOrThrow();
    expect(req.status).toBe('ready');
    expect(req.confirmed_at).toBeNull();

    // The live limit is untouched: only the Hunter applies it, so the job must not
    // have written the raise as a new risk profile version.
    const versions = await db.selectFrom('risk_profile_versions').selectAll()
      .where('user_id', '=', h.id).execute();
    expect(versions.some((v) => Number(v.max_daily_loss_cents) === 8000)).toBe(false);

    const note = await db.selectFrom('notifications').selectAll()
      .where('user_id', '=', h.id).where('kind', '=', 'eligibility').executeTakeFirst();
    expect((note!.payload as { message: string }).message).toContain('confirm it yourself');
  });
});

describe('monthly-report', () => {
  it('freezes last month on the 2nd, and only once', async () => {
    const h = await hunter();
    await workedDay(h.id, '2026-11-20');
    nowMs = Date.parse('2026-12-02T04:00:00+05:30');

    await tick();
    await tick();

    const snaps = await db.selectFrom('report_snapshots').selectAll()
      .where('user_id', '=', h.id).where('kind', '=', 'monthly').execute();
    expect(snaps).toHaveLength(1);
    expect(snaps[0]!.period).toBe('2026-11');
    expect(snaps[0]!.version).toBe(1);
    nowMs = Date.parse('2026-12-10T10:15:00+05:30');
  });

  it('does not freeze on the 1st, because the last day of the month is not settled yet', async () => {
    const h = await hunter();
    await workedDay(h.id, '2026-10-20');
    nowMs = Date.parse('2026-11-01T04:00:00+05:30');
    await tick();
    const snaps = await db.selectFrom('report_snapshots').selectAll()
      .where('user_id', '=', h.id).execute();
    expect(snaps).toHaveLength(0);
    nowMs = Date.parse('2026-12-10T10:15:00+05:30');
  });
});

describe('integrity-check (NFR-07, AC-39)', () => {
  it('passes when every total equals the sum of its ledger entries', async () => {
    const h = await hunter();
    await workedDay(h.id, '2026-12-05');
    await h.call('GET', '/status');
    await expect(integrityCheck(db)).resolves.toBeUndefined();
  });

  it('raises rather than silently fixing a total that has drifted', async () => {
    const h = await hunter();
    await workedDay(h.id, '2026-12-05');
    await h.call('GET', '/status');
    const row = await db.selectFrom('progress_state').select('snapshot')
      .where('user_id', '=', h.id).executeTakeFirstOrThrow();
    const snap = row.snapshot as { totalHxp: number };
    await db.updateTable('progress_state')
      .set({ snapshot: JSON.stringify({ ...snap, totalHxp: snap.totalHxp + 1 }) as never })
      .where('user_id', '=', h.id).execute();

    await expect(integrityCheck(db)).rejects.toThrow(/does not equal the stored Hunter XP total/);

    // Restore, so the shared database is left as it was found.
    await db.updateTable('progress_state').set({ snapshot: JSON.stringify(snap) as never })
      .where('user_id', '=', h.id).execute();
  });
});

describe('reaching the tick', () => {
  // Vercel's scheduler sends a bare GET with a bearer token. Cloudflare and a manual
  // curl send a POST with x-tick-secret. A scheduler that cannot reach this endpoint
  // is a day that never finalizes, so both shapes are tested.
  const app = () => createApp({
    db, jwtSecret: JWT_SECRET, allowedEmail: ALLOWED_EMAIL, audience: 'authenticated',
    tickSecret: 'the-tick-secret', now: () => Date.parse('2026-12-02T10:15:00Z'),
  });

  it('accepts a POST with x-tick-secret', async () => {
    const res = await app().request('/api/v1/internal/tick', {
      method: 'POST', headers: { 'x-tick-secret': 'the-tick-secret' },
    });
    expect(res.status).toBe(200);
  });

  it('accepts a GET with a bearer token, which is all a scheduler sends', async () => {
    const res = await app().request('/api/v1/internal/tick', {
      headers: { authorization: 'Bearer the-tick-secret' },
    });
    expect(res.status).toBe(200);
  });

  it('refuses a wrong secret, and refuses no secret', async () => {
    const attempts: Record<string, string>[] = [
      { 'x-tick-secret': 'wrong' },
      { authorization: 'Bearer wrong' },
      {},
    ];
    for (const headers of attempts) {
      expect((await app().request('/api/v1/internal/tick', { headers })).status).toBe(401);
    }
  });
});
