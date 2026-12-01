// Kysely over node-postgres (ADR: one query builder, no ORM).
//
// The API connects with a role that can write. The anon/authenticated roles the browser
// uses have SELECT policies only, so every write in the product goes through here
// (Stage 5 section 11). The service-role key therefore lives only in this process.
import { Kysely, PostgresDialect, sql } from 'kysely';
import pg from 'pg';
import type { Database } from './schema';

export type Db = Kysely<Database>;

/** Postgres returns bigint and numeric as strings. Money is cents, so parse it as a number
 *  only where the value is known to be small; ledger amounts are plain integers. */
pg.types.setTypeParser(pg.types.builtins.INT8, (v) => v);
// A DATE must stay the literal 'YYYY-MM-DD'; letting pg build a Date would shift the day.
pg.types.setTypeParser(pg.types.builtins.DATE, (v) => v);

export function createDb(connectionString: string, max = 5): Db {
  return new Kysely<Database>({
    dialect: new PostgresDialect({ pool: new pg.Pool({ connectionString, max }) }),
  });
}

export const centsOf = (v: string | number | null | undefined): number | null =>
  v === null || v === undefined ? null : typeof v === 'number' ? v : Number(v);

export { sql };
