import { BASE_PATH } from '@slr/contracts';

// Only VITE_* values reach the browser, and none of them is a secret.
//
// Since sign-in moved to the API's own passphrase endpoint, the browser needs exactly
// one thing: where the API is. No project URL, no anon key, no auth vendor.
const raw = (import.meta.env as Record<string, string | undefined>).VITE_API_BASE?.trim() ?? '';

// `apiBase` is an ORIGIN and nothing more. The client appends BASE_PATH ('/api/v1')
// itself, so a value ending in /api produces /api/api/v1/... — which is exactly the
// mistake that shipped once: sign-in worked (it built its URL differently) while every
// query 404'd, and the screen blamed the network. Fail loudly instead.
if (/\/api(\/v\d+)?\/?$/.test(raw)) {
  throw new Error(
    `VITE_API_BASE is "${raw}", but it must be an origin with no path — the client adds `
    + `${BASE_PATH} itself. Leave it unset for same-origin (how the deployed app runs), `
    + `or set an origin like http://localhost:8787.`,
  );
}

export const env = {
  /**
   * Origin the API is served from, with no path. Empty means same origin, which is how
   * the deployed app runs: Vercel routes /api/* to the API service on the same host, so
   * every preview deployment talks to its own API rather than production's.
   */
  get apiBase() { return raw.replace(/\/$/, ''); },
  get vapidPublicKey() { return (import.meta.env as Record<string, string | undefined>).VITE_VAPID_PUBLIC_KEY ?? null; },
};

/** Guard that fails the build rather than shipping a secret to the browser. */
export function assertNoServerSecrets(e: Record<string, string | undefined> = import.meta.env as Record<string, string | undefined>): void {
  const banned = ['SERVICE_ROLE', 'TICK_SECRET', 'VAPID_PRIVATE', 'R2_SECRET', 'BACKUP_AGE',
    'PASSPHRASE', 'JWT_SECRET', 'DATABASE_URL'];
  for (const key of Object.keys(e)) {
    if (banned.some((b) => key.toUpperCase().includes(b))) {
      throw new Error(`${key} must never be exposed to the frontend`);
    }
  }
}
