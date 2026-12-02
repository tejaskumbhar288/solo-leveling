// Sign-in for a System with one Hunter.
//
// No auth vendor. You type the passphrase, the API checks it and signs a token, and
// the token lives in localStorage until it expires or you sign out. That is the whole
// of it — which is why there is no refresh loop, no PKCE round-trip and no 45 KB of
// client library in the bundle.
import { createContext, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { setAuthTokenSource } from '../lib/api';
import { BASE_PATH } from '@slr/contracts';
import { env } from '../lib/env';

const KEY = 'slr-session';

interface Stored { token: string; expiresAt: number }

/** A token with a week left is treated as expired, so it is never renewed mid-log. */
const RENEW_WITHIN_MS = 7 * 24 * 3600_000;

function read(): Stored | null {
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return null;
    const s = JSON.parse(raw) as Partial<Stored>;
    if (typeof s.token !== 'string' || typeof s.expiresAt !== 'number') return null;
    return s.expiresAt - Date.now() > RENEW_WITHIN_MS ? s as Stored : null;
  } catch {
    return null;
  }
}

interface AuthState {
  session: Stored | null;
  loading: boolean;
  signIn: (passphrase: string) => Promise<{ ok: boolean; error: string | null }>;
  signOut: () => void;
}

const AuthContext = createContext<AuthState | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [session, setSession] = useState<Stored | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    // The API client asks for the token per request rather than being handed one, so
    // signing out takes effect on the very next call.
    setAuthTokenSource(async () => read()?.token ?? null);
    setSession(read());
    setLoading(false);
  }, []);

  const value = useMemo<AuthState>(() => ({
    session,
    loading,
    async signIn(passphrase) {
      try {
        const res = await fetch(`${env.apiBase}${BASE_PATH}/session`, {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ passphrase }),
        });
        if (!res.ok) {
          // The API gives one answer for every wrong input, and so does this.
          return { ok: false, error: 'That is not the passphrase.' };
        }
        const body = await res.json() as { token: string; expiresInSeconds: number };
        const stored: Stored = { token: body.token, expiresAt: Date.now() + body.expiresInSeconds * 1000 };
        localStorage.setItem(KEY, JSON.stringify(stored));
        setSession(stored);
        return { ok: true, error: null };
      } catch {
        return { ok: false, error: 'The System could not be reached.' };
      }
    },
    signOut() {
      localStorage.removeItem(KEY);
      setSession(null);
    },
  }), [session, loading]);

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthState {
  const v = useContext(AuthContext);
  if (!v) throw new Error('useAuth must be used inside AuthProvider');
  return v;
}
