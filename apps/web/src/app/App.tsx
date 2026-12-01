// Providers and the shell. Server state is the only source of credited values; it is
// persisted to IndexedDB so the app opens instantly offline (Stage 5 section 3, NFR-03).
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { PersistQueryClientProvider } from '@tanstack/react-query-persist-client';
import { RouterProvider } from '@tanstack/react-router';
import { useEffect, useState } from 'react';
import { AuthProvider, useAuth } from './auth';
import { SignIn } from './SignIn';
import { router } from './router';
import { dexiePersister } from '../offline/persister';
import { startSync } from '../offline/outbox';
import '../tokens.css';

export const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      // The server is the authority; a failed query must never look like a zero.
      retry: 2,
      staleTime: 60_000,
      gcTime: 7 * 24 * 3600_000,
      refetchOnWindowFocus: true,
    },
  },
});

function Shell() {
  const { session, loading } = useAuth();
  const [, setSynced] = useState(0);

  useEffect(() => {
    if (!session) return;
    return startSync(() => {
      setSynced((n) => n + 1);
      void queryClient.invalidateQueries();
    });
  }, [session]);

  if (loading) return <div className="slr-screen" aria-busy="true" />;
  if (!session) return <SignIn />;
  return <RouterProvider router={router} />;
}

export function App() {
  return (
    <PersistQueryClientProvider client={queryClient} persistOptions={{ persister: dexiePersister }}>
      <AuthProvider>
        <Shell />
      </AuthProvider>
    </PersistQueryClientProvider>
  );
}

/** Exported for tests that need the providers without auth. */
export function TestProviders({ children }: { children: React.ReactNode }) {
  return <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>{children}</QueryClientProvider>;
}
