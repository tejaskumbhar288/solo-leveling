// JWT verification and the one-address allowlist (Stage 5 section 11, NFR-09).
//
// user_id comes from the VERIFIED token only, never from the request body or a header, so
// no request can act as another account even if one existed.
import { jwtVerify, type JWTPayload } from 'jose';
import { problem } from '@slr/contracts';
import { HTTPException } from 'hono/http-exception';

export interface Principal { userId: string; email: string }

export interface AuthConfig {
  /** Supabase signs project JWTs with this HS256 secret. */
  jwtSecret: string;
  /** The single address allowed to sign in. Compared case-insensitively. */
  allowedEmail: string;
  /** Supabase sets aud = 'authenticated' for a signed-in user. */
  audience?: string;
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
