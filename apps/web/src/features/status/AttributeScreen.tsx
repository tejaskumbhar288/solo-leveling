// Board 3 · Attributes & ranks. Shows all three locks of a rank-up with their real
// progress: the AXP threshold, the mastery gates, and the trial from C-Rank upward.
import { Link, useParams } from '@tanstack/react-router';
import { useQuery } from '@tanstack/react-query';
import type { AttributeView } from '@slr/contracts';
import { get } from '../../lib/api';
import { Bar, Button, Eyebrow, Notice, Panel, PanelTitle, Screen } from '../../ui/primitives';
import './attribute.css';

const RANKS = ['E', 'D', 'C', 'B', 'A', 'S'] as const;

const NAME: Record<string, string> = {
  DIS: 'DISCIPLINE', STR: 'STRENGTH', COM: 'COMMUNICATION', INT: 'INTELLIGENCE', ANA: 'ANALYTICAL',
};

const unitOf = (unit: string, n: number) =>
  unit === 'percent' ? `${n}%` : unit === 'weeks' ? `${n} wk` : String(n);

export function AttributeScreen() {
  const { code } = useParams({ from: '/attributes/$code' });
  const q = useQuery({
    queryKey: ['attribute', code],
    queryFn: () => get('attribute', { params: { code } }),
    staleTime: 30_000,
  });

  if (q.isPending) {
    return <Screen label="Attribute"><Panel tone="muted"><p className="slr-pending">Loading…</p></Panel></Screen>;
  }
  if (q.isError || !q.data) {
    return (
      <Screen label="Attribute">
        <Panel tone="muted">
          <p style={{ margin: 0 }}>The System cannot reach the server.</p>
          <Button onClick={() => void q.refetch()}>TRY AGAIN</Button>
        </Panel>
      </Screen>
    );
  }

  const a = q.data as AttributeView;
  const primary = a.attribute === 'DIS';
  const currentIdx = RANKS.indexOf(a.rank as 'E');
  const gatesMet = a.locks.gates.filter((g) => g.met).length;
  // A rank-up has two or three LOCKS, not one per gate: the AXP threshold, ALL the gates
  // together, and the trial from C-Rank upward.
  const totalLocks = a.locks.trial ? 3 : 2;
  const locksOpen =
    (a.locks.axp.met ? 1 : 0)
    + (a.locks.gates.length > 0 && gatesMet === a.locks.gates.length ? 1 : 0)
    + (a.locks.trial?.passed ? 1 : 0);
  const maxTrend = Math.max(1, ...a.trend.map((p) => p.axp));

  return (
    <Screen label={`${NAME[a.attribute]} detail`}>
      <div className="slr-attr__head">
        <Link to="/" aria-label="Back to Status" className="slr-attr__back">←</Link>
        <h1 className="slr-attr__h1">{NAME[a.attribute]}</h1>
      </div>
      <Eyebrow right={a.domain}>{primary ? 'PRIMARY ATTRIBUTE' : 'ATTRIBUTE'}</Eyebrow>

      {a.dormant ? (
        <Notice title="Dormant">
          No AXP here for four active days. Nothing has been lost — stats and ranks never fall.
          The first quest back pays a <b>+15</b> revival bonus.
        </Notice>
      ) : null}

      <Panel tone={primary ? 'primary' : 'strong'}>
        <div className="slr-attr__summary">
          <div className="slr-attr__stat">
            <span className="slr-attr__stat-value">{a.stat}</span>
            <span className="slr-attr__stat-label">STAT</span>
          </div>
          <div className="slr-attr__ladder">
            {RANKS.map((r, i) => (
              <span
                key={r}
                className={`slr-attr__rung${i === currentIdx ? ' slr-attr__rung--now' : i < currentIdx ? ' slr-attr__rung--past' : ''}`}
              >
                {r}
              </span>
            ))}
          </div>
        </div>
        <span className="slr-pending">
          {a.axp.toLocaleString('en-GB')} AXP · attribute streak {a.streak}
          {primary ? ' sessions' : ' days'}
        </span>
      </Panel>

      {a.nextRank ? (
        <>
          <Panel tone="strong">
            <PanelTitle right={`${locksOpen} of ${totalLocks} locks open`}>
              {a.rank} → {a.nextRank}
            </PanelTitle>

            <div className="slr-attr__lock">
              <div className="slr-attr__lock-head">
                <span>Lock 1 · AXP</span>
                <span className="slr-attr__lock-n">
                  {a.locks.axp.current.toLocaleString('en-GB')} / {a.locks.axp.required.toLocaleString('en-GB')}
                </span>
              </div>
              <Bar percent={(a.locks.axp.current / a.locks.axp.required) * 100} height={6} />
            </div>

            <div className="slr-attr__lock">
              <div className="slr-attr__lock-head">
                <span>Lock 2 · Mastery gates</span>
                <span className="slr-attr__lock-n">{gatesMet} / {a.locks.gates.length}</span>
              </div>
              {a.locks.gates.map((g) => (
                <div key={g.id} className="slr-attr__gate">
                  <span className="slr-attr__gate-label">{g.label}</span>
                  <span className={`slr-attr__gate-n${g.met ? ' slr-attr__gate-n--met' : ''}`}>
                    {unitOf(g.unit, g.current)} / {unitOf(g.unit, g.required)} {g.met ? '✓' : ''}
                  </span>
                </div>
              ))}
            </div>

            <div className="slr-attr__lock">
              <div className="slr-attr__lock-head">
                <span>Lock 3 · Reassessment Trial</span>
                <span className="slr-attr__lock-n">
                  {a.locks.trial ? (a.locks.trial.passed ? 'passed ✓' : 'not taken') : 'none for D-Rank'}
                </span>
              </div>
              {a.locks.trial ? (
                <>
                  <span className="slr-attr__trial">{a.locks.trial.description}</span>
                  <span className="slr-pending">
                    Worth {a.locks.trial.xpOnPass} Hunter XP on a pass. A failed trial costs nothing
                    and can be retried after 7 days.
                    {a.locks.trial.retryAfter ? ` Next attempt from ${a.locks.trial.retryAfter}.` : ''}
                  </span>
                </>
              ) : (
                <span className="slr-pending">D-Rank opens on the AXP and the gates alone.</span>
              )}
            </div>
          </Panel>

          {a.locks.axp.met && gatesMet === a.locks.gates.length && a.locks.trial && !a.locks.trial.passed ? (
            <Notice title="Reassessment Gate available">
              Locks 1 and 2 are open. Pass the trial and {a.nextRank}-Rank is yours, worth{' '}
              {a.locks.trial.xpOnPass} Hunter XP.
            </Notice>
          ) : null}
        </>
      ) : (
        <Panel tone="strong">
          <PanelTitle>S-RANK</PanelTitle>
          <p className="slr-pending">There is no higher rank. Nothing here can ever fall.</p>
        </Panel>
      )}

      <Panel>
        <PanelTitle right="last 30 days">AXP TREND</PanelTitle>
        <div className="slr-attr__trend" role="img" aria-label="Attribute XP over the last 30 days">
          {a.trend.map((p) => (
            <div
              key={p.day}
              className={`slr-attr__trend-bar${p.axp === 0 ? ' slr-attr__trend-bar--empty' : ''}`}
              style={{ height: `${Math.max(2, Math.round((p.axp / maxTrend) * 48))}px` }}
              title={`${p.day}: ${p.axp} AXP`}
            />
          ))}
        </div>
        <span className="slr-pending">
          Credited AXP only. Today appears once the day finalizes.
        </span>
      </Panel>
    </Screen>
  );
}
