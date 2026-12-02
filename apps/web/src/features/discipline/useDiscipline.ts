// Discipline data and commands. Every write goes through the outbox and repaints from
// the read model the server returns.
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { CommandBody, CommandName } from '@slr/contracts';
import { get } from '../../lib/api';
import { enqueue } from '../../offline/outbox';

export const dashboardKey = ['discipline', 'dashboard'] as const;
export const sessionKey = (day: string) => ['session', day] as const;

export const useDashboard = () => useQuery({
  queryKey: dashboardKey,
  queryFn: () => get('disciplineDashboard'),
  staleTime: 30_000,
});

export const useSession = (day: string | undefined) => useQuery({
  queryKey: sessionKey(day ?? ''),
  queryFn: () => get('session', { params: { date: day! } }),
  enabled: !!day,
  staleTime: 30_000,
});

/** A command whose response is the session view for `day`. */
export function useSessionCommand<N extends CommandName>(command: N, day: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (args: { body: CommandBody<N>; params?: Record<string, string> }) =>
      (await enqueue(command, args)).result,
    onSuccess: (view) => {
      if (view) qc.setQueryData(sessionKey(day), view);
      void qc.invalidateQueries({ queryKey: dashboardKey });
      void qc.invalidateQueries({ queryKey: ['status'] });
      void qc.invalidateQueries({ queryKey: ['board'] });
    },
  });
}

export const newId = () =>
  globalThis.crypto?.randomUUID?.() ?? `${Date.now()}-${Math.random().toString(16).slice(2)}`;

export const problemDetail = (e: unknown): string | null =>
  (e as { problem?: { detail?: string; title?: string } })?.problem?.detail
  ?? (e as { problem?: { title?: string } })?.problem?.title
  ?? null;
