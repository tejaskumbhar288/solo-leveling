// Board 5c · Off-schedule trade incident. Reporting this honestly keeps the Hunter streak
// and today's quests intact; it creates an incident, not a trading session (PRD 5.1).
// There is no deadline: a trade can be reported weeks later (D31).
import { useState } from 'react';
import { Link } from '@tanstack/react-router';
import { Button, Eyebrow, Notice, Panel, PanelTitle, Screen } from '../../ui/primitives';
import { newId, problemDetail, useDashboard } from './useDiscipline';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { enqueue } from '../../offline/outbox';
import { dashboardKey } from './useDiscipline';
import './discipline.css';

const EXTRA = [
  { id: 'R5', label: 'Revenge trade' },
  { id: 'R4', label: 'Impulsive trade' },
  { id: 'R3b', label: 'Stop widened after entry' },
  { id: 'R2', label: 'Off-strategy setup' },
] as const;

const toCents = (v: string) => Math.round((Number(v.replace(/[^0-9.]/g, '')) || 0) * 100);

export function IncidentReport() {
  const qc = useQueryClient();
  const dash = useDashboard();
  const report = useMutation({
    mutationFn: async (body: Parameters<typeof enqueue<'reportIncident'>>[1]['body']) =>
      (await enqueue('reportIncident', { body })).result,
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: dashboardKey });
      void qc.invalidateQueries({ queryKey: ['status'] });
    },
  });

  const [day, setDay] = useState(new Date().toISOString().slice(0, 10));
  const [time, setTime] = useState('11:40');
  const [count, setCount] = useState(1);
  const [dollarSl, setDollarSl] = useState('20');
  const [broken, setBroken] = useState<Record<string, boolean>>({});
  const [note, setNote] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState(false);

  const approved = (dash.data as { risk?: { approvedDollarSlCents: number } } | undefined)?.risk?.approvedDollarSlCents ?? 2000;

  const send = async () => {
    setError(null);
    try {
      const occurredAt = new Date(`${day}T${time}:00`).toISOString();
      await report.mutateAsync({
        day,
        occurredAt,
        kind: 'off_schedule',
        trades: Array.from({ length: count }, () => ({
          id: newId(),
          entryAt: occurredAt,
          plannedDollarSlCents: toCents(dollarSl),
          actualLossCents: null,
          exitType: 'stop' as const,
        })),
        // Only the rules answered NO are sent; R1 is always added by the server.
        answers: Object.fromEntries(EXTRA.map((r) => [r.id, !broken[r.id]])),
        note,
      });
      setDone(true);
    } catch (e) {
      setError(problemDetail(e) ?? 'That could not be recorded.');
    }
  };

  if (done) {
    return (
      <Screen label="Incident recorded">
        <Eyebrow>[ SYSTEM ] INCIDENT RECORDED</Eyebrow>
        <Panel tone="strong">
          <PanelTitle>RECORDED</PanelTitle>
          <p style={{ margin: 0, fontSize: 'var(--fs-body)' }}>
            The incident is in your history. Your Hunter XP, AXP and ranks are unchanged, and
            nothing already paid has been taken back.
          </p>
          <p className="slr-pending">
            That week’s review reopens as amended, with its original time kept. Your Discipline
            streak and scaling run have been recalculated from the day it happened.
          </p>
          <Link to="/discipline" className="slr-btn slr-btn--primary">BACK TO DISCIPLINE</Link>
        </Panel>
      </Screen>
    );
  }

  return (
    <Screen label="Off-schedule trade">
      <div className="slr-dis__back">
        <Link to="/discipline" aria-label="Back to the dashboard" className="slr-dis__back-link">←</Link>
        <div>
          <Eyebrow>INCIDENT</Eyebrow>
          <h1 className="slr-dis__h1">OFF-SCHEDULE TRADE</h1>
        </div>
      </div>

      <Notice title="">
        Saturday and Sunday are non-trading days. Reporting this honestly keeps your{' '}
        <b>Hunter streak and today’s quests intact</b>. It creates an incident, not a trading
        session — and there is no deadline, so a trade from weeks ago can still be reported.
      </Notice>

      <Panel tone="warn">
        <div className="slr-dis__risk">
          <label className="slr-field">
            <span className="slr-field__label">Day</span>
            <input className="slr-input" type="date" value={day} onChange={(e) => setDay(e.target.value)} />
          </label>
          <label className="slr-field">
            <span className="slr-field__label">First entry time</span>
            <input className="slr-input" type="time" value={time} onChange={(e) => setTime(e.target.value)} />
          </label>
        </div>

        <div className="slr-dis__checkin">
          <span style={{ fontSize: 'var(--fs-body)' }}>Number of trades</span>
          <span className="slr-dis__counter">
            <button type="button" aria-label="Fewer trades" onClick={() => setCount((n) => Math.max(1, n - 1))}>−</button>
            <b>{count}</b>
            <button type="button" aria-label="More trades" onClick={() => setCount((n) => Math.min(20, n + 1))}>+</button>
          </span>
        </div>

        <label className="slr-trade__row">
          <span>Trade 1 · Dollar SL</span>
          <input className="slr-input slr-input--num" inputMode="decimal" value={dollarSl} onChange={(e) => setDollarSl(e.target.value)} />
        </label>
        <span className="slr-pending">
          {toCents(dollarSl) <= approved
            ? `Within the $${approved / 100} maximum, but the trade still breaks R1 (no trading on non-trading days).`
            : `Over the $${approved / 100} maximum, so it breaks R3a as well as R1.`}
        </span>
      </Panel>

      <Panel>
        <PanelTitle>ANYTHING ELSE BROKEN?</PanelTitle>
        {EXTRA.map((r) => (
          <div key={r.id} className="slr-rule">
            <div className="slr-rule__text"><span>{r.label}</span></div>
            <div className="slr-rule__yn">
              <button
                type="button"
                aria-pressed={broken[r.id] === true}
                className={`slr-yn${broken[r.id] === true ? ' slr-yn--on' : ''}`}
                onClick={() => setBroken((b) => ({ ...b, [r.id]: true }))}
              >YES</button>
              <button
                type="button"
                aria-pressed={broken[r.id] !== true}
                className={`slr-yn${broken[r.id] !== true ? ' slr-yn--on' : ''}`}
                onClick={() => setBroken((b) => ({ ...b, [r.id]: false }))}
              >NO</button>
            </div>
          </div>
        ))}
      </Panel>

      <label className="slr-field">
        <span className="slr-field__label">What happened, and what will stop it next time?</span>
        <textarea className="slr-textarea" rows={3} value={note} onChange={(e) => setNote(e.target.value)} required />
      </label>

      <Panel tone="warn">
        <span className="slr-dis__eyebrow" style={{ color: 'var(--warn-text)' }}>
          SYSTEM PREVIEW · MAJOR VIOLATION (R1)
        </span>
        <ul className="slr-dis__effects">
          <li><span>—</span> No trading session is created; no Discipline quest XP is given or removed</li>
          <li><span>=</span> Today’s quests and your Hunter streak are unchanged</li>
          <li className="slr-dis__effect--warn"><span>0</span> Discipline streak resets, and cannot be restored by Arise</li>
          <li className="slr-dis__effect--warn"><span>0</span> Scaling run resets; any eligibility is cancelled</li>
          <li><span>—</span> Not part of adherence %, because no session exists</li>
          <li><span>↺</span> That week’s review reopens as amended, with its original time kept and no extra XP</li>
          <li><span>=</span> XP, AXP and weekly rewards already paid are never taken back</li>
        </ul>
      </Panel>

      {error ? <Notice tone="warn" title="Not recorded">{error}</Notice> : null}

      <Button variant="warn" onClick={() => void send()} disabled={report.isPending || !note.trim()}>
        {report.isPending ? 'RECORDING…' : 'RECORD INCIDENT'}
      </Button>
    </Screen>
  );
}
