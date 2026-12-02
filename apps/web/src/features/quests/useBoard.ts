// Board data plus the write path. Every write goes through the outbox, so a save is
// instant and survives a reload; the server's board is what repaints the screen.
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { BoardView, CommandBody, CommandName } from '@slr/contracts';
import { get } from '../../lib/api';
import { enqueue } from '../../offline/outbox';

export const boardKey = (day: string) => ['board', day] as const;

export function useBoard(day: string) {
  return useQuery({
    queryKey: boardKey(day),
    queryFn: () => get('board', { params: { date: day } }),
    staleTime: 30_000,
  });
}

/**
 * Send a command and repaint from the board it returns. When the device is offline the
 * command is queued and the screen keeps the values it has: a pending log is never shown
 * as credited, so there is nothing to roll back.
 */
export function useBoardCommand<N extends CommandName>(command: N, day: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (args: { body: CommandBody<N>; params?: Record<string, string> }) => {
      const r = await enqueue(command, args);
      return r.result as BoardView | null;
    },
    onSuccess: (board) => {
      if (board) qc.setQueryData(boardKey(day), board);
      // Status shows today's quest count, so it moves with the board.
      void qc.invalidateQueries({ queryKey: ['status'] });
    },
  });
}

export const newId = () =>
  globalThis.crypto?.randomUUID?.() ?? `${Date.now()}-${Math.random().toString(16).slice(2)}`;
