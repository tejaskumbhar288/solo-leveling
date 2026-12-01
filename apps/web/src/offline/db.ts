// The offline outbox (Dexie, ADR-003). A write is stored locally BEFORE it is sent, so a save
// feels instant and survives a reload; the server deduplicates by the same UUID (NFR-02).
import Dexie, { type Table } from 'dexie';
import type { CommandName } from '@slr/contracts';

export interface OutboxItem {
  /** The client UUID. It is also the Idempotency-Key, so a replay can never credit twice. */
  id: string;
  command: CommandName;
  params: Record<string, string>;
  body: unknown;
  createdAt: string;
  /** Commands are replayed in creation order. */
  seq: number;
  attempts: number;
  lastError: string | null;
  /** 'pending' is unsent, 'sent' is confirmed, 'blocked' needs the user (e.g. DAY_FINALIZED). */
  state: 'pending' | 'sent' | 'blocked';
  blockedCode: string | null;
}

/** Read models cached so the Quest Board opens instantly offline (NFR-03). */
export interface CacheItem { key: string; data: unknown; storedAt: string }

export class SlrDb extends Dexie {
  outbox!: Table<OutboxItem, string>;
  cache!: Table<CacheItem, string>;

  constructor(name = 'slr') {
    super(name);
    this.version(1).stores({
      outbox: 'id, seq, state, createdAt',
      cache: 'key, storedAt',
    });
  }
}

export const db = new SlrDb();

let seq = 0;
/** Monotonic within a session; the stored seq keeps order across reloads. */
export async function nextSeq(): Promise<number> {
  if (seq === 0) {
    const last = await db.outbox.orderBy('seq').last();
    seq = last?.seq ?? 0;
  }
  return ++seq;
}

export function resetSeqForTests(): void { seq = 0; }
