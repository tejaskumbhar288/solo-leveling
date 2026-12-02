// Sign-in: one Hunter, one passphrase.
//
// There is no auth vendor behind this, so these are the only checks there are. The
// ones that matter: a wrong passphrase is refused, an UNSET passphrase refuses
// everyone rather than everyone, the token the API mints is one the API accepts, and
// the user id is the same every time so a restored backup still belongs to someone.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../src/app';
import { SESSION_SECONDS, verifyBearer } from '../src/lib/auth';
import { hashPassphrase, userIdFor, verifyPassphrase } from '../src/lib/passphrase';
import type { Db } from '../src/lib/db';
import { ALLOWED_EMAIL, JWT_SECRET, connect, resetDatabase } from './db';

let db: Db;
let hash: string;
const PASSPHRASE = 'nimbus rampart kindle vellum fathom jasper';
const nowMs = Date.parse('2026-12-02T10:15:00Z');

const app = (passphraseHash?: string) => createApp({
  db, jwtSecret: JWT_SECRET, allowedEmail: ALLOWED_EMAIL, audience: 'authenticated',
  tickSecret: 'tick-secret', now: () => nowMs, passphraseHash,
});

// `opts` rather than a defaulted parameter: passing `undefined` explicitly would
// trigger the default and quietly test the configured case instead of the unset one.
const signIn = (passphrase: unknown, opts: { configured?: boolean } = {}) =>
  app(opts.configured === false ? undefined : hash).request('/api/v1/session', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ passphrase }),
  });

beforeAll(async () => {
  resetDatabase();
  db = connect();
  // 1,000 iterations here, not 600,000: the hashing itself is tested separately and
  // this suite signs in a dozen times.
  hash = await hashPassphrase(PASSPHRASE, 1_000);
});
afterAll(async () => { await db.destroy(); });

describe('POST /session', () => {
  it('the right passphrase returns a token the API itself accepts', async () => {
    const res = await signIn(PASSPHRASE);
    expect(res.status).toBe(200);
    const body = await res.json() as { token: string; expiresInSeconds: number };
    expect(body.expiresInSeconds).toBe(SESSION_SECONDS);

    const principal = await verifyBearer(`Bearer ${body.token}`, {
      jwtSecret: JWT_SECRET, allowedEmail: ALLOWED_EMAIL, audience: 'authenticated',
    });
    expect(principal.email).toBe(ALLOWED_EMAIL);
    expect(principal.userId).toBe(await userIdFor(ALLOWED_EMAIL));
  });

  it('creates the account and its defaults on the first sign-in', async () => {
    await signIn(PASSPHRASE);
    const id = await userIdFor(ALLOWED_EMAIL);
    const user = await db.selectFrom('users').selectAll().where('id', '=', id).executeTakeFirst();
    expect(user).toBeDefined();
    // bootstrap_user seeds the versioned configuration too, or the first day cannot resolve.
    const settings = await db.selectFrom('settings_versions').selectAll().where('user_id', '=', id).execute();
    expect(settings.length).toBeGreaterThan(0);
  });

  it('signing in twice does not create a second account', async () => {
    await signIn(PASSPHRASE);
    await signIn(PASSPHRASE);
    const rows = await db.selectFrom('users').selectAll().execute();
    expect(rows).toHaveLength(1);
  });

  it('refuses a wrong passphrase, and says nothing about why', async () => {
    const res = await signIn('not the passphrase');
    expect(res.status).toBe(401);
    const body = await res.json() as { detail: string };
    expect(body.detail).toBe('that is not the passphrase');
  });

  it('refuses a missing or non-string passphrase', async () => {
    for (const bad of [undefined, null, 42, { passphrase: 'x' }, []]) {
      expect((await signIn(bad)).status).toBe(401);
    }
  });

  it('with NO passphrase configured it refuses everyone, not everyone', async () => {
    // A deployment that forgot the secret must be locked, not open.
    expect((await signIn(PASSPHRASE, { configured: false })).status).toBe(401);
    expect((await signIn('', { configured: false })).status).toBe(401);
  });
});

describe('the passphrase hash', () => {
  it('round-trips, and a near miss fails', async () => {
    const h = await hashPassphrase('correct horse battery staple', 1_000);
    expect(await verifyPassphrase('correct horse battery staple', h)).toBe(true);
    expect(await verifyPassphrase('correct horse battery stapl', h)).toBe(false);
    expect(await verifyPassphrase('Correct horse battery staple', h)).toBe(false);
  });

  it('two hashes of the same passphrase differ, so the salt is doing its job', async () => {
    const a = await hashPassphrase('same passphrase', 1_000);
    const b = await hashPassphrase('same passphrase', 1_000);
    expect(a).not.toBe(b);
    expect(await verifyPassphrase('same passphrase', a)).toBe(true);
    expect(await verifyPassphrase('same passphrase', b)).toBe(true);
  });

  it('a malformed hash accepts nothing', async () => {
    for (const bad of ['', 'nonsense', 'pbkdf2$$$', 'pbkdf2$0$c2FsdA==$aGFzaA==', 'bcrypt$1$a$b']) {
      expect(await verifyPassphrase('anything', bad)).toBe(false);
      expect(await verifyPassphrase('', bad)).toBe(false);
    }
  });

  it('defaults to 600,000 iterations, so guessing stays expensive', async () => {
    expect((await hashPassphrase('x')).split('$')[1]).toBe('600000');
  });
});

describe('userIdFor', () => {
  it('is stable, so a restored backup still belongs to someone', async () => {
    const a = await userIdFor('hunter@example.com');
    expect(a).toBe(await userIdFor('  HUNTER@Example.com  '));
    expect(a).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-5[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
  });

  it('is different for a different address', async () => {
    expect(await userIdFor('a@example.com')).not.toBe(await userIdFor('b@example.com'));
  });
});
