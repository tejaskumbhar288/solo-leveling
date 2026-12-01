// Activity log commands (Stage 5 section 8). A log is the only thing the user creates;
// a quest tier is a view over logs and is never written.
import { localDayOf } from '@slr/engine';
import type { LocalDay } from '@slr/engine';
import type { CreateLog, UpdateLog } from '@slr/contracts';
import type { Db } from '../lib/db';
import { fail } from '../lib/idempotency';
import { resolveConfig } from './config';

/** Which day an instant belongs to, under the timezone and reset time in force. */
export async function dayOfInstant(db: Db, userId: string, occurredAt: string): Promise<LocalDay> {
  const ms = Date.parse(occurredAt);
  // Resolve against the wall-clock date first; the reset only ever shifts it by one day.
  const roughDay = new Date(ms).toISOString().slice(0, 10);
  const cfg = await resolveConfig(db, userId, roughDay);
  return localDayOf(ms, cfg.day.tz, cfg.day.resetTime);
}

async function assertDayOpen(db: Db, userId: string, day: LocalDay): Promise<void> {
  const row = await db
    .selectFrom('days').select('status')
    .where('user_id', '=', userId).where('day', '=', day)
    .executeTakeFirst();
  if (!row) fail('NOT_FOUND', `day ${day} has not been opened`);
  if (row!.status === 'finalized') {
    fail('DAY_FINALIZED', `${day} has finalized. It can no longer be edited; a trading incident can still be reported for it.`);
  }
}

const CATEGORY: Record<string, string> = {
  workout: 'STR', recovery: 'STR', strength_assessment: 'STR',
  new_word: 'COM', word_review: 'COM', grammar: 'COM', rewrite: 'COM', writing: 'COM',
  problem: 'INT', aptitude: 'ANA', study: 'DIS',
};

export async function createLog(db: Db, userId: string, cmd: CreateLog, clientUpdatedAt: string): Promise<LocalDay> {
  const day = await dayOfInstant(db, userId, cmd.occurredAt);
  await assertDayOpen(db, userId, day);

  const category = CATEGORY[cmd.payload.kind];
  if (!category) fail('VALIDATION_FAILED', `unknown log kind ${cmd.payload.kind}`);
  const cat = category as string;

  const existing = await db
    .selectFrom('activity_logs').select(['client_updated_at', 'data'])
    .where('id', '=', cmd.id)
    .executeTakeFirst();

  if (existing) {
    // Same id sent again: the outbox is replaying. Last write wins by client_updated_at,
    // and the losing version is kept (Stage 5 section 8).
    if (existing.client_updated_at.getTime() >= Date.parse(clientUpdatedAt)) return day;
    await db.insertInto('activity_log_revisions')
      .values({ log_id: cmd.id, user_id: userId, before: JSON.stringify(existing.data) as never })
      .execute();
    await db.updateTable('activity_logs')
      .set({
        data: JSON.stringify(cmd.payload) as never,
        occurred_at: new Date(cmd.occurredAt),
        client_updated_at: new Date(clientUpdatedAt),
        deleted_at: null,
      })
      .where('id', '=', cmd.id)
      .execute();
    return day;
  }

  await db.insertInto('activity_logs').values({
    id: cmd.id, user_id: userId, day, category: cat, kind: cmd.payload.kind,
    data: JSON.stringify(cmd.payload) as never,
    occurred_at: new Date(cmd.occurredAt),
    client_updated_at: new Date(clientUpdatedAt),
  }).execute();

  // A new word enters the Leitner schedule at box 1, reviewed the next day.
  if (cmd.payload.kind === 'new_word') {
    await db.insertInto('vocab_words').values({
      id: cmd.id, user_id: userId,
      word: cmd.payload.word, meaning: cmd.payload.meaning, usage: cmd.payload.usage,
      added_day: day, leitner_box: 1, next_review_day: shift(day, 1),
    }).onConflict((oc) => oc.columns(['user_id', 'word']).doNothing()).execute();
  }

  if (cmd.payload.kind === 'strength_assessment') {
    // The first assessment ever IS the baseline; later ones measure against it.
    await db.insertInto('strength_baselines').values({
      user_id: userId,
      pushups: cmd.payload.pushups, plank_seconds: cmd.payload.plankSeconds,
      squats: cmd.payload.squats, run_2km_seconds: cmd.payload.run2kmSeconds,
    }).onConflict((oc) => oc.column('user_id').doNothing()).execute();
  }

  await db.insertInto('audit_log').values({
    user_id: userId, actor: 'user', action: 'create_log', entity: 'activity_logs',
    entity_id: cmd.id, after: JSON.stringify(cmd.payload) as never,
  }).execute();

  return day;
}

