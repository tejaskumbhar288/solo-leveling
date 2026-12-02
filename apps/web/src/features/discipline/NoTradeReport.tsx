// Board 5b · No-trade report. Not trading can be the disciplined decision, and a
// justified no-trade day earns exactly what a clean trading session earns (PRD 5.4).
import { useState } from 'react';
import { Link, useParams } from '@tanstack/react-router';
import type { NoTradeReason, SessionView } from '@slr/contracts';
import { Button, Eyebrow, Notice, Panel, PanelTitle, Screen } from '../../ui/primitives';
import { problemDetail, useSession, useSessionCommand } from './useDiscipline';
import './discipline.css';

const REASONS: { id: NoTradeReason; label: string; help: string; patient: boolean }[] = [
  { id: 'no_valid_setup', label: 'No valid setup', help: 'Nothing met my strategy criteria · Patient Hunter credit', patient: true },
  { id: 'criteria_not_met', label: "The setup didn't meet my criteria", help: 'Patient Hunter credit', patient: true },
  { id: 'conditions_unclear', label: 'Unclear market conditions', help: 'Patient Hunter credit', patient: true },
  { id: 'daily_loss_limit', label: 'Daily loss limit reached', help: 'Available once you set a daily loss limit', patient: false },
  { id: 'other', label: 'Other legitimate reason', help: 'Write it in one line · no Patient Hunter credit', patient: false },
];

