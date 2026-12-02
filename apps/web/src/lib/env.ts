import { BASE_PATH } from '@slr/contracts';

// Only VITE_* values reach the browser, and none of them is a secret.
//
// Since sign-in moved to the API's own passphrase endpoint, the browser needs exactly
// one thing: where the API is. No project URL, no anon key, no auth vendor.
const raw = (import.meta.env as Record<string, string | undefined>).VITE_API_BASE?.trim() ?? '';

// `apiBase` is an ORIGIN and nothing more: the client appends BASE_PATH ('/api/v1')
// itself, so a value ending in /api produces /api/api/v1/... That shipped once —
// sign-in worked (it built its URL differently) while every query 404'd, and the
// screen blamed the network.
//
// Strip it rather than throw. A path here is never meaningful, so removing it is
// always the right reading, and a white screen helps nobody who has the value wrong
// in a dashboard they have to go and edit. The warning says what to clean up.
const stripped = raw.replace(/\/api(\/v\d+)?\/?$/, '');
if (stripped !== raw) {
  console.warn(
    `VITE_API_BASE is "${raw}", but it must be an origin with no path — the client adds `
    + `${BASE_PATH} itself. Using "${stripped}". Unset it for same origin.`,
  );
}

export const env = {
  /**
   * Origin the API is served from, with no path. Empty means same origin, which is how
   * the deployed app runs: Vercel routes /api/* to the API service on the same host, so
   * every preview deployment talks to its own API rather than production's.
   */
  get apiBase() { return stripped.replace(/\/$/, ''); },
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