export async function updateLog(db: Db, userId: string, id: string, cmd: UpdateLog, clientUpdatedAt: string): Promise<LocalDay> {
  const row = await db
    .selectFrom('activity_logs').select(['day', 'data', 'client_updated_at', 'kind'])
    .where('id', '=', id).where('user_id', '=', userId)
    .executeTakeFirst();
  if (!row) fail('NOT_FOUND', 'no such log');
  await assertDayOpen(db, userId, row!.day);

  // An edit that changes the day must leave the old day open too, or the move would
  // silently rewrite a finalized day.
  const day = cmd.occurredAt ? await dayOfInstant(db, userId, cmd.occurredAt) : row!.day;
  if (day !== row!.day) await assertDayOpen(db, userId, day);

  if (row!.client_updated_at.getTime() > Date.parse(clientUpdatedAt)) {
    // A stale offline edit arriving after a newer one: keep the newer, record the loser.
    await db.insertInto('activity_log_revisions')
      .values({ log_id: id, user_id: userId, before: JSON.stringify(cmd.payload) as never })
      .execute();
    return row!.day;
  }

  await db.insertInto('activity_log_revisions')
    .values({ log_id: id, user_id: userId, before: JSON.stringify(row!.data) as never })
    .execute();
  await db.updateTable('activity_logs')
    .set({
      data: JSON.stringify(cmd.payload) as never,
      kind: cmd.payload.kind,
      category: CATEGORY[cmd.payload.kind]!,
      day,
      ...(cmd.occurredAt ? { occurred_at: new Date(cmd.occurredAt) } : {}),
      client_updated_at: new Date(clientUpdatedAt),
    })
    .where('id', '=', id)
    .execute();

  await db.insertInto('audit_log').values({
    user_id: userId, actor: 'user', action: 'update_log', entity: 'activity_logs',
    entity_id: id, before: JSON.stringify(row!.data) as never, after: JSON.stringify(cmd.payload) as never,
  }).execute();
  return day;
}

/** A delete is a soft delete: the row stays so history can be rebuilt. */
export async function deleteLog(db: Db, userId: string, id: string, at: string): Promise<LocalDay> {
  const row = await db
    .selectFrom('activity_logs').select(['day', 'data', 'deleted_at'])
    .where('id', '=', id).where('user_id', '=', userId)
    .executeTakeFirst();
  if (!row) fail('NOT_FOUND', 'no such log');
  await assertDayOpen(db, userId, row!.day);
  if (row!.deleted_at) return row!.day;   // already gone: a replayed delete is a no-op

  await db.insertInto('activity_log_revisions')
    .values({ log_id: id, user_id: userId, before: JSON.stringify(row!.data) as never })
    .execute();
  await db.updateTable('activity_logs')
    .set({ deleted_at: new Date(at), client_updated_at: new Date(at) })
    .where('id', '=', id)
    .execute();
  await db.insertInto('audit_log').values({
    user_id: userId, actor: 'user', action: 'delete_log', entity: 'activity_logs',
    entity_id: id, before: JSON.stringify(row!.data) as never,
  }).execute();
  return row!.day;
}

/**
 * Declare the floating rest day (PRD 6.3): one a week, and only before the day's first
 * log, so a rest day can never be used to erase work already done.
 */
export async function declareRest(db: Db, userId: string, day: LocalDay): Promise<void> {
  const row = await db
    .selectFrom('days').select(['status', 'is_rest'])
    .where('user_id', '=', userId).where('day', '=', day)
    .executeTakeFirst();
  if (!row) fail('NOT_FOUND', `day ${day} has not been opened`);
  if (row!.status === 'finalized') fail('DAY_FINALIZED');
  if (row!.is_rest) return;   // a replayed declaration is a no-op

  const logged = await db
    .selectFrom('activity_logs').select('id')
    .where('user_id', '=', userId).where('day', '=', day).where('deleted_at', 'is', null)
    .limit(1).executeTakeFirst();
  if (logged) fail('REST_DAY_UNAVAILABLE', 'you have already logged something today, so this day cannot become a rest day');

  const wd = new Date(Date.UTC(+day.slice(0, 4), +day.slice(5, 7) - 1, +day.slice(8, 10))).getUTCDay();
  const iso = wd === 0 ? 7 : wd;
  const used = await db
    .selectFrom('days').select('day')
    .where('user_id', '=', userId).where('is_rest', '=', true)
    .where('day', '>=', shift(day, 1 - iso)).where('day', '<=', shift(day, 7 - iso))
    .execute();
  if (used.length >= 1) fail('REST_DAY_UNAVAILABLE', 'you have already used this week’s rest day');

  await db.updateTable('days')
    .set({ is_rest: true, day_type: 'rest' })
    .where('user_id', '=', userId).where('day', '=', day)
    .execute();
  await db.insertInto('audit_log').values({
    user_id: userId, actor: 'user', action: 'declare_rest', entity: 'days', entity_id: day,
  }).execute();
}

const shift = (day: LocalDay, n: number): LocalDay =>
  new Date(Date.UTC(+day.slice(0, 4), +day.slice(5, 7) - 1, +day.slice(8, 10)) + n * 86_400_000)
    .toISOString().slice(0, 10);
