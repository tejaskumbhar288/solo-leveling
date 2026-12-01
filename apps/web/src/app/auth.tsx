// Magic-link sign-in for one allowed address (Stage 5 section 11).
//
// Only Supabase AUTH is used, not the full supabase-js client: the API is a Hono app, and
// realtime and storage are disabled in supabase/config.toml. Importing auth-js alone keeps
// PostgREST, realtime and storage out of the bundle (about 45 KB gzipped).
import { AuthClient, type Session } from '@supabase/auth-js';
import { createContext, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { setAuthTokenSource } from '../lib/api';
import { env } from '../lib/env';

// auth-js exports AuthClient as a value alias of GoTrueClient, so the instance type
// has to be taken from it rather than used directly.
type Auth = InstanceType<typeof AuthClient>;

let client: Auth | null = null;
export function auth(): Auth {
  client ??= new AuthClient({
    url: `${env.supabaseUrl}/auth/v1`,
    headers: { apikey: env.supabaseAnonKey, Authorization: `Bearer ${env.supabaseAnonKey}` },
    storageKey: 'slr-auth',
    persistSession: true,
    autoRefreshToken: true,
    detectSessionInUrl: true,
    flowType: 'pkce',
  });
  return client;
}

interface AuthState {
  session: Session | null;
  loading: boolean;
  signIn: (email: string) => Promise<{ sent: boolean; error: string | null }>;
  signOut: () => Promise<void>;
}

const AuthContext = createContext<AuthState | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [session, setSession] = useState<Session | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    const a = auth();
    // The API client asks for a fresh token per request; auth-js refreshes it in the background.
    setAuthTokenSource(async () => {
      const { data } = await a.getSession();
      return data.session?.access_token ?? null;
    });
    void a.getSession().then(({ data }) => {
      setSession(data.session);
      setLoading(false);
    });
    const { data: sub } = a.onAuthStateChange((_e, s) => setSession(s));
    return () => sub.subscription.unsubscribe();
  }, []);

  const value = useMemo<AuthState>(() => ({
    session,
    loading,
    async signIn(email) {
      // Sign-ups are off and the address is on an allowlist, so an unknown address is refused
      // by Supabase and again by the API. The message is the same either way, so nothing here
      // reveals which address is the allowed one.
      const { error } = await auth().signInWithOtp({
        email,
        options: { shouldCreateUser: false, emailRedirectTo: globalThis.location?.origin },
      });
      return { sent: !error, error: error?.message ?? null };
    },
    async signOut() { await auth().signOut(); },
  }), [session, loading]);

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthState {
  const v = useContext(AuthContext);
  if (!v) throw new Error('useAuth must be used inside AuthProvider');
  return v;
}
