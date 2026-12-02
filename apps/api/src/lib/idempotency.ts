// Idempotent commands (ADR-004). Every write carries an Idempotency-Key, which is the
// client UUID the offline outbox stored it under. A replayed command returns the stored
// response instead of running again, so a retry after a dropped response can never create
// a second activity or credit a second reward.
import { problem, type Problem } from '@slr/contracts';
import type { Db } from './db';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-9a-f][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export class ProblemError extends Error {
  constructor(readonly problem: Problem) { super(problem.title); this.name = 'ProblemError'; }
}

export const fail = (code: Parameters<typeof problem>[0], detail?: string, extra?: Partial<Problem>): never => {
  throw new ProblemError(problem(code, detail, extra));
};

export function requireIdempotencyKey(header: string | null | undefined): string {
  const key = header?.trim();
  if (!key) fail('VALIDATION_FAILED', 'this command needs an Idempotency-Key header');
  if (!UUID.test(key!)) fail('VALIDATION_FAILED', 'the Idempotency-Key must be a UUID');
  return key!;
}

export interface Replay<T> { replayed: boolean; body: T }

/**
 * Run `work` once per key. The stored response is returned verbatim on a replay.
 *
 * The command_log row is written INSIDE the same transaction as the work, so a crash
 * between the two is impossible: either both landed or neither did.
 */
export async function withIdempotency<T>(
  db: Db,
  userId: string,
  key: string,
  endpoint: string,
  work: (trx: Db) => Promise<T>,
): Promise<Replay<T>> {
  const existing = await db
    .selectFrom('command_log')
    .select(['response', 'endpoint'])
    .where('user_id', '=', userId)
    .where('idempotency_key', '=', key)
    .executeTakeFirst();

  if (existing) {
    // The same key on a DIFFERENT endpoint is a client bug, not a replay. Answering with
    // the other endpoint's body would be worse than refusing.
    if (existing.endpoint !== endpoint) {
      fail('CONFLICT', `that Idempotency-Key was already used for ${existing.endpoint}`);
    }
    return { replayed: true, body: existing.response as T };
  }

  return db.transaction().execute(async (trx) => {
    const body = await work(trx as unknown as Db);
    try {
      await trx
        .insertInto('command_log')
        .values({ user_id: userId, idempotency_key: key, endpoint, response: JSON.stringify(body) as never })
        .execute();
    } catch (e) {
      // Two concurrent sends of the same key: the loser re-reads the winner's response.
      if (isUniqueViolation(e)) {
        const row = await db
          .selectFrom('command_log').select('response')
          .where('user_id', '=', userId).where('idempotency_key', '=', key)
          .executeTakeFirstOrThrow();
        return { replayed: true, body: row.response as T };
      }
      throw e;
    }
    return { replayed: false, body };
  });
}

export const isUniqueViolation = (e: unknown): boolean =>
  typeof e === 'object' && e !== null && (e as { code?: string }).code === '23505';

/** The migration raises these; they map to the product's own problem codes. */
export const PG_ERROR_TO_CODE: Record<string, Parameters<typeof problem>[0]> = {
  P0001: 'CONFLICT',        // append-only table
  P0002: 'DAY_FINALIZED',   // a write on a finalized day
  P0003: 'EMAIL_NOT_ALLOWED',
  P0004: 'VALIDATION_FAILED', // a title whose achievement is not unlocked
};

export function translatePgError(e: unknown): never {
  const code = typeof e === 'object' && e !== null ? (e as { code?: string }).code : undefined;
  const mapped = code ? PG_ERROR_TO_CODE[code] : undefined;
  if (mapped) fail(mapped);
  throw e;
}
