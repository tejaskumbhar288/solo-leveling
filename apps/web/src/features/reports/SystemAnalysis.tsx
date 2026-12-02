// Board 9b · System Analysis.
//
// The screen's whole job is to show a conclusion only when the evidence is there. Every
// card carries its sample, its period and the minimum it needs, and a finding below that
// minimum says "Insufficient data" rather than guessing. Nothing here changes Hunter XP,
// AXP, streaks or ranks.
import { useQuery } from '@tanstack/react-query';
import type { AnalysisFinding, AnalysisView } from '@slr/contracts';
import { get } from '../../lib/api';
import { Eyebrow, Notice, Panel, PanelTitle, Screen } from '../../ui/primitives';
import { ReportsNav } from './ReportsNav';
import './reports.css';

const STATUS_TEXT: Record<AnalysisFinding['status'], string> = {
  needs_attention: 'NEEDS ATTENTION',
  insufficient_data: 'INSUFFICIENT DATA',
  record: 'RECORD',
  improving: 'IMPROVING',
  declining: 'DECLINING',
};

export function SystemAnalysis() {
  const q = useQuery({ queryKey: ['analysis'], queryFn: () => get('analysis'), staleTime: 60_000 });

  if (q.isPending) {
    return <Screen label="System Analysis"><Panel tone="muted"><p className="slr-pending">Loading…</p></Panel></Screen>;
  }
  if (q.isError || !q.data) {
    return (
      <Screen label="System Analysis">
        <Panel tone="muted"><p style={{ margin: 0 }}>The System cannot reach the server.</p></Panel>
      </Screen>
    );
  }

  const v = q.data as AnalysisView;

  return (
    <Screen label="System Analysis">
      <Eyebrow>[ SYSTEM ] REPORTS</Eyebrow>
      <ReportsNav current="analysis" />

      <Panel tone="strong">
        <PanelTitle right="rule-based">SYSTEM ANALYSIS</PanelTitle>
        <p className="slr-pending">
          Updated {new Date(v.updatedAt).toLocaleString('en-GB')} · history since {v.historySince}
        </p>
        <div className="slr-tiles">
          <div className="slr-tile">
            <span className="slr-tile__value">{v.needsAttention}</span>
            <span className="slr-tile__label">need attention</span>
          </div>
          <div className="slr-tile">
            <span className="slr-tile__value slr-tile__value--muted">{v.insufficientData}</span>
            <span className="slr-tile__label">insufficient data</span>
          </div>
        </div>
        <p className="slr-pending">
          Trend findings compare two equal windows. Until both windows meet their minimum
          sample, the System shows “Insufficient data” instead of a conclusion.
        </p>
      </Panel>

      {v.findings.map((f) => <FindingCard key={f.id} f={f} />)}

      <Notice title="">
        Findings never change Hunter XP, AXP, streaks or ranks. Suggested quests are optional.
      </Notice>
    </Screen>
  );
}

function FindingCard({ f }: { f: AnalysisFinding }) {
  const quiet = f.status === 'insufficient_data';
  return (
    <Panel tone={quiet ? 'quiet' : 'dashed'} className="slr-an__card">
      <div className="slr-an__head">
        <span className="slr-an__attr">{f.attribute}</span>
        <span className={`slr-an__status${quiet ? ' slr-an__status--quiet' : ''}`}>{STATUS_TEXT[f.status]}</span>
      </div>
      <h2 className="slr-an__title">{f.title}</h2>
      <p className="slr-an__evidence">{f.evidence}</p>
      <dl className="slr-an__meta">
        <div><dt>Sample</dt><dd>{f.sample}</dd></div>
        <div><dt>Period</dt><dd>{f.period}</dd></div>
        <div><dt>Minimum</dt><dd>{f.minimum}</dd></div>
      </dl>
      {f.suggestion ? (
        <p className="slr-an__suggest">Suggested: {f.suggestion} — optional, and worth no extra XP.</p>
      ) : null}
    </Panel>
  );
}
