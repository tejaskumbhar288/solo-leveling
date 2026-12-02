// Board 6a · Scaling review, approval, cooling-off, probation, step-down.
//
// Every increase needs a deliberate review, one explicit approval and a cooling-off
// period, and the screen never nudges towards taking it (PRD 5.7, safety rules 5–7).
import { useState } from 'react';
import { Link, useParams } from '@tanstack/react-router';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { CommandBody, CommandName, ScalingState } from '@slr/contracts';
import { get } from '../../lib/api';
import { enqueue } from '../../offline/outbox';
import { Button, Eyebrow, Notice, Panel, PanelTitle, Screen } from '../../ui/primitives';
import './scaling.css';

const dollars = (c: number | null | undefined) =>
  c == null ? '—' : `$${(c / 100).toFixed(c % 100 === 0 ? 0 : 2)}`;
const newId = () => globalThis.crypto?.randomUUID?.() ?? `${Date.now()}`;
const detail = (e: unknown) =>
  (e as { problem?: { detail?: string; title?: string; failed?: string[] } })?.problem;

export function ScalingFlow() {
  const { step } = useParams({ from: '/discipline/scaling/$step' });
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ['scalingState'], queryFn: () => get('scalingState'), staleTime: 15_000 });

  const [assessmentId, setAssessmentId] = useState<string | null>(null);
  const [canAccept, setCanAccept] = useState(false);
  const [changes, setChanges] = useState('');
  const [trigger, setTrigger] = useState('');
  const [confirmed, setConfirmed] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [failed, setFailed] = useState<string[]>([]);

  // Each hook is called directly and unconditionally: wrapping useMutation in a helper
  // that is called in a loop or a branch is how hook-order bugs start.
  const start = useScalingCommand('startAssessment', qc);
  const review = useScalingCommand('submitAssessmentReview', qc);
  const approve = useScalingCommand('approveUpgrade', qc);
  const cancel = useScalingCommand('cancelUpgrade', qc);
  const down = useScalingCommand('stepDown', qc);
  const notNow = useScalingCommand('notNow', qc);

  if (q.isPending) {
    return <Screen label="Scaling"><Panel tone="muted"><p className="slr-pending">Loading…</p></Panel></Screen>;
  }
  if (q.isError || !q.data) {
    return (
      <Screen label="Scaling">
        <Panel tone="muted">
          <p style={{ margin: 0 }}>The System cannot reach the server.</p>
          <Button onClick={() => void q.refetch()}>TRY AGAIN</Button>
        </Panel>
      </Screen>
    );
  }

  const s = q.data as ScalingState;
  const target = s.eligibility.tierNo;


  const handle = async (fn: () => Promise<unknown>) => {
    setError(null);
    setFailed([]);
    try { await fn(); } catch (e) {
      const p = detail(e);
      setError(p?.detail ?? p?.title ?? 'That could not be done.');
      setFailed(p?.failed ?? []);
    }
  };

  const header = (
    <>
      <div className="slr-dis__back">
        <Link to="/discipline/progression" aria-label="Back to progression" className="slr-dis__back-link">←</Link>
        <div>
          <Eyebrow>SCALING · TIER {s.currentTier} → {target ?? '—'}</Eyebrow>
          {/* A pending upgrade takes over the screen, so the title follows what is shown
              rather than the route that was navigated to. */}
          <h1 className="slr-dis__h1">{(s.pending ? STEP_TITLE.cooling : STEP_TITLE[step]) ?? 'SCALING'}</h1>
        </div>
      </div>
      {error ? (
        <Notice tone="warn" title="Not done">
          {error}
          {failed.length ? <ul className="slr-scale__failed">{failed.map((f) => <li key={f}>{f}</li>)}</ul> : null}
        </Notice>
      ) : null}
    </>
  );

  // ---- cooling-off -------------------------------------------------------
  if (step === 'cooling' || s.pending) {
    return (
      <Screen label="Cooling-off">
        {header}
        {s.pending ? (
          <Panel tone="event">
            <PanelTitle>COOLING-OFF</PanelTitle>
            <p style={{ margin: 0, fontSize: 'var(--fs-body)' }}>
              You approved Tier {s.pending.toTier} on{' '}
              {new Date(s.pending.approvedAt).toLocaleString('en-GB')}. It activates at{' '}
              {new Date(s.pending.effectiveAt).toLocaleString('en-GB')} — the first 03:00 after
              your 24 hours are up.
            </p>
            <p className="slr-pending">
              Your Dollar SL is still {dollars(s.approvedDollarSlCents)} and nothing has changed yet.
            </p>
            <Button
              variant="ghost"
              disabled={!s.pending.cancellable || cancel.isPending}
              onClick={() => void handle(() => cancel.mutateAsync({ body: {}, params: { id: 'pending' } }))}
            >
              {cancel.isPending ? 'CANCELLING…' : 'CANCEL THIS UPGRADE'}
            </Button>
          </Panel>
        ) : (
          <Panel tone="muted"><p className="slr-pending">Nothing is pending.</p></Panel>
        )}
        <Link to="/discipline/progression" className="slr-btn slr-btn--ghost">BACK</Link>
      </Screen>
    );
  }

  // ---- step down ---------------------------------------------------------
  if (step === 'step-down') {
    return (
      <Screen label="Step down">
        {header}
        <Notice title="">
          Stepping down is always available and is never penalised. It takes effect
          immediately for future trades and needs no assessment.
        </Notice>
        <Panel>
          <PanelTitle>FROM TIER {s.currentTier} TO {s.currentTier - 1}</PanelTitle>
          <p className="slr-pending">
            Returning to Tier {s.currentTier} within 60 days needs a shortened run of 10
            consecutive disciplined sessions rather than the full assessment.
          </p>
          <Button
            variant="warn"
            disabled={s.currentTier <= 1 || down.isPending}
            onClick={() => void handle(() => down.mutateAsync({ body: {} }))}
          >
            {down.isPending ? 'STEPPING DOWN…' : 'STEP DOWN'}
          </Button>
        </Panel>
        <Link to="/discipline/progression" className="slr-btn slr-btn--ghost">BACK</Link>
      </Screen>
    );
  }

  // ---- not now -----------------------------------------------------------
  if (step === 'not-now') {
    return (
      <Screen label="Not now">
        {header}
        <Panel>
          <PanelTitle>NOT NOW</PanelTitle>
          <p style={{ margin: 0, fontSize: 'var(--fs-body)' }}>
            Staying at your current Dollar SL indefinitely is fully supported. You have had
            one notice about this tier, and the System will not raise it again.
          </p>
          <Button onClick={() => void handle(() => notNow.mutateAsync({ body: {} }))} disabled={notNow.isPending}>
            DISMISS
          </Button>
        </Panel>
        <Link to="/discipline/progression" className="slr-btn slr-btn--ghost">BACK</Link>
      </Screen>
    );
  }

  // ---- assessment and approval ------------------------------------------
  const reviewDone = assessmentId !== null && canAccept && !!changes.trim() && !!trigger.trim();

  return (
    <Screen label="Scaling assessment">
      {header}

      {!s.eligibility.eligible ? (
        <Panel tone="muted">
          <PanelTitle>NOT ELIGIBLE YET</PanelTitle>
          <ul className="slr-scale__failed">
            {s.eligibility.failed.map((f) => <li key={f}>{f}</li>)}
          </ul>
          <Link to="/discipline/progression" className="slr-btn slr-btn--ghost">BACK</Link>
        </Panel>
      ) : (
        <>
          <Panel tone="strong">
            <PanelTitle right={`${s.eligibility.run} sessions`}>AUTOMATIC CHECKS</PanelTitle>
            <p className="slr-pending">
              All passed: a run of {s.eligibility.run} consecutive disciplined, verified
              sessions at Tier {s.currentTier}, which implies zero revenge trades, zero
              risk-management violations and zero Unverified sessions.
            </p>
          </Panel>

          {s.preview ? (
            <Panel tone="event">
              <PanelTitle>WHAT THIS MEANS IN DOLLARS</PanelTitle>
              <div className="slr-scale__preview">
                <span>Dollar SL {dollars(s.preview.dollarSlCents)} per trade</span>
                <span>Max daily loss {dollars(s.preview.maxDailyLossCents)}</span>
                <span><b>Three full stop-outs in a row = {dollars(s.preview.threeStopOutsCents)}</b></span>
                <span><b>One max-loss day = {dollars(s.preview.oneMaxLossDayCents)}</b></span>
              </div>
              <p className="slr-pending">
                P&amp;L is shown in reviews only and is never a gate. Profit cannot unlock a
                tier, and losses cannot remove one.
              </p>
            </Panel>
          ) : null}

          <Panel>
            <PanelTitle>DELIBERATE REVIEW</PanelTitle>
            {!assessmentId ? (
              <Button
                onClick={() => void handle(async () => {
                  const r = await start.mutateAsync({ body: { tierNo: target! } });
                  setAssessmentId((r as { assessmentId?: string } | null)?.assessmentId ?? null);
                })}
                disabled={start.isPending}
              >
                {start.isPending ? 'STARTING…' : 'START THE ASSESSMENT'}
              </Button>
            ) : (
              <>
                <div className="slr-field">
                  <span className="slr-field__label">1 · Can I accept those losses?</span>
                  <div className="slr-dis__yn-pair">
                    <button type="button" aria-pressed={!canAccept} className={`slr-yn-big${!canAccept ? ' slr-yn-big--on' : ''}`} onClick={() => setCanAccept(false)}>NO</button>
                    <button type="button" aria-pressed={canAccept} className={`slr-yn-big${canAccept ? ' slr-yn-big--on' : ''}`} onClick={() => setCanAccept(true)}>YES</button>
                  </div>
                  {!canAccept ? (
                    <span className="slr-pending">
                      The assessment cannot pass while the answer is no. That is the right answer
                      to give if it is the true one.
                    </span>
                  ) : null}
                </div>
                <label className="slr-field">
                  <span className="slr-field__label">2 · What will change in my execution at a larger Dollar SL?</span>
                  <textarea className="slr-textarea" rows={3} value={changes} onChange={(e) => setChanges(e.target.value)} />
                </label>
                <label className="slr-field">
                  <span className="slr-field__label">3 · What is my step-down trigger?</span>
                  <textarea className="slr-textarea" rows={2} value={trigger} onChange={(e) => setTrigger(e.target.value)} />
                </label>
                <Button
                  disabled={!reviewDone || review.isPending}
                  onClick={() => void handle(() => review.mutateAsync({
                    body: { canAcceptLosses: canAccept, executionChanges: changes, stepDownTrigger: trigger },
                    params: { id: assessmentId! },
                  }))}
                >
                  {review.isPending ? 'SAVING…' : 'SAVE THE REVIEW'}
                </Button>
              </>
            )}
          </Panel>

          <Panel tone="warn">
            <PanelTitle>APPROVAL</PanelTitle>
            <p style={{ margin: 0, fontSize: 'var(--fs-body)' }}>
              Approving starts a 24-hour cooling-off. The new Dollar SL activates at the first
              03:00 after that, and you can cancel at any point until then.
            </p>
            <label className="slr-scale__confirm">
              <input type="checkbox" checked={confirmed} onChange={(e) => setConfirmed(e.target.checked)} />
              <span>
                I have read what Tier {target} means in dollars and I approve raising my
                maximum Dollar SL to {dollars(s.preview?.dollarSlCents)}.
              </span>
            </label>
            <Button
              variant="cta"
              disabled={!confirmed || !reviewDone || approve.isPending}
              onClick={() => void handle(() => approve.mutateAsync({
                body: {
                  tierNo: target!,
                  confirmToken: newId(),
                  acknowledgedDollarSlCents: s.preview!.dollarSlCents,
                  acknowledgedMaxDailyLossCents: s.preview!.maxDailyLossCents,
                },
              }))}
            >
              {approve.isPending ? 'APPROVING…' : 'APPROVE'}
            </Button>
            <Link to="/discipline/scaling/$step" params={{ step: 'not-now' }} className="slr-btn slr-btn--ghost">
              NOT NOW
            </Link>
          </Panel>
        </>
      )}
    </Screen>
  );
}

const STEP_TITLE: Record<string, string> = {
  assessment: 'SCALING ASSESSMENT',
  cooling: 'COOLING-OFF',
  'step-down': 'STEP DOWN',
  'not-now': 'NOT NOW',
};

/** A scaling command: every one returns the scaling state, so the screen repaints from it. */
function useScalingCommand<N extends CommandName>(command: N, qc: ReturnType<typeof useQueryClient>) {
  return useMutation({
    mutationFn: async (args: { body: CommandBody<N>; params?: Record<string, string> }) =>
      (await enqueue(command, args)).result,
    onSuccess: (view) => {
      if (view) qc.setQueryData(['scalingState'], view);
      void qc.invalidateQueries({ queryKey: ['scalingProgression'] });
      void qc.invalidateQueries({ queryKey: ['discipline', 'dashboard'] });
    },
  });
}
