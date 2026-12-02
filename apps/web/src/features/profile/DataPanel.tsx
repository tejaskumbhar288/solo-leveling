// FR-30 · the Hunter's own copy of everything, and the way back from a lost one.
import { useRef, useState } from 'react';
import { useMutation } from '@tanstack/react-query';
import { ApiProblem, download } from '../../lib/api';
import { enqueue } from '../../offline/outbox';
import { Button, Notice, Panel, PanelTitle } from '../../ui/primitives';

const TABLES = [
  ['activity_logs', 'Every quest log'],
  ['ledger_entries', 'Every XP and AXP entry'],
  ['trading_sessions', 'Trading sessions'],
  ['day_results', 'What each day was credited'],
] as const;

/** Hand the bytes to the browser. Nothing leaves the device but the request for them. */
function save(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

export function DataPanel() {
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);
  const file = useRef<HTMLInputElement>(null);

  const get = useMutation({
    mutationFn: async (path: string) => download(path),
    onSuccess: ({ blob, filename }) => { setError(null); save(blob, filename); },
    onError: (e) => { setError(e instanceof ApiProblem ? e.message : 'The export could not be fetched.'); },
  });

  const restore = useMutation({
    mutationFn: async (bundle: unknown) => (await enqueue('importRestore', { body: bundle as never })).result,
    onSuccess: (r) => {
      setError(null);
      setDone(`Restored ${(r as { total: number }).total} rows. Reopen the app to see them.`);
    },
    onError: (e) => {
      setDone(null);
      setError(e instanceof ApiProblem
        ? (e.problem.detail ?? e.message)
        : 'That file could not be read as an SLR export.');
    },
  });

  return (
    <Panel>
      <PanelTitle right="FR-30">YOUR DATA</PanelTitle>
      <p className="slr-pending">
        The export is everything the System holds about you, in one file. Keep a copy
        somewhere you control.
      </p>

      <Button variant="ghost" disabled={get.isPending} onClick={() => get.mutate('/export')}>
        EXPORT EVERYTHING · JSON
      </Button>

      <PanelTitle>ONE TABLE AS CSV</PanelTitle>
      {TABLES.map(([table, label]) => (
        <div key={table} className="slr-measure">
          <span>{label}</span>
          <button
            type="button"
            className="slr-linkbtn"
            disabled={get.isPending}
            onClick={() => get.mutate(`/export?table=${table}`)}
          >
            Download
          </button>
        </div>
      ))}

      <PanelTitle>RESTORE</PanelTitle>
      <p className="slr-pending">
        A restore puts an export back into an account with no history of its own. It
        will not merge two histories: there is no safe way to decide which ledger is
        the true one.
      </p>
      <input
        ref={file}
        type="file"
        accept="application/json,.json"
        aria-label="Choose an export file"
        className="slr-input"
        onChange={async (e) => {
          const chosen = e.target.files?.[0];
          if (!chosen) return;
          try {
            restore.mutate(JSON.parse(await chosen.text()));
          } catch {
            setError('That file is not readable JSON.');
          }
        }}
      />
      {restore.isPending ? <p className="slr-pending">Restoring…</p> : null}

      {done ? <Notice title="Restored">{done}</Notice> : null}
      {error ? <Notice tone="warn" title="Not done">{error}</Notice> : null}
    </Panel>
  );
}
