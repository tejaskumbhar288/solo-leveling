// Neon's serverless driver, for Cloudflare Workers.
//
// A Worker cannot open a TCP socket, so this speaks Postgres over a WebSocket. The
// interface is pg-compatible, which is why the dialect above does not change.
import { Pool, types } from '@neondatabase/serverless';
import { applyTypeParsers, kyselyFrom, type Db } from './db';

applyTypeParsers(types as never);

export function createEdgeDb(connectionString: string): Db {
  // One connection per isolate, not a pool: a Worker isolate is short-lived and Neon
  // pools on its own side, so a pool here would hold connections open for nothing.
  return kyselyFrom(new Pool({ connectionString, max: 1 }));
}
