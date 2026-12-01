// Board 2 · Character dashboard (Status). Renders GET /status and nothing else: every
// number here is credited by the server, and "today · in progress" is marked as such (D23).
import { Link } from '@tanstack/react-router';
import { useQuery } from '@tanstack/react-query';
import type { StatusView } from '@slr/contracts';
import { get } from '../../lib/api';
import { Bar, Button, Eyebrow, Panel, RankBadge, Screen, Stat } from '../../ui/primitives';
import './status.css';

const CAP_LABEL: Record<StatusView['cappedBy'], string> = {
  LEVEL: 'Level',
  MEDIAN: 'median attribute',
  WEAKEST: 'weakest attribute + 1',
  DIS: 'Discipline',
};

const ATTR_NAME = {
  STR: 'STRENGTH', COM: 'COMMUNICATION', INT: 'INTELLIGENCE', ANA: 'ANALYTICAL', DIS: 'DISCIPLINE',
} as const;

const hhmmss = (s: number) =>
  [Math.floor(s / 3600), Math.floor((s % 3600) / 60), s % 60]
    .map((n) => String(n).padStart(2, '0')).join(':');

export function StatusScreen() {
  const q = useQuery({
    queryKey: ['status'],
    queryFn: () => get('status'),
    // Credited values change only at finalization, so a minute of staleness is fine.
    staleTime: 60_000,
  });

  if (q.isPending) {
    return (
      <Screen label="Status">
        <Eyebrow>[ SYSTEM ] STATUS</Eyebrow>
        <Panel tone="muted"><p className="slr-pending">Loading your status…</p></Panel>
      </Screen>
    );
  }
  if (q.isError || !q.data) {
    return (
      <Screen label="Status">
        <Eyebrow>[ SYSTEM ] STATUS</Eyebrow>
        <Panel tone="muted">
          <p style={{ margin: 0 }}>The System cannot reach the server.</p>
          <p className="slr-pending">
            Nothing is lost: anything you log is kept on this device and sent when you reconnect.
          </p>
          <Button onClick={() => void q.refetch()}>TRY AGAIN</Button>
        </Panel>
      </Screen>
    );
  }

  const s = q.data as StatusView;
  const dis = s.attributes.find((a) => a.attribute === 'DIS');
  const others = s.attributes.filter((a) => a.attribute !== 'DIS');
  const multiplier = (s.streaks.hunterMultiplierBp / 100).toFixed(2);

  return (
    <Screen label="Status">
      <Eyebrow right={new Date(s.serverTime).toLocaleString('en-GB', { weekday: 'short', hour: '2-digit', minute: '2-digit' })}>
        [ SYSTEM ] STATUS
      </Eyebrow>

      {/* ---------- identity, level, Hunter Rank ---------- */}
      <Panel tone="strong">
        <div className="slr-status__head">
          <div>
            <h1 className="slr-status__name">{s.displayName.toUpperCase()}</h1>
            <div className="slr-status__title">
              <span className="slr-status__title-label">TITLE · COSMETIC</span>
              <span className="slr-status__title-value">{s.title ?? 'None equipped'}</span>
            </div>
          </div>
          <RankBadge rank={s.hunterRank} label="HUNTER RANK" caption="earned" />
        </div>

        <div className="slr-status__level">
          <span className="slr-status__level-label">LEVEL</span>
          <span className="slr-status__level-value">{s.level}</span>
          <span className="slr-status__level-xp">
            {s.xpIntoLevel} / {s.xpForLevel} Hunter XP
          </span>
        </div>
        <Bar percent={(s.xpIntoLevel / s.xpForLevel) * 100} />

        <p className="slr-status__cap">
          Hunter Rank capped by <strong>{CAP_LABEL[s.cappedBy]}</strong> ({s.hunterRank}).
          {s.nextHunterRank ? (
            <>
              {' '}Next Hunter Rank <strong>{s.nextHunterRank.rank}</strong> needs{' '}
              {s.nextHunterRank.needs.map((n, i) => (
                <span key={n.label} className={n.met ? 'slr-met' : undefined}>
                  {i > 0 ? ' · ' : ''}{n.label}
                </span>
              ))}
            </>
          ) : null}
        </p>
      </Panel>

      {/* ---------- Discipline: the primary attribute ---------- */}
      {dis ? (
        <Panel tone="primary" aria-label="Discipline, primary attribute">
          <div className="slr-eyebrow-row">
            <span className="slr-eyebrow" style={{ letterSpacing: 'var(--ls-label)' }}>PRIMARY ATTRIBUTE</span>
            <span className="slr-panel-title__right">Trading Rank = Discipline</span>
          </div>
          <div className="slr-status__dis">
            <RankBadge rank={dis.rank} size="lg" />
            <div className="slr-status__dis-body">
              <span className="slr-status__dis-name">DISCIPLINE</span>
              <span className="slr-status__dis-meta">
                STAT {dis.stat} · {dis.axp.toLocaleString('en-GB')}
                {dis.axpToNextRank != null ? ` / ${(dis.axp + dis.axpToNextRank).toLocaleString('en-GB')} AXP to ${s.nextHunterRank?.rank ?? 'next'}` : ' AXP'}
              </span>
              <Bar percent={dis.axpToNextRank != null ? (dis.axp / (dis.axp + dis.axpToNextRank)) * 100 : 100} height={6} />
            </div>
          </div>
          <div className="slr-status__tiles">
            <Stat value={s.streaks.discipline} label="session streak · finalized" />
            <Stat value={s.trading.approvedDollarSlCents / 100} label="max Dollar SL ($)" />
            <Stat value={s.streaks.bestHunter} label="best Hunter streak" />
          </div>
          <div className="slr-status__window">
            <div>
              <span className="slr-status__window-label">
                {s.trading.isTradingDay ? 'Trading day' : 'Non-trading day'}
                {s.trading.opensInSeconds != null ? ' · window opens in' : s.trading.closesInSeconds != null ? ' · window closes in' : ''}
              </span>
              {s.trading.opensInSeconds != null || s.trading.closesInSeconds != null ? (
                <span className="slr-status__window-clock">
                  {hhmmss(s.trading.opensInSeconds ?? s.trading.closesInSeconds ?? 0)}
                </span>
              ) : (
                <span className="slr-status__window-clock">{s.trading.windowStart}–{s.trading.windowEnd}</span>
              )}
            </div>
            <Link to="/discipline" className="slr-btn slr-btn--primary">
              {s.trading.planSaved ? 'REPORT SESSION' : 'WRITE PLAN'}
            </Link>
          </div>
        </Panel>
      ) : null}

      {/* ---------- the other four attributes ---------- */}
      <section className="slr-status__grid" aria-label="Other attributes">
        {others.map((a) => (
          <Link key={a.attribute} to="/attributes/$code" params={{ code: a.attribute }} className="slr-status__attr">
            <div className="slr-status__attr-head">
              <span className="slr-status__attr-name">{ATTR_NAME[a.attribute]}</span>
              <span className="slr-status__attr-rank">{a.rank}</span>
            </div>
            <span className="slr-status__attr-stat">{a.stat}</span>
            <Bar percent={a.axpToNextRank != null ? (a.axp / (a.axp + a.axpToNextRank)) * 100 : 100} height={4} />
            <span className="slr-status__attr-note">{a.note}</span>
          </Link>
        ))}
      </section>

      {/* ---------- System Analysis ---------- */}
      {s.analysis.headline ? (
        <Link to="/reports/analysis" className="slr-status__analysis">
          <span className="slr-eyebrow" style={{ letterSpacing: 'var(--ls-label)' }}>
            SYSTEM ANALYSIS · {s.analysis.findings} FINDINGS · {s.analysis.awaitingData} AWAITING DATA
          </span>
          <span>{s.analysis.headline}</span>
          <span className="slr-status__analysis-more">Open System Analysis →</span>
        </Link>
      ) : null}

      {/* ---------- streaks: finalized, plus today in progress (D23) ---------- */}
      <Panel>
        <div className="slr-status__streaks">
          <div>
            <span className="slr-status__streak-label">Hunter streak · finalized</span>
            <span className="slr-status__streak-value">
              {s.streaks.hunter} days <span className="slr-status__mult">×{multiplier} Hunter XP</span>
            </span>
          </div>
          <div className="slr-status__streaks-right">
            <span className="slr-status__streak-label">Today · in progress</span>
            <span className="slr-status__streak-value">
              {s.today.questsAtMinOrBetter} / {s.today.questCount}
            </span>
          </div>
        </div>
      </Panel>

      <Link to="/quests" className="slr-btn slr-btn--cta">OPEN QUEST BOARD</Link>
    </Screen>
  );
}
