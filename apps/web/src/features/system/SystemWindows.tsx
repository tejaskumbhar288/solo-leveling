// Board 11 · the System windows.
//
// One window at a time, centred over whatever screen is open, on a dimmed backdrop.
// Closing one marks it seen on the server, so it never greets the Hunter twice —
// and an overrun window (D32) can only be closed by its acknowledge button, because
// that acknowledgement is what the risk-review flow waits on.
import { useEffect, useRef, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { NotificationView } from '@slr/contracts';
import { get } from '../../lib/api';
import { enqueue } from '../../offline/outbox';
import { windowFor } from './windows';
import './system.css';

export function SystemWindows() {
  const qc = useQueryClient();
  const [dismissed, setDismissed] = useState<string[]>([]);
  const q = useQuery({
    queryKey: ['notifications', 'unseen'],
    queryFn: () => get('notifications', { query: { unseen: true } }),
    refetchInterval: 60_000,
  });

  const seen = useMutation({
    mutationFn: (id: string) => enqueue('markNotificationSeen', { params: { id }, body: {} }),
    onSettled: () => { void qc.invalidateQueries({ queryKey: ['notifications'] }); },
  });

  const queue = (q.data?.notifications ?? []).filter((note) => !dismissed.includes(note.id));
  // Oldest first: the Hunter reads the day in the order it happened.
  const note = [...queue].sort((a, b) => a.createdAt.localeCompare(b.createdAt))[0];
  if (!note) return null;

  const copy = windowFor(note);
  if (!copy) {
    // A kind with no window of its own should not block the ones behind it.
    if (!dismissed.includes(note.id)) setDismissed((d) => [...d, note.id]);
    return null;
  }

  const close = () => {
    setDismissed((d) => [...d, note.id]);
    seen.mutate(note.id);
  };

  return <SystemWindow note={note} copy={copy} onClose={close} />;
}

function SystemWindow({ note, copy, onClose }: {
  note: NotificationView;
  copy: NonNullable<ReturnType<typeof windowFor>>;
  onClose: () => void;
}) {
  const button = useRef<HTMLButtonElement>(null);
  useEffect(() => { button.current?.focus(); }, [note.id]);

  useEffect(() => {
    // An overrun has to be acknowledged, so Escape must not dismiss it (D32).
    if (note.requiresAck) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', onKey);
    return () => { window.removeEventListener('keydown', onKey); };
  }, [note.id, note.requiresAck, onClose]);

  return (
    <div
      className="slr-sysbackdrop"
      onClick={note.requiresAck ? undefined : onClose}
      data-ack={note.requiresAck ? 'required' : undefined}
    >
      <div
        role="alertdialog"
        aria-modal="true"
        aria-labelledby="slr-sw-title"
        className={`slr-sw slr-sw--${copy.tone}`}
        onClick={(e) => { e.stopPropagation(); }}
      >
        <span className={`slr-sw__tag slr-sw__tag--${copy.tone}`}>{copy.tag}</span>
        <h2 id="slr-sw-title" className="slr-sw__title">{copy.title}</h2>
        {copy.body ? <p className="slr-sw__body">{copy.body}</p> : null}
        <dl className="slr-sw__lines">
          {copy.lines.map((l) => (
            <div key={l.k}><dt>{l.k}</dt><dd>{l.v}</dd></div>
          ))}
        </dl>
        <button ref={button} type="button" className="slr-btn slr-btn--primary" onClick={onClose}>
          {copy.button}
        </button>
      </div>
    </div>
  );
}
