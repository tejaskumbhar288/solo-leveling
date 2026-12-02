// JWT verification and the one-address allowlist (Stage 5 section 11, NFR-09).
//
// user_id comes from the VERIFIED token only, never from the request body or a header, so
// no request can act as another account even if one existed.
import { SignJWT, jwtVerify, type JWTPayload } from 'jose';
import { problem } from '@slr/contracts';
import { HTTPException } from 'hono/http-exception';

export interface Principal { userId: string; email: string }

export interface AuthConfig {
  /** The HS256 secret this API signs and verifies its own tokens with. */
  jwtSecret: string;
  /** The single address allowed to sign in. Compared case-insensitively. */
  allowedEmail: string;
  /** Kept at 'authenticated' so tokens minted under Supabase Auth still verify. */
  audience?: string;
  /**
   * `pbkdf2$…` from `pnpm passphrase`. Absent means sign-in is off, which is the right
   * default: a deployment that forgot to set it must refuse everyone, not everyone.
   */
  passphraseHash?: string;
}

/**
 * A year. This is one person's phone, and the cost of a short token is being thrown
 * out mid-log on a bad connection — the thing the whole offline design exists to
 * avoid. Signing out, or changing the passphrase and the secret, ends it early.
 */
export const SESSION_SECONDS = 365 * 24 * 60 * 60;

/** Mint a session token. The API is its own issuer now; there is no auth vendor. */
export async function issueToken(cfg: AuthConfig, userId: string, nowMs: number): Promise<string> {
  return new SignJWT({ email: cfg.allowedEmail })
    .setProtectedHeader({ alg: 'HS256' })
    .setSubject(userId)
    .setAudience(cfg.audience ?? 'authenticated')
    .setIssuedAt(Math.floor(nowMs / 1000))
    .setExpirationTime(Math.floor(nowMs / 1000) + SESSION_SECONDS)
    .sign(new TextEncoder().encode(cfg.jwtSecret));
}

const fail = (code: Parameters<typeof problem>[0], detail?: string): never => {
  const p = problem(code, detail);
  throw new HTTPException(p.status as 401 | 403, {
    res: new Response(JSON.stringify(p), {
      status: p.status,
      headers: { 'content-type': 'application/problem+json' },
    }),
  });
};

export async function verifyBearer(authorization: string | undefined, cfg: AuthConfig): Promise<Principal> {
  const token = authorization?.replace(/^Bearer\s+/i, '').trim();
  if (!token) fail('UNAUTHORIZED', 'no bearer token');

  let claims: JWTPayload;
  try {
    const { payload } = await jwtVerify(token!, new TextEncoder().encode(cfg.jwtSecret), {
      algorithms: ['HS256'],
      ...(cfg.audience ? { audience: cfg.audience } : {}),
    });
    claims = payload;
  } catch {
    // Expired, wrong signature, wrong audience: all the same answer, so nothing here
    // tells an attacker which part was wrong.
    return fail('UNAUTHORIZED', 'the session has expired or is not valid');
  }

  const userId = typeof claims.sub === 'string' ? claims.sub : '';
  const email = typeof claims.email === 'string' ? claims.email : '';
  if (!userId) return fail('UNAUTHORIZED', 'the token carries no subject');

  // The allowlist is checked on EVERY request, not only at sign-in: a token minted before
  // the address was removed must stop working immediately.
  if (!email || email.toLowerCase() !== cfg.allowedEmail.toLowerCase()) {
    return fail('EMAIL_NOT_ALLOWED', 'this System has one Hunter');
  }
  return { userId, email };
}

/**
 * The internal tick secret. `/internal/tick` is never reachable with a user token, and a
 * user token is never accepted here, so the two paths cannot be confused.
 */
export function verifyTickSecret(header: string | undefined, expected: string): void {
  if (!expected) fail('UNAUTHORIZED', 'the tick secret is not configured');
  const given = header ?? '';
  // Constant-time compare, so a wrong secret cannot be guessed byte by byte.
  if (given.length !== expected.length) fail('UNAUTHORIZED', 'bad tick secret');
  let diff = 0;
  for (let i = 0; i < expected.length; i++) diff |= given.charCodeAt(i) ^ expected.charCodeAt(i);
  if (diff !== 0) fail('UNAUTHORIZED', 'bad tick secret');
}
