// Board 5a · Session report (traded). The checklist asks honestly: a reported violation
// keeps the Hunter streak, and the preview says so before the report is sent.
import { useEffect, useState } from 'react';
import { Link, useParams } from '@tanstack/react-router';
import type { RuleId, SessionView } from '@slr/contracts';
import { Button, Eyebrow, Notice, Panel, PanelTitle, Screen } from '../../ui/primitives';
import { newId, problemDetail, useSession, useSessionCommand } from './useDiscipline';
import './discipline.css';

interface Draft {
  id: string;
  plannedDollarSl: string;
  actualLoss: string;
  exitType: 'stop' | 'target' | 'manual';
}

const dollars = (c: number) => `$${(c / 100).toFixed(c % 100 === 0 ? 0 : 2)}`;
const toCents = (v: string): number => Math.round((Number(v.replace(/[^0-9.]/g, '')) || 0) * 100);

export function SessionReport() {
  const { date } = useParams({ from: '/discipline/session/$date/trade' });
  const q = useSession(date);
  const submit = useSessionCommand('submitReport', date);

  const [trades, setTrades] = useState<Draft[]>([]);
  const [answers, setAnswers] = useState<Partial<Record<RuleId, boolean>>>({});
  const [journal, setJournal] = useState('');
  const [pnl, setPnl] = useState('');
  const [error, setError] = useState<string | null>(null);

  const s = q.data as SessionView | undefined;

  // Seed the form from the server once, so an edit starts from what was reported.
  useEffect(() => {
    if (!s) return;
    setTrades(s.trades.length
      ? s.trades.map((t) => ({
        id: t.id,
        plannedDollarSl: String((t.plannedDollarSlCents / 100).toFixed(0)),
        actualLoss: t.actualLossCents == null ? '' : String((t.actualLossCents / 100).toFixed(0)),
        exitType: t.exitType,
      }))
      : [{ id: newId(), plannedDollarSl: '18', actualLoss: '', exitType: 'stop' }]);
    setAnswers(s.answers);
    setJournal(s.journal ?? '');
  }, [s?.day, s?.trades.length]);

  if (q.isPending) {
    return <Screen label="Session report"><Panel tone="muted"><p className="slr-pending">Loading…</p></Panel></Screen>;
  }
  if (q.isError || !s) {
    return (
      <Screen label="Session report">
        <Panel tone="muted">
          <p style={{ margin: 0 }}>{problemDetail(q.error) ?? 'The System cannot reach the server.'}</p>
          <Button onClick={() => void q.refetch()}>TRY AGAIN</Button>
        </Panel>
      </Screen>
    );
  }

  const active = s.rules.filter((r) => !r.inactive && r.id !== 'J' && !r.autoChecked);
  const overSl = trades.some((t) => toCents(t.plannedDollarSl) > s.approvedDollarSlCents);
  const unanswered = active.filter((r) => answers[r.id] === undefined);

  const send = async () => {
    setError(null);
    try {
      await submit.mutateAsync({
        params: { date },
        body: {
          trades: trades.map((t) => ({
            id: t.id,
            entryAt: new Date().toISOString(),
            plannedDollarSlCents: toCents(t.plannedDollarSl),
            actualLossCents: t.actualLoss ? toCents(t.actualLoss) : null,
            exitType: t.exitType,
            pnlCents: pnl ? Math.round(Number(pnl.replace(/[^0-9.-]/g, '')) * 100) : null,
          })),
          answers,
          journal: journal.trim() || undefined,
          pnlCents: pnl ? Math.round(Number(pnl.replace(/[^0-9.-]/g, '')) * 100) : null,
        },
      });
    } catch (e) {
      setError(problemDetail(e) ?? 'That could not be saved.');
    }
  };

  return (
    <Screen label="Session report">
      <div className="slr-dis__back">
        <Link to="/discipline" aria-label="Back to the dashboard" className="slr-dis__back-link">←</Link>
        <div>
          <Eyebrow>SESSION REPORT · {date}</Eyebrow>
          <h1 className="slr-dis__h1">TRADING SESSION</h1>
        </div>
      </div>
      <p className="slr-pending">
        Window {s.window.start}–{s.window.end} IST · editable until {new Date(s.editableUntil).toLocaleString('en-GB')}
        {s.planSavedAt ? ` · plan saved${s.planBeforeWindow ? ' before the window' : ''}` : ' · no plan saved'}
      </p>

      {s.blocks.map((b) => (
        <Notice key={b.code} tone="warn" title={b.code === 'RISK_REVIEW_OUTSTANDING' ? 'A risk review is outstanding' : 'Note'}>
          {b.message}
        </Notice>
      ))}

      <div className="slr-dis__switch">
        <span className="slr-dis__switch-on">YES, I TRADED</span>
        <Link to="/discipline/session/$date/no-trade" params={{ date }} className="slr-dis__switch-off">NO TRADE</Link>
      </div>

      <Panel tone="strong">
        <PanelTitle right={
          <span className="slr-dis__counter">
            <button type="button" aria-label="Remove a trade" onClick={() => setTrades((t) => t.slice(0, -1))} disabled={trades.length <= 1}>−</button>
            <b>{trades.length}</b>
            <button type="button" aria-label="Add a trade" onClick={() => setTrades((t) => [...t, { id: newId(), plannedDollarSl: '18', actualLoss: '', exitType: 'stop' }])}>+</button>
          </span>
        }>
          TRADES
        </PanelTitle>
        <p className="slr-pending">
          Maximum approved Dollar SL: {dollars(s.approvedDollarSlCents)}. Lower amounts are allowed.
          Dollar SL is your planned risk at entry; slippage or gaps can make the actual loss larger.
          Slippage on a stop placed at entry is recorded, never a violation.
        </p>

        {trades.map((t, i) => {
          const planned = toCents(t.plannedDollarSl);
          const actual = t.actualLoss ? toCents(t.actualLoss) : null;
          const over = planned > s.approvedDollarSlCents;
          const slip = actual != null && actual > planned ? actual - planned : 0;
          return (
            <div key={t.id} className="slr-trade">
              <div className="slr-trade__head"><span>Trade {i + 1} · XAU/USD</span></div>
              <label className="slr-trade__row">
                Dollar SL
                <input
                  className="slr-input slr-input--num"
                  inputMode="decimal"
                  value={t.plannedDollarSl}
                  onChange={(e) => setTrades((xs) => xs.map((x, j) => (j === i ? { ...x, plannedDollarSl: e.target.value } : x)))}
                />
              </label>
              <span className={over ? 'slr-trade__warn' : 'slr-trade__ok'}>
                {over
                  ? `✕ ${dollars(planned)} is over your approved maximum of ${dollars(s.approvedDollarSlCents)} (R3a)`
                  : `✓ planned risk within the ${dollars(s.approvedDollarSlCents)} maximum approved Dollar SL (R3a)`}
              </span>
              <label className="slr-trade__row">
                <span>Actual loss <span className="slr-field__label">optional</span></span>
                <input
                  className="slr-input slr-input--num"
                  inputMode="decimal"
                  placeholder="—"
                  value={t.actualLoss}
                  onChange={(e) => setTrades((xs) => xs.map((x, j) => (j === i ? { ...x, actualLoss: e.target.value } : x)))}
                />
              </label>
              {slip > 0 ? (
                <span className="slr-trade__ok">Slippage {dollars(slip)} recorded · not a violation</span>
              ) : null}
              <div className="slr-trade__exits" role="group" aria-label="Exit type">
                {(['stop', 'target', 'manual'] as const).map((k) => (
                  <button
                    key={k}
                    type="button"
                    aria-pressed={t.exitType === k}
                    className={`slr-chip${t.exitType === k ? ' slr-chip--on' : ''}`}
                    onClick={() => setTrades((xs) => xs.map((x, j) => (j === i ? { ...x, exitType: k } : x)))}
                  >
                    {k.toUpperCase()}
                  </button>
                ))}
              </div>
            </div>
          );
        })}
      </Panel>

      <Panel tone="strong">
        <PanelTitle>RULE CHECK</PanelTitle>
        <p className="slr-pending">
          Window and Dollar SL are checked from your trades. Answer the rest honestly;
          a reported violation keeps your Hunter streak.
        </p>
        {s.rules.map((r) => (
          <div key={r.id} className={`slr-rule${r.inactive ? ' slr-rule--off' : ''}`}>
            <div className="slr-rule__text">
              <span>{r.text}</span>
              <span className={`slr-rule__sev${r.severity === 'major' ? ' slr-rule__sev--major' : ''}`}>
                {r.inactive ? 'INACTIVE · LIMIT NOT SET'
                  : r.autoChecked ? `${r.severity.toUpperCase()} · AUTO-CHECKED`
                    : r.severity === 'major' ? (r.group === 'risk' ? 'MAJOR · RISK' : 'MAJOR') : 'MINOR'}
              </span>
            </div>
            <div className="slr-rule__yn">
              <button
                type="button"
                disabled={r.inactive || r.autoChecked}
                aria-pressed={answers[r.id] === true}
                className={`slr-yn${answers[r.id] === true ? ' slr-yn--on' : ''}`}
                onClick={() => setAnswers((a) => ({ ...a, [r.id]: true }))}
              >YES</button>
              <button
                type="button"
                disabled={r.inactive || r.autoChecked}
                aria-pressed={answers[r.id] === false}
                className={`slr-yn${answers[r.id] === false ? ' slr-yn--on' : ''}`}
                onClick={() => setAnswers((a) => ({ ...a, [r.id]: false }))}
              >NO</button>
            </div>
          </div>
        ))}
      </Panel>

      <Panel tone="strong">
        <label className="slr-field">
          <span className="slr-field__label">Session notes &amp; lessons · journal, required for Standard</span>
          <textarea className="slr-textarea" rows={3} value={journal} onChange={(e) => setJournal(e.target.value)} />
        </label>
        <label className="slr-trade__row">
          P&amp;L (optional)
          <input className="slr-input slr-input--num" inputMode="decimal" placeholder="$" value={pnl} onChange={(e) => setPnl(e.target.value)} />
        </label>
        <p className="slr-pending">P&amp;L is shown in reviews only. It never affects XP, ranks or scaling.</p>
      </Panel>

      <Panel tone="primary">
        <span className="slr-dis__eyebrow">SYSTEM PREVIEW</span>
        <span className="slr-dis__preview">
          {overSl ? 'VIOLATION · DOLLAR SL (R3a)'
            : s.outcome ? `${s.outcome.toUpperCase()}${s.status === 'disciplined' ? ' · DISCIPLINED' : ''}`
              : 'NOT REPORTED YET'}
        </span>
        <span className="slr-dis__preview-note">
          {unanswered.length
            ? `${unanswered.length} ${unanswered.length === 1 ? 'rule is' : 'rules are'} unanswered. The System treats what you submit as your honest answer.`
            : 'Nothing is credited until the day finalizes at the end of tomorrow.'}
        </span>
      </Panel>

      {error ? <Notice tone="warn" title="Not saved">{error}</Notice> : null}

      <Button variant="cta" onClick={() => void send()} disabled={submit.isPending}>
        {submit.isPending ? 'SUBMITTING…' : 'SUBMIT REPORT'}
      </Button>
    </Screen>
  );
}
