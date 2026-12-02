// Board 5 · Trading Discipline dashboard. Discipline is the primary attribute, so this
// is the one tab that judges behaviour rather than counting activity.
import { Link } from '@tanstack/react-router';
import type { DisciplineDashboard as Dash } from '@slr/contracts';
import { Bar, Button, Eyebrow, Notice, Panel, PanelTitle, RankBadge, Screen, Stat } from '../../ui/primitives';
import { useDashboard } from './useDiscipline';
import './discipline.css';

const CELL_LABEL: Record<Dash['calendar'][number]['cell'], string> = {
  clean: 'Clean', no_trade: 'No-trade', minor: 'Minor slip', violation: 'Violation',
  unverified: 'Unverified', weekend: 'Weekend', weekend_incident: 'Weekend incident',
  rest: 'Rest day', holiday: 'Holiday', future: '',
};

const hhmm = (s: number) => `${String(Math.floor(s / 3600)).padStart(2, '0')}:${String(Math.floor((s % 3600) / 60)).padStart(2, '0')}`;
const dollars = (c: number) => `$${(c / 100).toFixed(c % 100 === 0 ? 0 : 2)}`;

export function DisciplineDashboard() {
  const q = useDashboard();

  if (q.isPending) {
    return (
      <Screen label="Discipline">
        <Eyebrow>[ SYSTEM ] DISCIPLINE · PRIMARY</Eyebrow>
        <Panel tone="muted"><p className="slr-pending">Loading…</p></Panel>
      </Screen>
    );
  }
  if (q.isError || !q.data) {
    return (
      <Screen label="Discipline">
        <Eyebrow>[ SYSTEM ] DISCIPLINE · PRIMARY</Eyebrow>
        <Panel tone="muted">
          <p style={{ margin: 0 }}>The System cannot reach the server.</p>
          <Button onClick={() => void q.refetch()}>TRY AGAIN</Button>
        </Panel>
      </Screen>
    );
  }

  const d = q.data as Dash;
  const t = d.today;

  return (
    <Screen label="Discipline">
      <Eyebrow>[ SYSTEM ] DISCIPLINE · PRIMARY</Eyebrow>

      <nav className="slr-dis__tabs" aria-label="Discipline views">
        <span className="slr-dis__tab slr-dis__tab--on" aria-current="page">DASHBOARD</span>
        <Link to="/discipline/progression" className="slr-dis__tab">PROGRESSION</Link>
        <Link to="/reports/weekly-review/$week" params={{ week: 'latest' }} className="slr-dis__tab">REVIEW</Link>
      </nav>

      <Panel tone="primary">
        <div className="slr-dis__rank">
          <RankBadge rank={d.rank.rank} size="md" />
          <div className="slr-dis__rank-stats">
            <Stat value={d.rank.stat} label="stat" />
            <Stat value={d.sessionStreak} label="session streak" />
            <Stat value={`${d.daysWithoutRevenge}d`} label="no revenge" />
          </div>
        </div>
      </Panel>

      {d.risk.riskReviewOutstanding ? (
        <Notice tone="warn" title="A risk review is outstanding">
          Complete it before your next session. Trading anyway is recorded as a risk-control
          bypass, a major risk-management violation — but reporting it honestly still keeps
          your Hunter streak.
        </Notice>
      ) : null}

      {t ? (
        <Panel tone="strong">
          <PanelTitle right={t.window.open && t.window.closesInSeconds != null ? `${hhmm(t.window.closesInSeconds)} left` : null}>
            {t.window.open ? 'TODAY · IN WINDOW' : 'TODAY'}
          </PanelTitle>
          <div className="slr-dis__today-meta">
            <span>{t.planSavedAt ? `Plan ✓ saved${t.planBeforeWindow ? ' before the window' : ''}` : 'Plan · not written'}</span>
            <span>{t.outcome ? `Report · ${t.outcome}` : 'Report · pending'}</span>
            <span>max Dollar SL {dollars(t.approvedDollarSlCents)}</span>
          </div>
          {t.outcome ? (
            <p className="slr-pending">
              Pending until the day finalizes at the end of tomorrow. Nothing is credited before then.
            </p>
          ) : null}
          <div className="slr-dis__today-actions">
            <Link to="/discipline/session/$date/trade" params={{ date: t.day }} className="slr-btn slr-btn--primary">
              {t.outcome ? 'EDIT REPORT' : 'REPORT SESSION'}
            </Link>
            {!t.outcome ? (
              <Link to="/discipline/session/$date/no-trade" params={{ date: t.day }} className="slr-btn slr-btn--ghost">
                NO TRADE
              </Link>
            ) : null}
          </div>
        </Panel>
      ) : (
        <Notice title="Non-trading day">
          No session, no journal due, no violations. A trade placed today is an off-schedule
          incident. <Link to="/discipline/incident">Report one →</Link>
        </Notice>
      )}

      {d.weeklyFocus ? (
        <Panel tone="dashed">
          <span className="slr-dis__eyebrow">THIS WEEK’S FOCUS</span>
          <span style={{ fontSize: 'var(--fs-body-lg)' }}>{d.weeklyFocus.text}</span>
          <span className="slr-pending">Set in Sunday’s review · graded next Sunday</span>
        </Panel>
      ) : null}

      <Panel>
        <PanelTitle right={
          d.adherence.allTime != null
            ? `last 7 ${d.adherence.last7 ?? '—'}% · all ${d.adherence.allTime}%`
            : 'no verified session yet'
        }>
          ADHERENCE
        </PanelTitle>
        {d.adherence.series.length ? (
          <div className="slr-dis__bars" role="img" aria-label="Adherence by session">
            {d.adherence.series.map((p) => (
              <div
                key={p.day}
                className={`slr-dis__bar slr-dis__bar--${p.percent === 100 ? 'full' : p.percent >= 85 ? 'high' : 'low'}`}
                style={{ height: `${Math.max(4, Math.round(p.percent * 0.56))}px` }}
                title={`${p.day}: ${p.percent}%`}
              />
            ))}
          </div>
        ) : (
          <p className="slr-pending">Adherence appears once a session has been verified.</p>
        )}
      </Panel>

      {/* Shown whenever there is anything to show. An off-schedule incident is a major
          violation, so it must stay visible even in a week with no broken rule in a
          session - which is exactly the week it is easiest to forget. */}
      {d.violationsByRule.length || d.offScheduleIncidents || d.unverifiedSessions ? (
        <Panel>
          <PanelTitle right="all verified sessions">VIOLATIONS BY RULE</PanelTitle>
          {d.violationsByRule.length === 0 ? (
            <p className="slr-pending">No rule broken in a verified session.</p>
          ) : null}
          {d.violationsByRule.map((r) => (
            <div key={r.id} className="slr-dis__rule">
              <span>{r.id}</span>
              <Bar percent={Math.min(100, r.count * 25)} height={8} tone={r.severity === 'major' ? 'warn' : 'accent'} />
              <span className="slr-dis__rule-n">{r.count}</span>
            </div>
          ))}
          <p className="slr-pending">
            {d.violationsByRule.length ? 'Orange = major · blue = minor · ' : ''}
            Off-schedule incidents: {d.offScheduleIncidents} (major) ·
            Unverified sessions: {d.unverifiedSessions} (not violations)
          </p>
        </Panel>
      ) : null}

      <Panel>
        <PanelTitle>RISK</PanelTitle>
        <div className="slr-dis__risk">
          <div className="slr-dis__tile">
            <span className="slr-dis__tile-label">Maximum approved Dollar SL</span>
            <span className="slr-dis__tile-value">{dollars(d.risk.approvedDollarSlCents)}</span>
            <span className="slr-dis__tile-note">Lower amounts are allowed.</span>
          </div>
          <div className="slr-dis__tile">
            <span className="slr-dis__tile-label">Max daily loss</span>
            <span className={`slr-dis__tile-value${d.risk.maxDailyLossCents == null ? ' slr-dis__tile-value--muted' : ''}`}>
              {d.risk.maxDailyLossCents == null ? 'Not set' : dollars(d.risk.maxDailyLossCents)}
            </span>
            <span className="slr-dis__tile-note">
              {d.risk.maxDailyLossCents == null ? 'locks scaling only' : 'R3c is active'}
            </span>
          </div>
        </div>
        {d.risk.weekDollarSlCents.length ? (
          <>
            <span className="slr-pending">This week’s trade Dollar SL</span>
            <div className="slr-dis__sl">
              {d.risk.weekDollarSlCents.map((c, i) => <span key={i} className="slr-dis__sl-chip">{dollars(c)}</span>)}
            </div>
          </>
        ) : null}
        <p className="slr-pending">
          Stops widened or removed: {d.risk.stopsWidened} · slippage recorded:{' '}
          {dollars(d.risk.slippageCents)} ({d.risk.slippageTrades} {d.risk.slippageTrades === 1 ? 'trade' : 'trades'}) ·
          risk overruns: {d.risk.overruns}
        </p>
      </Panel>

      <Panel>
        <PanelTitle>SESSIONS · LAST 3 WEEKS</PanelTitle>
        <div className="slr-cal__head">{['M', 'T', 'W', 'T', 'F', 'S', 'S'].map((x, i) => <span key={i}>{x}</span>)}</div>
        <div className="slr-cal">
          {d.calendar.map((c) => (
            <div key={c.day} className={`slr-cal__cell slr-cal__cell--${c.cell}`} title={`${c.day}${CELL_LABEL[c.cell] ? `: ${CELL_LABEL[c.cell]}` : ''}`} />
          ))}
        </div>
        <Link to="/discipline/incident" className="slr-dis__incident-link">
          Report a trade on a non-trading day →
        </Link>
      </Panel>

      {d.disciplineVsOutcome ? (
        <Panel>
          <PanelTitle>DISCIPLINE vs OUTCOME</PanelTitle>
          <div className="slr-dis__matrix">
            <div className="slr-dis__cell slr-dis__cell--good">Disciplined · win<br /><b>{d.disciplineVsOutcome.disciplinedWin}</b></div>
            <div className="slr-dis__cell slr-dis__cell--good slr-dis__cell--outline">
              Disciplined · loss<br /><b>{d.disciplineVsOutcome.disciplinedLoss}</b> <span className="slr-dis__tag">success</span>
            </div>
            <div className="slr-dis__cell slr-dis__cell--bad">
              Undisciplined · win<br /><b>{d.disciplineVsOutcome.undisciplinedWin}</b> <span className="slr-dis__tag slr-dis__tag--warn">still failure</span>
            </div>
            <div className="slr-dis__cell slr-dis__cell--bad">Undisciplined · loss<br /><b>{d.disciplineVsOutcome.undisciplinedLoss}</b></div>
          </div>
          <p className="slr-pending">Shown only when P&amp;L is logged. P&amp;L never affects XP, ranks or scaling.</p>
        </Panel>
      ) : null}
    </Screen>
  );
}
