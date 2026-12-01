// Persists the TanStack Query cache into Dexie, so the Quest Board opens instantly offline.
//
// Dexie is imported dynamically: it is not needed to paint the first screen, so keeping it
// out of the entry chunk saves about 33 KB gzipped on the first route (NFR-03 budget).
import type { PersistedClient, Persister } from '@tanstack/react-query-persist-client';

const KEY = 'react-query';

export const dexiePersister: Persister = {
  async persistClient(client: PersistedClient) {
    const { db } = await import('./db');
    await db.cache.put({ key: KEY, data: client, storedAt: new Date().toISOString() });
  },
  async restoreClient() {
    const { db } = await import('./db');
    const row = await db.cache.get(KEY);
    return (row?.data as PersistedClient | undefined) ?? undefined;
  },
  async removeClient() {
    const { db } = await import('./db');
    await db.cache.delete(KEY);
  },
};
