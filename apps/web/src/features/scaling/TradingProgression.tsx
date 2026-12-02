// Board 6 · Trading progression & Dollar SL. A higher Dollar SL is a permission, not a
// reward: nothing on this screen is framed as something to achieve, and staying at the
// current tier forever is shown as a fully supported choice (PRD 5.7).
import { Link } from '@tanstack/react-router';
import { useQuery } from '@tanstack/react-query';
import type { ProgressionView } from '@slr/contracts';
import { get } from '../../lib/api';
import { Bar, Button, Eyebrow, Notice, Panel, PanelTitle, Screen } from '../../ui/primitives';
import './scaling.css';

const dollars = (c: number | null | undefined) =>
  c == null ? 'you set' : `$${(c / 100).toFixed(c % 100 === 0 ? 0 : 2)}`;

const CHANGE_LABEL: Record<string, string> = {
  approve: 'Upgrade approved', activate: 'Tier activated', cancel: 'Upgrade cancelled',
  step_down: 'Stepped down', system_revert: 'System revert',
  limit_raise: 'Max daily loss raised', limit_lower: 'Max daily loss lowered',
  limit_first_set: 'Max daily loss set',
};

export function TradingProgression() {
  const q = useQuery({
    queryKey: ['scalingProgression'],
    queryFn: () => get('scalingProgression'),
    staleTime: 30_000,
  });

  if (q.isPending) {
    return <Screen label="Trading progression"><Panel tone="muted"><p className="slr-pending">Loading…</p></Panel></Screen>;
  }
  if (q.isError || !q.data) {
    return (
      <Screen label="Trading progression">
        <Panel tone="muted">
          <p style={{ margin: 0 }}>The System cannot reach the server.</p>
          <Button onClick={() => void q.refetch()}>TRY AGAIN</Button>
        </Panel>
      </Screen>
    );
  }

  const p = q.data as ProgressionView;
  const s = p.state;
  const el = s.eligibility;

  return (
    <Screen label="Trading progression">
      <Eyebrow>[ SYSTEM ] DISCIPLINE · PRIMARY</Eyebrow>
      <nav className="slr-segnav" aria-label="Discipline views">
        <Link to="/discipline" className="slr-segnav__item">DASHBOARD</Link>
        <span className="slr-segnav__item slr-segnav__item--on" aria-current="page">PROGRESSION</span>
        <Link to="/reports/weekly-review/$week" params={{ week: 'latest' }} className="slr-segnav__item">REVIEW</Link>
      </nav>

      <Panel tone="primary">
        <PanelTitle right={`Trading Rank ${s.disciplineRank}`}>TIER {s.currentTier}</PanelTitle>
        <div className="slr-tiles">
          <div className="slr-tile">
            <span className="slr-tile__label">Maximum approved Dollar SL</span>
            <span className="slr-tile__value">{dollars(s.approvedDollarSlCents)}</span>
            <span className="slr-tile__note">Lower amounts are allowed.</span>
          </div>
          <div className="slr-tile">
            <span className="slr-tile__label">Max daily loss</span>
            <span className={`slr-tile__value${s.maxDailyLossCents == null ? ' slr-tile__value--muted' : ''}`}>
              {s.maxDailyLossCents == null ? 'Not set' : dollars(s.maxDailyLossCents)}
            </span>
            <span className="slr-tile__note">
              {s.maxDailyLossCents == null ? 'locks scaling only' : 'R3c is active'}
            </span>
          </div>
        </div>
        <p className="slr-pending">
          A higher Dollar SL is a permission, not a reward. It earns no Hunter XP, no AXP
          and no achievement, and staying here indefinitely is fully supported.
        </p>
      </Panel>

      {s.phase === 'probation' && s.probation ? (
        <Panel tone="strong">
          <PanelTitle right={`${s.probation.count} / ${s.probation.of}`}>PROBATION</PanelTitle>
          <Bar percent={(s.probation.count / s.probation.of) * 100} height={6} />
          <p className="slr-pending">
            The first 10 eligible sessions at a new Dollar SL. A disciplined no-trade session
            counts. A risk-management violation prompts a step-down recommendation — never
            an automatic one.
          </p>
          <Link to="/discipline/scaling/$step" params={{ step: 'step-down' }} className="slr-btn slr-btn--ghost">
            STEP DOWN
          </Link>
        </Panel>
      ) : null}

      {s.pending ? (
        <Panel tone="event">
          <PanelTitle>UPGRADE PENDING</PanelTitle>
          <p style={{ margin: 0, fontSize: 'var(--fs-body)' }}>
            Tier {s.pending.toTier} activates at{' '}
            {new Date(s.pending.effectiveAt).toLocaleString('en-GB')}, the first 03:00 after
            your 24-hour cooling-off.
          </p>
          <p className="slr-pending">Your Dollar SL has not changed yet. You can cancel until then.</p>
          <Link to="/discipline/scaling/$step" params={{ step: 'cooling' }} className="slr-btn slr-btn--primary">
            REVIEW OR CANCEL
          </Link>
        </Panel>
      ) : null}

      {el.tierNo && !s.pending ? (
        <Panel tone={el.eligible ? 'event' : 'quiet'}>
          <PanelTitle right={el.eligible ? 'available' : undefined}>
            TIER {el.tierNo} {el.eligible ? 'IS AVAILABLE' : 'REQUIREMENTS'}
          </PanelTitle>

          <div className="slr-scale__run">
            <div className="slr-measure">
              <span>Consecutive disciplined sessions</span>
              <span className="slr-measure__value">{el.run} / {el.requiredRun}</span>
            </div>
            <Bar percent={el.requiredRun === 0 ? 100 : (el.run / el.requiredRun) * 100} height={6} />
          </div>

          {el.reentry ? (
            <Notice title="Shortened re-entry">
              You stepped down from Tier {el.reentry.tierNo}. Returning before {el.reentry.until} needs
              a run of 10 sessions rather than the full assessment.
            </Notice>
          ) : null}

          {el.failed.length ? (
            <ul className="slr-scale__failed">
              {el.failed.map((f) => <li key={f}>{f}</li>)}
            </ul>
          ) : null}

          {s.preview ? (
            <div className="slr-scale__preview">
              <span className="slr-dis__eyebrow">WHAT TIER {s.preview.tierNo} MEANS IN DOLLARS</span>
              <span>Dollar SL {dollars(s.preview.dollarSlCents)} · max daily loss {dollars(s.preview.maxDailyLossCents)}</span>
              <span>Three full stop-outs in a row = {dollars(s.preview.threeStopOutsCents)}</span>
              <span>One max-loss day = {dollars(s.preview.oneMaxLossDayCents)}</span>
            </div>
          ) : (
            <p className="slr-pending">
              Tier {el.tierNo} has no amounts yet. You set them in Profile; the System never
              invents a Dollar SL.
            </p>
          )}

          {el.eligible ? (
            <>
              <Link to="/discipline/scaling/$step" params={{ step: 'assessment' }} className="slr-btn slr-btn--cta">
                TAKE THE ASSESSMENT
              </Link>
              <Link to="/discipline/scaling/$step" params={{ step: 'not-now' }} className="slr-btn slr-btn--ghost">
                NOT NOW
              </Link>
            </>
          ) : null}
        </Panel>
      ) : null}

      <Panel>
        <PanelTitle>TRADING RANK</PanelTitle>
        {p.ladder.map((r) => (
          <div key={r.rank} className={`slr-scale__rung${r.reached ? ' slr-scale__rung--reached' : ''}`}>
            <span className="slr-scale__rung-rank">{r.rank}</span>
            <span className="slr-scale__rung-stage">{r.stage}</span>
            <span className="slr-scale__rung-meaning">{r.meaning}</span>
          </div>
        ))}
        <p className="slr-pending">
          A rank makes the next tier available; it never expects you to take it. S-Rank
          Discipline is fully reachable at Tier 1 forever.
        </p>
      </Panel>

      {p.history.length ? (
        <Panel>
          <PanelTitle>TIER HISTORY</PanelTitle>
          {p.history.map((h) => (
            <div key={h.id} className="slr-scale__event">
              <div className="slr-scale__event-head">
                <span>{CHANGE_LABEL[h.type] ?? h.type}</span>
                <span className="slr-measure__value">
                  {h.fromTier} → {h.toTier} · {new Date(h.at).toLocaleDateString('en-GB')}
                </span>
              </div>
              {h.note ? <span className="slr-pending">{h.note}</span> : null}
            </div>
          ))}
        </Panel>
      ) : null}
    </Screen>
  );
}
