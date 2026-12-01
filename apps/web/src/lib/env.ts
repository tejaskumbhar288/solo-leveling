// Only VITE_* values reach the browser. The service-role key is never one of them.
const read = (key: string): string => {
  const v = (import.meta.env as Record<string, string | undefined>)[key];
  if (!v) throw new Error(`${key} is not set; copy .env.example to .env.local and fill it in`);
  return v;
};

export const env = {
  get supabaseUrl() { return read('VITE_SUPABASE_URL'); },
  get supabaseAnonKey() { return read('VITE_SUPABASE_ANON_KEY'); },
  get vapidPublicKey() { return (import.meta.env as Record<string, string | undefined>).VITE_VAPID_PUBLIC_KEY ?? null; },
  /** Where the Hono app is served from. Defaults to the Supabase edge function. */
  get apiBase() {
    const explicit = (import.meta.env as Record<string, string | undefined>).VITE_API_BASE;
    return explicit ?? `${read('VITE_SUPABASE_URL')}/functions/v1/api`;
  },
};

/** Guard that fails the build rather than shipping a secret to the browser. */
export function assertNoServerSecrets(e: Record<string, string | undefined> = import.meta.env as Record<string, string | undefined>): void {
  const banned = ['SERVICE_ROLE', 'TICK_SECRET', 'VAPID_PRIVATE', 'R2_SECRET', 'BACKUP_AGE'];
  for (const key of Object.keys(e)) {
    if (banned.some((b) => key.toUpperCase().includes(b))) {
      throw new Error(`${key} must never be exposed to the frontend`);
    }
  }
}