export function NoTradeReport() {
  const { date } = useParams({ from: '/discipline/session/$date/no-trade' });
  const q = useSession(date);
  const checkIn = useSessionCommand('checkIn', date);
  const submit = useSessionCommand('submitNoTrade', date);

  const [reason, setReason] = useState<NoTradeReason>('no_valid_setup');
  const [note, setNote] = useState('');
  const [hesitation, setHesitation] = useState(false);
  const [observations, setObservations] = useState('');
  const [error, setError] = useState<string | null>(null);

  const s = q.data as SessionView | undefined;
  if (q.isPending) {
    return <Screen label="No-trade report"><Panel tone="muted"><p className="slr-pending">Loading…</p></Panel></Screen>;
  }
  if (q.isError || !s) {
    return (
      <Screen label="No-trade report">
        <Panel tone="muted">
          <p style={{ margin: 0 }}>{problemDetail(q.error) ?? 'The System cannot reach the server.'}</p>
          <Button onClick={() => void q.refetch()}>TRY AGAIN</Button>
        </Panel>
      </Screen>
    );
  }

  const limitSet = s.maxDailyLossCents != null;
  const patient = !hesitation && REASONS.find((r) => r.id === reason)!.patient && s.checkInInWindow;

  const send = async () => {
    setError(null);
    try {
      await submit.mutateAsync({
        params: { date },
        body: {
          reason,
          note: note.trim() || undefined,
          hesitation,
          observations: observations.trim() || undefined,
        },
      });
    } catch (e) {
      setError(problemDetail(e) ?? 'That could not be saved.');
    }
  };

  return (
    <Screen label="No-trade report">
      <div className="slr-dis__back">
        <Link to="/discipline/session/$date/trade" params={{ date }} aria-label="Back to the session report" className="slr-dis__back-link">←</Link>
        <div>
          <Eyebrow>SESSION REPORT · {date}</Eyebrow>
          <h1 className="slr-dis__h1">NO-TRADE REPORT</h1>
        </div>
      </div>

      <Notice title="">
        Not trading can be the disciplined decision. A justified no-trade day earns the{' '}
        <b>same Discipline XP</b> as a clean trading session.
      </Notice>

      <Panel>
        <div className="slr-dis__checkin">
          <div>
            <span style={{ fontWeight: 600, fontSize: 'var(--fs-body)' }}>Window check-in</span>
            <span className={s.checkInInWindow ? 'slr-trade__ok' : 'slr-pending'}>
              {s.checkInAt
                ? `${s.checkInInWindow ? '✓' : '✕'} ${new Date(s.checkInAt).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })} · ${s.checkInInWindow ? 'inside' : 'outside'} ${s.window.start}–${s.window.end}`
                : 'Not checked in'}
            </span>
          </div>
          {!s.checkInAt && s.window.open ? (
            <Button
              onClick={() => checkIn.mutate({ params: { date }, body: { at: new Date().toISOString() } })}
              disabled={checkIn.isPending}
            >
              CHECK IN
            </Button>
          ) : (
            <span className="slr-pending" style={{ maxWidth: 120, textAlign: 'right' }}>
              needed for Patient Hunter credit
            </span>
          )}
        </div>
      </Panel>

      <Panel>
        <PanelTitle>WHY NO TRADE?</PanelTitle>
        <div role="radiogroup" aria-label="Reason for not trading" className="slr-dis__reasons">
          {REASONS.map((r) => {
            const disabled = r.id === 'daily_loss_limit' && !limitSet;
            const on = reason === r.id;
            return (
              <button
                key={r.id}
                type="button"
                role="radio"
                aria-checked={on}
                disabled={disabled}
                className={`slr-reason${on ? ' slr-reason--on' : ''}`}
                onClick={() => setReason(r.id)}
              >
                <span className="slr-reason__text">
                  <span className="slr-reason__label">{r.label}</span>
                  <span className="slr-reason__help">{r.help}</span>
                </span>
                <span className={`slr-reason__dot${on ? ' slr-reason__dot--on' : ''}`} />
              </button>
            );
          })}
        </div>
        {reason === 'other' ? (
          <label className="slr-field">
            <span className="slr-field__label">Reason in one line (required)</span>
            <input className="slr-input" value={note} onChange={(e) => setNote(e.target.value)} required />
          </label>
        ) : null}
      </Panel>

      <Panel>
        <span style={{ fontWeight: 600, fontSize: 'var(--fs-body)' }}>
          Did a valid playbook setup appear that you didn’t take?
        </span>
        <div className="slr-dis__yn-pair">
          <button type="button" aria-pressed={!hesitation} className={`slr-yn-big${!hesitation ? ' slr-yn-big--on' : ''}`} onClick={() => setHesitation(false)}>NO</button>
          <button type="button" aria-pressed={hesitation} className={`slr-yn-big${hesitation ? ' slr-yn-big--on' : ''}`} onClick={() => setHesitation(true)}>YES · I HESITATED</button>
        </div>
        <p className="slr-pending">
          Skipping a setup that didn’t meet your criteria is a No. Skipping a valid one out of
          hesitation is a minor slip, never a major violation.
        </p>
      </Panel>

      <label className="slr-field">
        <span className="slr-field__label">What did you observe? · journal, required for Standard</span>
        <textarea className="slr-textarea" rows={3} value={observations} onChange={(e) => setObservations(e.target.value)} />
      </label>

      <Panel tone={hesitation ? 'quiet' : 'primary'}>
        <span className="slr-dis__eyebrow">SYSTEM PREVIEW</span>
        <span className="slr-dis__preview">
          {hesitation ? 'MINOR SLIP · HESITATION' : 'DISCIPLINED · NO TRADE'}
        </span>
        <span className="slr-dis__preview-note">
          {hesitation
            ? 'Minimum tier · Discipline streak still continues · no Patient Hunter credit'
            : `Standard tier · the same as a clean trading session · ${patient ? 'Patient Hunter +1' : 'no Patient Hunter credit'}`}
          {' '}Pending until the day finalizes.
        </span>
      </Panel>

      {error ? <Notice tone="warn" title="Not saved">{error}</Notice> : null}

      <Button
        variant="cta"
        onClick={() => void send()}
        disabled={submit.isPending || (reason === 'other' && !note.trim())}
      >
        {submit.isPending ? 'SUBMITTING…' : 'SUBMIT NO-TRADE REPORT'}
      </Button>
    </Screen>
  );
}
