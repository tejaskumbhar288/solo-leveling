// The sync loop. It replays the outbox in order and never retries a command the server
// has already answered: the Idempotency-Key makes a duplicate send a no-op, so an activity
// or a reward can never be created twice (NFR-02, ADR-004).
import type { CommandBody, CommandName, CommandResult } from '@slr/contracts';
import { ApiProblem, OfflineError, send } from '../lib/api';
import type { OutboxItem } from './db';

// Dexie is loaded on demand, so the first screen paints without it (see persister.ts).
const store = () => import('./db');

/** Codes that mean "the user must decide"; retrying would never help. */
const TERMINAL_CODES = new Set([
  'DAY_FINALIZED', 'CONFLICT', 'VALIDATION_FAILED', 'SCALING_REQUIRED',
  'REST_DAY_UNAVAILABLE', 'OUTSIDE_WINDOW', 'NOT_ELIGIBLE', 'COOLING_OFF_ACTIVE',
  'ALREADY_SUBMITTED', 'TRIAL_COOLDOWN', 'ACCOUNT_NOT_EMPTY', 'EMAIL_NOT_ALLOWED',
]);

export interface EnqueueResult<N extends CommandName> {
  id: string;
  /** Present when the command reached the server straight away. */
  result: CommandResult<N> | null;
  queued: boolean;
}

const newId = () =>
  (globalThis.crypto?.randomUUID?.() ?? `${Date.now()}-${Math.random().toString(16).slice(2)}`);

/**
 * Store the command, then try to send it. The returned id is both the row id and the
 * Idempotency-Key, so a retry after a dropped response is deduplicated by the server.
 */
export async function enqueue<N extends CommandName>(
  command: N,
  args: { body: CommandBody<N>; params?: Record<string, string>; id?: string },
): Promise<EnqueueResult<N>> {
  const id = args.id ?? newId();
  const item: OutboxItem = {
    id,
    command,
    params: args.params ?? {},
    body: args.body,
    createdAt: new Date().toISOString(),
    seq: await (await store()).nextSeq(),
    attempts: 0,
    lastError: null,
    state: 'pending',
    blockedCode: null,
  };
  await (await store()).db.outbox.put(item);

  try {
    const result = await deliver(item);
    return { id, result: result as CommandResult<N>, queued: false };
  } catch (e) {
    if (e instanceof OfflineError) return { id, result: null, queued: true };
    throw e;
  }
}

async function deliver(item: OutboxItem): Promise<unknown> {
  try {
    const result = await send(item.command, {
      body: item.body as never,
      params: item.params,
      idempotencyKey: item.id,
    });
    await (await store()).db.outbox.update(item.id, { state: 'sent', lastError: null });
    return result;
  } catch (e) {
    const attempts = item.attempts + 1;
    if (e instanceof ApiProblem && TERMINAL_CODES.has(e.code)) {
      await (await store()).db.outbox.update(item.id, { state: 'blocked', blockedCode: e.code, lastError: e.message, attempts });
      throw e;
    }
    await (await store()).db.outbox.update(item.id, { attempts, lastError: e instanceof Error ? e.message : String(e) });
    throw e;
  }
}

/** Replay everything still pending, oldest first. Stops at the first one that cannot be sent. */
export async function flush(): Promise<{ sent: number; blocked: OutboxItem[] }> {
  const pending = await (await store()).db.outbox.where('state').equals('pending').sortBy('seq');
  let sent = 0;
  const blocked: OutboxItem[] = [];
  for (const item of pending) {
    try {
      await deliver(item);
      sent++;
    } catch (e) {
      if (e instanceof ApiProblem && TERMINAL_CODES.has(e.code)) {
        blocked.push({ ...item, state: 'blocked', blockedCode: e.code });
        continue; // a blocked command must not hold the queue up
      }
      break; // offline or a server error: try again on the next tick
    }
  }
  return { sent, blocked };
}

/** Commands the user still has to deal with, e.g. a log written after its day closed. */
export const blockedItems = async () => (await store()).db.outbox.where('state').equals('blocked').toArray();

/** Keep the outbox small: confirmed commands older than a day are no longer needed. */
export async function pruneSent(olderThanMs = 86_400_000, now = Date.now()): Promise<number> {
  const cutoff = new Date(now - olderThanMs).toISOString();
  const stale = await (await store()).db.outbox.where('state').equals('sent').toArray();
  const ids = stale.filter((i) => i.createdAt < cutoff).map((i) => i.id);
  await (await store()).db.outbox.bulkDelete(ids);
  return ids.length;
}

/** Starts the loop: flush on reconnect and every 30 s while online. */
export function startSync(onChange?: (r: { sent: number; blocked: OutboxItem[] }) => void): () => void {
  let timer: ReturnType<typeof setInterval> | null = null;
  const run = async () => {
    if (typeof navigator !== 'undefined' && navigator.onLine === false) return;
    const r = await flush();
    if (r.sent || r.blocked.length) onChange?.(r);
  };
  const onOnline = () => { void run(); };
  globalThis.addEventListener?.('online', onOnline);
  timer = setInterval(() => { void run(); }, 30_000);
  void run();
  return () => {
    globalThis.removeEventListener?.('online', onOnline);
    if (timer) clearInterval(timer);
  };
}
