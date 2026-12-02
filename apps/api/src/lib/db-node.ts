// node-postgres, for the tests, the scripts and anything outside a Worker.
import pg from 'pg';
import { applyTypeParsers, kyselyFrom, type Db } from './db';

applyTypeParsers(pg.types as never);

export function createDb(connectionString: string, max = 5): Db {
  return kyselyFrom(new pg.Pool({ connectionString, max }));
}
