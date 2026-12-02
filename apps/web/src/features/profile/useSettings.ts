// Settings data and commands. Every write goes through the outbox and repaints from the
// SettingsView the server answers with, so the screen can never show a value the server
// did not accept.
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { CommandBody, CommandName, CommandResult, SettingsView } from '@slr/contracts';
import { get } from '../../lib/api';
import { enqueue } from '../../offline/outbox';

export const settingsKey = ['settings'] as const;

export const useSettings = () => useQuery({
  queryKey: settingsKey,
  queryFn: () => get('settings'),
  staleTime: 30_000,
});

/**
 * The commands that answer with a SettingsView. Constrained rather than left open to any
 * command name, because the hook writes the answer straight into the settings cache: wiring
 * up a command that answers with something else (the max-daily-loss one answers with the
 * scaling state) replaced the whole screen's data with the wrong shape, and the screen
 * crashed on the first field it read.
 */
export type SettingsCommand = {
  [N in CommandName]: CommandResult<N> extends SettingsView ? N : never
}[CommandName];

/** A settings command. All of them answer with the whole view. */
export function useSettingsCommand<N extends SettingsCommand>(command: N) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (body: CommandBody<N>) => (await enqueue(command, { body })).result,
    onSuccess: (view) => {
      if (view) qc.setQueryData(settingsKey, view as SettingsView);
      // The schedule, targets and rest policy all change what the board shows tomorrow.
      void qc.invalidateQueries({ queryKey: ['board'] });
      void qc.invalidateQueries({ queryKey: ['status'] });
    },
  });
}

/**
 * The max daily loss is a RISK command, not a settings one: it answers with the scaling
 * state. It therefore refetches the settings rather than overwriting them.
 */
export function useLimitCommand() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (body: CommandBody<'setMaxDailyLoss'>) =>
      (await enqueue('setMaxDailyLoss', { body })).result,
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: settingsKey });
      void qc.invalidateQueries({ queryKey: ['scalingState'] });
      void qc.invalidateQueries({ queryKey: ['scalingProgression'] });
      void qc.invalidateQueries({ queryKey: ['discipline', 'dashboard'] });
    },
  });
}

export const problemDetail = (e: unknown): string | null =>
  (e as { problem?: { detail?: string; title?: string } })?.problem?.detail
  ?? (e as { problem?: { title?: string } })?.problem?.title
  ?? null;

/** $20, $12.50 — the board never prints a trailing .00. */
export const dollars = (c: number | null | undefined): string =>
  c == null ? 'Not set' : `$${(c / 100).toFixed(c % 100 === 0 ? 0 : 2)}`;

export const toCents = (v: string): number | null => {
  const n = Number(v.replace(/[^0-9.]/g, ''));
  if (!Number.isFinite(n) || n <= 0) return null;
  return Math.round(n * 100);
};

export const DAY_LETTERS = ['M', 'T', 'W', 'T', 'F', 'S', 'S'] as const;
