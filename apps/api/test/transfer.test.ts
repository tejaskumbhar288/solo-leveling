// Export and import (FR-30, NFR-08).
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../src/app';
import type { Db } from '../src/lib/db';
import { ALLOWED_EMAIL, JWT_SECRET, connect, resetDatabase, seedUser, tokenFor } from './db';
import { EXPORT_TABLES, toCsv } from '../src/services/transfer';

let db: Db;
const nowMs = Date.parse('2026-12-10T10:15:00+05:30');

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

describe('GET /export', () => {
  it('returns every table, as a download', async () => {
    const h = await hunter();
    await workedDay(h.id, '2026-12-05');
    await h.call('GET', '/status');

    const res = await h.call('GET', '/export');
    expect(res.status).toBe(200);
    expect(res.headers.get('content-disposition')).toContain('slr-export-');

    const b = await res.json() as { format: string; version: number; tables: Record<string, unknown[]>; counts: Record<string, number> };
    expect(b.format).toBe('slr-export');
    expect(b.version).toBe(1);
    // Every table the exporter knows about is present, even when empty: a missing key
    // and an empty table are different things to whoever reads the file later.
    for (const t of EXPORT_TABLES) expect(b.tables).toHaveProperty(t);
    expect(b.counts.activity_logs).toBe(1);
    expect(b.counts.ledger_entries).toBeGreaterThan(0);
  });

  it('carries no other Hunter’s rows', async () => {
    const a = await hunter();
    const b = await hunter();
    await workedDay(a.id, '2026-12-05');
    await workedDay(b.id, '2026-12-05');
    await a.call('GET', '/status');
    await b.call('GET', '/status');

    const bundle = await (await a.call('GET', '/export')).json() as { tables: Record<string, { user_id?: string }[]> };
    for (const [table, rows] of Object.entries(bundle.tables)) {
      if (table === 'users' || table === 'trade_entries') continue;
      expect(rows.every((r) => r.user_id === undefined || r.user_id === a.id)).toBe(true);
    }
  });

  it('?table= gives one table as CSV', async () => {
    const h = await hunter();
    await workedDay(h.id, '2026-12-05');
    await h.call('GET', '/status');

    const res = await h.call('GET', '/export?table=activity_logs');
    expect(res.headers.get('content-type')).toContain('text/csv');
    const csv = await res.text();
    const [header, ...rows] = csv.split('\n');
    expect(header).toContain('user_id');
    expect(rows).toHaveLength(1);
  });

  it('refuses a table it does not export', async () => {
    const h = await hunter();
    expect((await h.call('GET', '/export?table=pg_shadow')).status).toBe(404);
  });
});

describe('toCsv', () => {
  it('quotes a value containing a comma, a quote or a newline', () => {
    const csv = toCsv([{ note: 'one, two', said: 'he said "no"', body: 'a\nb' }]);
    expect(csv.split('\n')[1]).toBe('"one, two","he said ""no""","a');
  });

  it('writes a JSON column as JSON rather than [object Object]', () => {
    expect(toCsv([{ data: { minutes: 45 } }])).toContain('{""minutes"":45}');
  });

  it('an empty table is an empty string, not a stray header', () => {
    expect(toCsv([])).toBe('');
  });
});

describe('POST /import', () => {
  // A real restore happens into an EMPTY database: a new Supabase project after the
  // old one is lost. Rows keep their own primary keys there, which is what keeps the
  // foreign keys inside the bundle (a trade's session, an amendment's review) valid.
  //
  // This test cannot delete the source rows — the ledger is append-only and the trigger
  // refuses, correctly — so it stands in for an empty database by giving the bundle
  // fresh primary keys. Everything importAll actually does (ownership rewrite, jsonb
  // coercion, insert order, atomicity) is exercised unchanged. The end-to-end drill
  // against a dumped and reloaded database is a separate task; see CHECKLIST.md.
  it('restores a bundle into an account with no history', async () => {
    const source = await hunter();
    await workedDay(source.id, '2026-12-05');
    await source.call('GET', '/status');
    const bundle = await (await source.call('GET', '/export')).json() as {
      tables: Record<string, Record<string, unknown>[]>;
      counts: Record<string, number>;
    };

    const remap = new Map<string, string>();
    const fresh = (old: unknown) => {
      // Only uuid-shaped ids: a bigserial id is a counter, and the import drops those.
      if (typeof old !== 'string' || !/^[0-9a-f-]{36}$/i.test(old)) return old;
      if (!remap.has(old)) remap.set(old, uuid());
      return remap.get(old);
    };
    for (const rows of Object.values(bundle.tables)) {
      for (const r of rows) {
        if (typeof r.id === 'string') r.id = fresh(r.id);
        if (typeof r.session_id === 'string') r.session_id = fresh(r.session_id);
      }
    }

    const target = await hunter();
    const res = await target.call('POST', '/import', bundle);
    expect(res.status).toBe(200);
    const r = await res.json() as { restored: Record<string, number>; total: number };
    expect(r.restored.activity_logs).toBe(1);
    expect(r.total).toBeGreaterThan(0);

    // The history arrived under the signed-in Hunter, with its amounts intact.
    const logs = await db.selectFrom('activity_logs').selectAll()
      .where('user_id', '=', target.id).execute();
    expect(logs).toHaveLength(1);
    expect((logs[0]!.data as { minutes: number }).minutes).toBe(45);

    const mine = await db.selectFrom('ledger_entries').select(['idempotency_key', 'amount'])
      .where('user_id', '=', target.id).orderBy('idempotency_key').execute();
    const theirs = await db.selectFrom('ledger_entries').select(['idempotency_key', 'amount'])
      .where('user_id', '=', source.id).orderBy('idempotency_key').execute();
    expect(mine.map((e) => [e.idempotency_key, Number(e.amount)]))
      .toEqual(theirs.map((e) => [e.idempotency_key, Number(e.amount)]));
  });

  it('refuses an account that still has a history, rather than merging two', async () => {
    const source = await hunter();
    await workedDay(source.id, '2026-12-05');
    await source.call('GET', '/status');
    const bundle = await (await source.call('GET', '/export')).json();

    const res = await source.call('POST', '/import', bundle);
    expect(res.status).toBe(409);
    const p = await res.json() as { detail: string };
    expect(p.detail).toContain('empty account only');
  });

  it('refuses anything that is not an SLR export', async () => {
    const h = await hunter();
    expect((await h.call('POST', '/import', { hello: 'world' })).status).toBe(422);
    expect((await h.call('POST', '/import', { format: 'slr-export', version: 99, tables: {} })).status).toBe(422);
  });

  it('a half-applied import leaves nothing behind', async () => {
    const h = await hunter();
    // A bundle whose ledger rows are malformed: the days must not survive it.
    const res = await h.call('POST', '/import', {
      format: 'slr-export', version: 1, exportedAt: '2026-12-10T00:00:00.000Z', userId: h.id,
      tables: {
        days: [{
          day: '2026-12-05', day_type: 'trading', tz: 'Asia/Kolkata',
          settings_version: 1, schedule_version: 1, targets_version: 1, rule_set_version: 1,
          grace_ends_at: '2026-12-06T21:30:00.000Z', status: 'open', is_rest: false,
        }],
        ledger_entries: [{ currency: 'NOPE', amount: 1, day: '2026-12-05', source_type: 'daily_quests', rule_ref: 'x', engine_version: '1', idempotency_key: 'k' }],
      },
    });
    expect(res.status).toBeGreaterThanOrEqual(400);
    const days = await db.selectFrom('days').selectAll().where('user_id', '=', h.id).execute();
    expect(days).toHaveLength(0);
  });
});
