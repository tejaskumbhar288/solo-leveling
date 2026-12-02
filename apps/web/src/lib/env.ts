// Only VITE_* values reach the browser, and none of them is a secret.
//
// Since sign-in moved to the API's own passphrase endpoint, the browser needs exactly
// one thing: where the API is. No project URL, no anon key, no auth vendor.
const read = (key: string): string => {
  const v = (import.meta.env as Record<string, string | undefined>)[key];
  if (!v) throw new Error(`${key} is not set; copy .env.example to .env.local and fill it in`);
  return v;
};

export const env = {
  /** Where the Hono app is served from, e.g. https://slr-api.<you>.workers.dev/api */
  get apiBase() { return read('VITE_API_BASE'); },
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
