// Spins up a scratch database with the real migrations applied, so API tests run against
// the same schema and the same triggers that production uses.
import { execFileSync } from 'node:child_process';
import { readdirSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { SignJWT } from 'jose';
import { sql } from 'kysely';
import { createDb } from '../src/lib/db-node';
import type { Db } from '../src/lib/db';

export const DB_NAME = process.env.SLR_TEST_DB ?? 'slr_api_test';
// Connect over the Unix socket so the local peer authentication psql uses applies here
// too; a TCP connection would ask for a password the dev database has not got.
const SOCKET = process.env.PGHOST ?? '/var/run/postgresql';
export const CONN = process.env.DATABASE_URL
  ?? `postgres://${process.env.USER ?? 'postgres'}@/${DB_NAME}?host=${SOCKET}`;
export const JWT_SECRET = 'test-secret-at-least-32-bytes-long-ok';
export const ALLOWED_EMAIL = 'hunter@example.com';
export const USER_ID = '00000000-0000-4000-8000-000000000001';

const psql = (args: string[], input?: string) =>
  execFileSync('psql', ['-v', 'ON_ERROR_STOP=1', '-q', ...args], {
    input, encoding: 'utf8', stdio: ['pipe', 'pipe', 'pipe'],
  });

export function resetDatabase(): void {
  psql(['-c', `drop database if exists ${DB_NAME}`, '-c', `create database ${DB_NAME}`, 'postgres']);
  psql([DB_NAME], `
    create schema if not exists auth;
    create or replace function auth.uid() returns uuid language sql stable as $$
      select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
    create table auth.users (id uuid primary key, email text);
  `);
  const dir = resolve(process.cwd(), '../../db/migrations');
  for (const f of readdirSync(dir).sort()) {
    psql([DB_NAME, '-f', join(dir, f)]);
  }
}

export async function seedUser(db: Db, email = ALLOWED_EMAIL, userId = USER_ID): Promise<void> {
  await db.insertInto('allowed_emails').values({ email }).onConflict((o) => o.doNothing()).execute();
  await sql`select bootstrap_user(${userId}::uuid, ${'Tejas'})`.execute(db);
}

export function connect(): Db {
  return createDb(CONN);
}

/** A token exactly like the one Supabase Auth issues. */
export async function tokenFor(
  email = ALLOWED_EMAIL,
  userId = USER_ID,
  opts: { expiresAt?: number | string; secret?: string } = {},
) {
  return new SignJWT({ email, role: 'authenticated' })
    .setProtectedHeader({ alg: 'HS256' })
    .setSubject(userId)
    .setAudience('authenticated')
    .setIssuedAt()
    .setExpirationTime(opts.expiresAt ?? '1h')
    .sign(new TextEncoder().encode(opts.secret ?? JWT_SECRET));
}

export const readSql = (p: string) => readFileSync(p, 'utf8');
