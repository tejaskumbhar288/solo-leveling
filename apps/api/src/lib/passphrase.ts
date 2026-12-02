// Sign-in for a System with one Hunter.
//
// There is one account, so there is one passphrase. No email round-trip, no auth
// vendor, no token table: the API checks the passphrase against a hash held in an
// environment variable and signs a token itself.
//
// The hash is PBKDF2-SHA256 rather than a bare digest, because the only defence a
// public URL has against someone guessing is that each guess is expensive. 600,000
// iterations is OWASP's 2023 floor for PBKDF2-SHA256 and costs about a quarter of a
// second — unnoticeable once a year, ruinous a billion times.
//
// WebCrypto only, so the same code runs on Node, Deno and Cloudflare Workers.

const ITERATIONS = 600_000;

const b64 = {
  encode: (b: Uint8Array) => btoa(String.fromCharCode(...b)),
  decode: (s: string) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0)),
};

async function derive(passphrase: string, salt: Uint8Array, iterations: number): Promise<Uint8Array> {
  const key = await crypto.subtle.importKey(
    'raw', new TextEncoder().encode(passphrase) as BufferSource, 'PBKDF2', false, ['deriveBits'],
  );
  const bits = await crypto.subtle.deriveBits(
    { name: 'PBKDF2', hash: 'SHA-256', salt: salt as BufferSource, iterations }, key, 256,
  );
  return new Uint8Array(bits);
}

/** `pbkdf2$<iterations>$<salt>$<hash>`, all base64. Safe to put in an env var. */
export async function hashPassphrase(passphrase: string, iterations = ITERATIONS): Promise<string> {
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const hash = await derive(passphrase, salt, iterations);
  return `pbkdf2$${iterations}$${b64.encode(salt)}$${b64.encode(hash)}`;
}

/** Constant-time comparison: a timing difference would leak the hash a byte at a time. */
const sameBytes = (a: Uint8Array, b: Uint8Array): boolean => {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a[i]! ^ b[i]!;
  return diff === 0;
};

export async function verifyPassphrase(passphrase: string, stored: string): Promise<boolean> {
  const [scheme, iterations, salt, hash] = stored.split('$');
  // A malformed or empty hash must refuse everything rather than accept anything.
  if (scheme !== 'pbkdf2' || !iterations || !salt || !hash) return false;
  const n = Number(iterations);
  if (!Number.isInteger(n) || n < 1) return false;
  try {
    return sameBytes(await derive(passphrase, b64.decode(salt), n), b64.decode(hash));
  } catch {
    return false;
  }
}

/**
 * The single Hunter's id, derived from their address rather than stored.
 *
 * Deterministic on purpose: rebuild the database from a backup, or move it to another
 * provider, and the same address produces the same id, so every row still belongs to
 * someone. A random id would have to be kept somewhere, and that somewhere would
 * become a thing that can be lost.
 */
export async function userIdFor(email: string): Promise<string> {
  const digest = new Uint8Array(
    await crypto.subtle.digest('SHA-256', new TextEncoder().encode(email.trim().toLowerCase()) as BufferSource),
  );
  const b = digest.slice(0, 16);
  b[6] = (b[6]! & 0x0f) | 0x50; // version 5
  b[8] = (b[8]! & 0x3f) | 0x80; // RFC 4122 variant
  const hex = [...b].map((x) => x.toString(16).padStart(2, '0')).join('');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}
