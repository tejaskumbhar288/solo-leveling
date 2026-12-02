// History: a month of days, and one day in full.
//
// Everything here is read from what was credited at finalization. A day still open
// shows no numbers at all rather than a preview — a figure on a history screen reads
// as settled, and only a finalized day's is (D23).
import { Link, useParams, useSearch } from '@tanstack/react-router';
import { useQuery } from '@tanstack/react-query';
import type { DayHistoryView } from '@slr/contracts';
import { get } from '../../lib/api';
import { Bar, Eyebrow, Panel, PanelTitle, Screen } from '../../ui/primitives';
import './history.css';

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December'];

const monthName = (m: string) => {
  const [y, mm] = m.split('-').map(Number) as [number, number];
  return `${MONTHS[mm - 1] ?? m} ${y}`;
};
const shift = (m: string, by: number) => {
  const [y, mm] = m.split('-').map(Number) as [number, number];
  const d = new Date(Date.UTC(y, mm - 1 + by, 1));
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`;
};
const thisMonth = () => new Date().toISOString().slice(0, 7);

const OUTCOME: Record<string, string> = {
  clean: 'Clean', disciplined: 'Disciplined', minor: 'Minor violation',
  major: 'Major violation', unverified: 'Unverified', patient: 'Patient Hunter',
  no_trade: 'No trade',
};

export function HistoryScreen() {
  const { month = thisMonth() } = useSearch({ from: '/history' });
  const q = useQuery({
    queryKey: ['history', month],
    queryFn: () => get('history', { query: { month } }),
    staleTime: 60_000,
  });

  const days = q.data?.days ?? [];
  const finalized = days.filter((d) => d.finalized);
  const credited = finalized.reduce((n, d) => n + d.creditedHunterXp, 0);
  const peak = Math.max(1, ...finalized.map((d) => d.creditedHunterXp));

  return (
    <Screen label="History">
      <Eyebrow>[ SYSTEM ] HISTORY</Eyebrow>

      <nav className="slr-hist__months" aria-label="Choose a month">
        <Link to="/history" search={{ month: shift(month, -1) }} className="slr-hist__step" aria-label="Previous month">←</Link>
        <span className="slr-hist__month">{monthName(month)}</span>
        <Link to="/history" search={{ month: shift(month, 1) }} className="slr-hist__step" aria-label="Next month">→</Link>
      </nav>

      {q.isPending ? <Panel tone="muted"><p className="slr-pending">Loading…</p></Panel> : null}
      {q.isError ? (
        <Panel tone="muted"><p style={{ margin: 0 }}>The System cannot reach the server.</p></Panel>
      ) : null}

      {q.isSuccess && days.length === 0 ? (
        <Panel tone="dashed">
          <p style={{ margin: 0 }}>No days in {monthName(month)}. The System records a day the first time you open the app on it.</p>
        </Panel>
      ) : null}

      {finalized.length > 0 ? (
        <Panel tone="strong">
          <div className="slr-tiles">
            <div className="slr-tile">
              <span className="slr-tile__label">Days finalized</span>
              <span className="slr-tile__value">{finalized.length}</span>
            </div>
            <div className="slr-tile">
              <span className="slr-tile__label">Hunter XP credited</span>
              <span className="slr-tile__value">{credited.toLocaleString('en-GB')}</span>
            </div>
          </div>
        </Panel>
      ) : null}

      {days.length > 0 ? (
        <Panel>
          <PanelTitle right="credited">DAYS</PanelTitle>
          {days.map((d) => (
            <Link key={d.day} to="/history/$date" params={{ date: d.day }} className="slr-hist__row">
              <div className="slr-hist__rowhead">
                <span className="slr-hist__day">{d.day.slice(8)} · {d.day}</span>
                <span className={`slr-hist__xp${d.finalized ? '' : ' slr-hist__xp--open'}`}>
                  {d.finalized ? `${d.creditedHunterXp} XP` : 'open'}
                </span>
              </div>
              <Bar percent={d.finalized ? (d.creditedHunterXp / peak) * 100 : 0} height={4} />
              <span className="slr-hist__tags">
                {d.dayType === 'rest' ? 'Rest day · streaks frozen' : d.dayType}
                {d.sessionOutcome ? ` · ${OUTCOME[d.sessionOutcome] ?? d.sessionOutcome}` : ''}
              </span>
            </Link>
          ))}
        </Panel>
      ) : null}
    </Screen>
  );
}

export function DayScreen() {
  const { date } = useParams({ from: '/history/$date' });
  const q = useQuery({ queryKey: ['day', date], queryFn: () => get('day', { params: { date } }) });

  if (q.isPending) {
    return <Screen label="Day"><Panel tone="muted"><p className="slr-pending">Loading…</p></Panel></Screen>;
  }
  if (q.isError || !q.data) {
    return (
      <Screen label="Day">
        <Panel tone="muted"><p style={{ margin: 0 }}>The System has no record of {date}.</p></Panel>
      </Screen>
    );
  }

  const d = q.data as DayHistoryView;
  const axp = Object.entries(d.creditedAxp) as [string, number][];
  const amended = d.originalSessionOutcome !== null && d.originalSessionOutcome !== d.sessionOutcome;

  return (
    <Screen label={`Day ${d.day}`}>
      <div className="slr-hist__back">
        <Link to="/history" aria-label="Back to history" className="slr-hist__backlink">←</Link>
        <div>
          <Eyebrow>[ SYSTEM ] DAY</Eyebrow>
          <h1 className="slr-hist__h1">{d.day}</h1>
        </div>
      </div>

      {!d.finalized ? (
        <Panel tone="dashed">
          <PanelTitle>STILL OPEN</PanelTitle>
          <p style={{ margin: 0 }}>
            This day has not finalized, so nothing has been credited yet. The System shows
            no figures here until it has.
          </p>
        </Panel>
      ) : null}

      {d.breakdown ? (
        <Panel tone="strong">
          <PanelTitle right={`${d.breakdown.total} XP`}>HOW THE DAY WAS PAID</PanelTitle>
          <div className="slr-measure"><span>Base from quests</span><span className="slr-measure__value">{d.breakdown.base}</span></div>
          <div className="slr-measure"><span>Clear Bonus</span><span className="slr-measure__value">{d.breakdown.clear}</span></div>
          <div className="slr-measure">
            <span>Streak multiplier</span>
            <span className="slr-measure__value">×{(d.breakdown.multiplierBp / 100).toFixed(2)}</span>
          </div>
          <div className="slr-measure">
            <span>Credited, rounded half up</span>
            <span className="slr-measure__value">{d.breakdown.total}</span>
          </div>
          <p className="slr-pending">
            Credited once and never re-paid. A correction can only add.
          </p>
        </Panel>
      ) : null}

      {axp.length > 0 ? (
        <Panel>
          <PanelTitle right="never multiplied">AXP CREDITED</PanelTitle>
          {axp.map(([k, v]) => (
            <div key={k} className="slr-measure"><span>{k}</span><span className="slr-measure__value">{v}</span></div>
          ))}
        </Panel>
      ) : null}

      <Panel>
        <PanelTitle>THE DAY</PanelTitle>
        <div className="slr-measure">
          <span>Type</span>
          <span className="slr-measure__value">{d.dayType === 'rest' ? 'Rest · streaks frozen' : d.dayType}</span>
        </div>
        {d.sessionOutcome ? (
          <div className="slr-measure">
            <span>Trading session</span>
            <span className="slr-measure__value">{OUTCOME[d.sessionOutcome] ?? d.sessionOutcome}</span>
          </div>
        ) : null}
        {amended ? (
          <p className="slr-hist__amended">
            First recorded as {OUTCOME[d.originalSessionOutcome!] ?? d.originalSessionOutcome}, and
            restated after a late report. The Hunter XP credited on the day was not taken back.
          </p>
        ) : null}
        {Object.keys(d.tiers).length > 0 ? (
          <div className="slr-hist__tiers">
            {(Object.entries(d.tiers) as [string, number][]).map(([k, t]) => (
              <span key={k} className={`slr-hist__tier slr-hist__tier--t${t}`}>{k} {t}</span>
            ))}
          </div>
        ) : null}
      </Panel>
    </Screen>
  );
}
