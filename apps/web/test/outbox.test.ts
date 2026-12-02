// NFR-02 / ADR-004: offline sync must never create an activity or a reward twice.
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { CommandBody } from '@slr/contracts';
import { ApiProblem, OfflineError } from '../src/lib/api';
import { db, resetSeqForTests } from '../src/offline/db';
import { blockedItems, enqueue, flush, pruneSent } from '../src/offline/outbox';

const sent: { command: string; idempotencyKey: string; body: unknown }[] = [];
let behaviour: (n: number) => unknown = () => ({ ok: true });

vi.mock('../src/lib/api', async () => {
  const actual = await vi.importActual<typeof import('../src/lib/api')>('../src/lib/api');
  return {
    ...actual,
    send: vi.fn(async (command: string, args: { body: unknown; idempotencyKey: string }) => {
      sent.push({ command, idempotencyKey: args.idempotencyKey, body: args.body });
      const r = behaviour(sent.length);
      if (r instanceof Error) throw r;
      return r;
    }),
  };
});

const log = (id: string): CommandBody<'createLog'> => ({
  id,
  occurredAt: '2026-12-01T12:00:00.000Z',
  payload: { kind: 'workout', category: 'STR', activity: 'planned', minutes: 48, intensity: 'moderate' },
});
const logBody = log('00000000-0000-4000-8000-000000000001');

beforeEach(async () => {
  sent.length = 0;
  behaviour = () => ({ ok: true });
  resetSeqForTests();
  await db.outbox.clear();
  await db.cache.clear();
});

describe('the outbox', () => {
  it('stores the command before sending it, so a crash mid-send loses nothing', async () => {
    behaviour = () => new OfflineError();
    const { id, queued } = await enqueue('createLog', { body: logBody });
    expect(queued).toBe(true);
    const row = await db.outbox.get(id);
    expect(row).toMatchObject({ state: 'pending', command: 'createLog' });
  });

  it('uses one UUID as both the row id and the Idempotency-Key', async () => {
    const { id } = await enqueue('createLog', { body: logBody });
    expect(sent[0]?.idempotencyKey).toBe(id);
  });

  it('a retry after a dropped response reuses the same key, so the server deduplicates it', async () => {
    let first = true;
    behaviour = () => {
      if (first) { first = false; return new OfflineError(); }
      return { ok: true };
    };
    const { id, queued } = await enqueue('createLog', { body: logBody });
    expect(queued).toBe(true);

    const r = await flush();
    expect(r.sent).toBe(1);
    expect(sent).toHaveLength(2);
    expect(sent[0]?.idempotencyKey).toBe(id);
    expect(sent[1]?.idempotencyKey).toBe(id);   // the SAME key: never a second activity
  });

  it('a confirmed command is never sent again by a later flush', async () => {
    await enqueue('createLog', { body: logBody });
    expect(sent).toHaveLength(1);
    await flush();
    await flush();
    expect(sent).toHaveLength(1);
  });

  it('replays queued commands in creation order', async () => {
    behaviour = () => new OfflineError();
    await enqueue('createLog', { body: log('00000000-0000-4000-8000-00000000000a') });
    await enqueue('createLog', { body: log('00000000-0000-4000-8000-00000000000b') });
    await enqueue('createLog', { body: log('00000000-0000-4000-8000-00000000000c') });
    sent.length = 0;

    behaviour = () => ({ ok: true });
    await flush();
    expect(sent.map((s) => (s.body as { id: string }).id)).toEqual([
      '00000000-0000-4000-8000-00000000000a',
      '00000000-0000-4000-8000-00000000000b',
      '00000000-0000-4000-8000-00000000000c',
    ]);
  });

  it('DAY_FINALIZED blocks that command for the user instead of retrying it forever', async () => {
    behaviour = () => new ApiProblem(
      { type: 'about:blank', title: 'That day has finalized', status: 409, code: 'DAY_FINALIZED' }, 409);
    await expect(enqueue('createLog', { body: logBody })).rejects.toThrow(ApiProblem);

    const blocked = await blockedItems();
    expect(blocked).toHaveLength(1);
    expect(blocked[0]?.blockedCode).toBe('DAY_FINALIZED');

    sent.length = 0;
    await flush();
    expect(sent).toHaveLength(0);   // a blocked command is never retried silently
  });

  it('a blocked command does not hold the rest of the queue up', async () => {
    behaviour = () => new OfflineError();
    await enqueue('createLog', { body: log('00000000-0000-4000-8000-00000000000a') });
    await enqueue('createLog', { body: log('00000000-0000-4000-8000-00000000000b') });
    sent.length = 0;

    behaviour = (n) => (n === 1
      ? new ApiProblem({ type: 'about:blank', title: 'x', status: 409, code: 'DAY_FINALIZED' }, 409)
      : { ok: true });
    const r = await flush();
    expect(r.blocked).toHaveLength(1);
    expect(r.sent).toBe(1);
  });

  it('a server error keeps the command pending and stops the queue, preserving order', async () => {
    behaviour = () => new ApiProblem({ type: 'about:blank', title: 'x', status: 500, code: 'INTERNAL' }, 500);
    await expect(enqueue('createLog', { body: logBody })).rejects.toThrow();
    const row = await db.outbox.toArray();
    expect(row[0]).toMatchObject({ state: 'pending', attempts: 1 });
  });

  it('prunes confirmed commands older than a day and keeps pending ones', async () => {
    await enqueue('createLog', { body: logBody });
    behaviour = () => new OfflineError();
    await enqueue('createLog', { body: log('00000000-0000-4000-8000-00000000000b') });

    // The rows carry the REAL clock's createdAt, so the cutoff is taken relative to it.
    // A fixed date here would pass on the day it was written and fail the next morning.
    const removed = await pruneSent(86_400_000, Date.now() + 2 * 86_400_000);
    expect(removed).toBe(1);
    const left = await db.outbox.toArray();
    expect(left).toHaveLength(1);
    expect(left[0]?.state).toBe('pending');
  });
});
