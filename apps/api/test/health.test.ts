// The readiness endpoint the deploy workflow gates on.
//
// A health check that only proves the function booted would go green while the
// migrations it depends on were missing, which is exactly the deploy you want to
// catch. So it reads a table the migrations create — and it must answer on the status
// code, not with a flag inside a 200, or the curl in the workflow would never notice.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../src/app';
import type { Db } from '../src/lib/db';
import { ALLOWED_EMAIL, JWT_SECRET, connect, resetDatabase } from './db';

let db: Db;

const app = (database: Db) => createApp({
  db: database, jwtSecret: JWT_SECRET, allowedEmail: ALLOWED_EMAIL,
  audience: 'authenticated', tickSecret: 'tick-secret', now: () => Date.now(),
});

beforeAll(async () => { resetDatabase(); db = connect(); });
afterAll(async () => { await db.destroy(); });

describe('GET /health', () => {
  it('answers 200 and says the database is there, without a token', async () => {
    const res = await app(db).request('/api/v1/health');
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ ok: true, db: true });
  });

  it('says nothing about who exists: no row, no count', async () => {
    const body = await (await app(db).request('/api/v1/health')).json() as Record<string, unknown>;
    expect(Object.keys(body).sort()).toEqual(['db', 'ok']);
  });

  it('answers 503 when the database is unreachable, so a deploy check fails on the code', async () => {
    const broken = {
      selectFrom: () => ({
        select: () => ({ limit: () => ({ execute: () => Promise.reject(new Error('ECONNREFUSED')) }) }),
      }),
    } as unknown as Db;
    const res = await app(broken).request('/api/v1/health');
    expect(res.status).toBe(503);
    expect(await res.json()).toEqual({ ok: false, db: false });
  });
});
