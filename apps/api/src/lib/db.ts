// Kysely over Postgres (ADR: one query builder, no ORM).
//
// Split in three on purpose. This file holds everything both runtimes share; the
// driver itself lives in db-node.ts or db-edge.ts, so that importing one never drags
// the other's dependency into the bundle. A Worker that pulled in node-postgres would
// not build, and a test that pulled in a WebSocket driver would be testing the wrong
// thing.
//
// The API is the only thing that connects to the database at all. There is no
// client-facing SQL layer, so the connection string is simply a server secret and
// every write in the product goes through this process.
import { Kysely, PostgresDialect, sql } from 'kysely';
import type { Database } from './schema';

export type Db = Kysely<Database>;

/**
 * Postgres hands back bigint and date as strings, and both must stay strings: a
 * bigint past 2^53 loses precision as a number, and letting a driver build a Date
 * from a DATE shifts the day in any timezone east of UTC — which is the only
 * timezone this app cares about.
 */
export function applyTypeParsers(types: {
  setTypeParser: (oid: number, fn: (v: string) => unknown) => void;
  builtins: { INT8: number; DATE: number };
}): void {
  types.setTypeParser(types.builtins.INT8, (v) => v);
  types.setTypeParser(types.builtins.DATE, (v) => v);
}

/** Both drivers expose a pg-compatible Pool, so the dialect is built the same way. */
export function kyselyFrom(pool: unknown): Db {
  return new Kysely<Database>({ dialect: new PostgresDialect({ pool: pool as never }) });
}

export const centsOf = (v: string | number | null | undefined): number | null =>
  v === null || v === undefined ? null : typeof v === 'number' ? v : Number(v);

export { sql };
