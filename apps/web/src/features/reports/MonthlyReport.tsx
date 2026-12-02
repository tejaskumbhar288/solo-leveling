// The monthly report (D26, AC-58). A callout appears only above 8 Standard opportunities;
// below that the report says "Insufficient data" and names nothing.
import { Link, useParams } from '@tanstack/react-router';
import { useQuery } from '@tanstack/react-query';
import type { LedgerView, MonthlyReportView } from '@slr/contracts';
import { get } from '../../lib/api';
import { Bar, Eyebrow, Panel, PanelTitle, Screen } from '../../ui/primitives';
import './reports.css';

const lastDay = (month: string) => {
  const [y, m] = month.split('-').map(Number) as [number, number];
  return `${month}-${String(new Date(Date.UTC(y, m, 0)).getUTCDate()).padStart(2, '0')}`;
};

const SOURCE: Record<string, string> = {
  daily_quests: 'Daily quests', weekly_challenge: 'Weekly challenge', raid_clear: 'Raid Clear',
  achievement: 'Achievement', trial: 'Reassessment Trial', return: 'Return of the Hunter',
  revival: 'Revival bonus', correction: 'Correction',
};

export function MonthlyReport() {
  const { month } = useParams({ from: '/reports/monthly/$month' });
  const q = useQuery({
    queryKey: ['monthly', month],
    queryFn: () => get('monthlyReport', { params: { month } }),
    staleTime: 60_000,
  });
  const ledger = useQuery({
    queryKey: ['ledger', month],
    queryFn: () => get('ledger', { query: { from: `${month}-01`, to: lastDay(month), currency: 'HXP' } }),
    staleTime: 60_000,
  });

  if (q.isPending) {
    return <Screen label="Monthly report"><Panel tone="muted"><p className="slr-pending">Loading…</p></Panel></Screen>;
  }
  if (q.isError || !q.data) {
    return (
      <Screen label="Monthly report">
        <Panel tone="muted"><p style={{ margin: 0 }}>The System cannot reach the server.</p></Panel>
      </Screen>
    );
  }

  const m = q.data as MonthlyReportView;
  const l = ledger.data as LedgerView | undefined;
  const bySource = new Map<string, number>();
  for (const e of l?.entries ?? []) bySource.set(e.sourceType, (bySource.get(e.sourceType) ?? 0) + e.amount);
  const axp = Object.entries(m.axpByAttribute) as [string, number][];
  const peak = Math.max(1, ...axp.map(([, v]) => v));

  return (
    <Screen label="Monthly report">
      <div className="slr-rep__back">
        <Link to="/reports" aria-label="Back to reports" className="slr-rep__backlink">←</Link>
        <div>
          <Eyebrow>[ SYSTEM ] MONTHLY REPORT</Eyebrow>
          <h1 className="slr-rep__h1">{m.month}</h1>
        </div>
      </div>

      <Panel tone="strong">
        <div className="slr-tiles">
          <div className="slr-tile">
            <span className="slr-tile__label">Hunter XP</span>
            <span className="slr-tile__value">{m.hunterXp.toLocaleString('en-GB')}</span>
          </div>
          <div className="slr-tile">
            <span className="slr-tile__label">Level</span>
            <span className="slr-tile__value">{m.levelFrom} → {m.levelTo}</span>
          </div>
          <div className="slr-tile">
            <span className="slr-tile__label">Best streak</span>
            <span className="slr-tile__value">{m.bestStreak} d</span>
          </div>
          <div className="slr-tile">
            <span className="slr-tile__label">Raid Clears</span>
            <span className="slr-tile__value">{m.raidClears}</span>
          </div>
        </div>
        <p className="slr-pending">
          This report is a snapshot of what was credited. It is never recalculated in place:
          a late incident produces a new version beside it.
        </p>
      </Panel>

      <Panel>
        <PanelTitle>WHERE THE HUNTER XP CAME FROM</PanelTitle>
        {bySource.size === 0 ? <p className="slr-pending">Nothing was credited this month.</p> : null}
        {[...bySource].sort((a, b) => b[1] - a[1]).map(([source, amount]) => (
          <div key={source} className="slr-measure">
            <span>{SOURCE[source] ?? source}</span>
            <span className="slr-measure__value">{amount.toLocaleString('en-GB')} XP</span>
          </div>
        ))}
      </Panel>

      <Panel>
        <PanelTitle>AXP BY ATTRIBUTE</PanelTitle>
        {axp.map(([k, value]) => (
          <div key={k} className="slr-rep__axp">
            <div className="slr-measure">
              <span>{k}</span>
              <span className="slr-measure__value">{value.toLocaleString('en-GB')}</span>
            </div>
            <Bar percent={(value / peak) * 100} height={6} />
          </div>
        ))}
      </Panel>

      <Panel>
        <PanelTitle right="Standard or better">QUEST COMPLETION</PanelTitle>
        {m.standardCompletion.map((c) => (
          <div key={c.attribute} className="slr-measure">
            <span>{c.attribute}</span>
            <span className="slr-measure__value">{c.standardOrBetter} / {c.opportunities}</span>
          </div>
        ))}
      </Panel>

      <Panel tone="dashed">
        <PanelTitle>CALLOUTS</PanelTitle>
        <div className="slr-measure">
          <span>Most improved consistency</span>
          <span className="slr-measure__value">
            {m.mostImproved ? `${m.mostImproved.attribute} +${m.mostImproved.percentPoints} pts` : 'Insufficient data'}
          </span>
        </div>
        {m.mostImprovedNote ? <p className="slr-pending">{m.mostImprovedNote}</p> : null}
        <div className="slr-measure">
          <span>Most neglected</span>
          <span className="slr-measure__value">
            {m.mostNeglected ? `${m.mostNeglected.attribute} ${m.mostNeglected.percent}%` : 'Insufficient data'}
          </span>
        </div>
        {m.mostNeglectedNote ? <p className="slr-pending">{m.mostNeglectedNote}</p> : null}
      </Panel>
    </Screen>
  );
}
