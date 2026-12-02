// Board 9 · Achievements and statistics.
//
// Two tabs on one screen. The wording that matters: an achievement is never tied to a
// Dollar SL, a tier or profit; a title is cosmetic; and an achievement invalidated by a
// late-reported incident keeps its unlock date and its Hunter XP (D29, D34).
import { useState } from 'react';
import { Link } from '@tanstack/react-router';
import { useQuery } from '@tanstack/react-query';
import type { AchievementView, AchievementsView, MonthlyReportView, StatusView } from '@slr/contracts';
import { get } from '../../lib/api';
import { Bar, Eyebrow, Notice, Panel, PanelTitle, Screen } from '../../ui/primitives';
import { ReportsNav } from './ReportsNav';
import './reports.css';

const DISCIPLINE_CODES = new Set([
  'MASTER_OF_DISCIPLINE', 'EMOTIONLESS_HUNTER', 'RULE_KEEPER',
  'PATIENT_HUNTER_I', 'PATIENT_HUNTER_II', 'PATIENT_HUNTER_III',
  'UNBROKEN_WEEKS_I', 'UNBROKEN_WEEKS_II', 'UNBROKEN_WEEKS_III', 'PLANNED_HUNTER',
]);

const STATUS_LABEL: Record<string, string> = {
  valid: '',
  historically_invalidated: 'HISTORICALLY INVALIDATED',
  restored: 'RESTORED',
};

export function ReportsScreen() {
  const [tab, setTab] = useState<'ach' | 'stats'>('ach');
  const q = useQuery({ queryKey: ['achievements'], queryFn: () => get('achievements'), staleTime: 60_000 });

  if (q.isPending) {
    return <Screen label="Reports"><Panel tone="muted"><p className="slr-pending">Loading…</p></Panel></Screen>;
  }
  if (q.isError || !q.data) {
    return (
      <Screen label="Reports">
        <Panel tone="muted"><p style={{ margin: 0 }}>The System cannot reach the server.</p></Panel>
      </Screen>
    );
  }

  const v = q.data as AchievementsView;
  const discipline = v.achievements.filter((a) => DISCIPLINE_CODES.has(a.code));
  const general = v.achievements.filter((a) => !DISCIPLINE_CODES.has(a.code));

  return (
    <Screen label="Achievements and statistics">
      <Eyebrow>[ SYSTEM ] REPORTS</Eyebrow>
      <ReportsNav current="achievements" />

      <div className="slr-segnav" role="tablist" aria-label="Report view">
        <button
          type="button" role="tab" id="tab-ach" aria-controls="panel-reports"
          aria-selected={tab === 'ach'}
          className={`slr-segnav__item${tab === 'ach' ? ' slr-segnav__item--on' : ''}`}
          onClick={() => setTab('ach')}
        >ACHIEVEMENTS</button>
        <button
          type="button" role="tab" id="tab-stats" aria-controls="panel-reports"
          aria-selected={tab === 'stats'}
          className={`slr-segnav__item${tab === 'stats' ? ' slr-segnav__item--on' : ''}`}
          onClick={() => setTab('stats')}
        >STATISTICS</button>
      </div>

      <div
        id="panel-reports"
        role="tabpanel"
        aria-labelledby={tab === 'ach' ? 'tab-ach' : 'tab-stats'}
        className="slr-rep__panel"
      >
        {tab === 'ach' ? <Achievements v={v} discipline={discipline} general={general} /> : <Statistics />}
      </div>
    </Screen>
  );
}

function Achievements({ v, discipline, general }: {
  v: AchievementsView; discipline: AchievementView[]; general: AchievementView[];
}) {
  return (
    <>
      <Panel tone="strong">
        <div className="slr-tiles">
          <div className="slr-tile">
            <span className="slr-tile__label">Unlocked</span>
            <span className="slr-tile__value">{v.unlocked} / {v.total}</span>
          </div>
          <div className="slr-tile">
            <span className="slr-tile__label">Equipped title · cosmetic</span>
            <span className={`slr-tile__value${v.equippedTitle ? '' : ' slr-tile__value--muted'}`}>
              {v.equippedTitle ?? 'None'}
            </span>
          </div>
        </div>
        <p className="slr-pending">
          Rewards: Common 25 · Rare 50 · Epic 100 Hunter XP. Achievements never give AXP and
          are never multiplied.
        </p>
      </Panel>

      <Panel>
        <PanelTitle right={`${discipline.filter((a) => a.unlockedOn).length} / ${discipline.length}`}>DISCIPLINE</PanelTitle>
        {discipline.map((a) => <Card key={a.code} a={a} />)}
      </Panel>

      <Panel>
        <PanelTitle right={`${general.filter((a) => a.unlockedOn).length} / ${general.length}`}>GENERAL</PanelTitle>
        <div className="slr-rep__grid">
          {general.map((a) => (
            <div key={a.code} className={`slr-rep__chipcard${a.unlockedOn ? ' slr-rep__chipcard--on' : ''}`}>
              <span className="slr-rep__chipname">{a.unlockedOn ? '✓ ' : ''}{a.name}</span>
              <span className="slr-rep__chipnote">{a.condition}</span>
            </div>
          ))}
        </div>
      </Panel>

      <Notice title="">
        No achievement is ever tied to Dollar SL, tier changes or profit. If a late-reported
        incident means an achievement’s criteria no longer hold, it is tagged{' '}
        <b>HISTORICALLY INVALIDATED</b>. It keeps its unlock date, and its Hunter XP is never
        taken back.
      </Notice>
    </>
  );
}

function Card({ a }: { a: AchievementView }) {
  const status = a.status && a.status !== 'valid' ? STATUS_LABEL[a.status] : '';
  return (
    <div className={`slr-rep__card${a.unlockedOn ? ' slr-rep__card--on' : ''}`}>
      <div className="slr-rep__cardhead">
        <span className="slr-rep__name">{a.unlockedOn ? '✓ ' : ''}{a.name}</span>
        <span className={`slr-rep__tier slr-rep__tier--${a.tier.toLowerCase()}`}>{a.tier.toUpperCase()}</span>
      </div>
      <span className="slr-rep__cond">{a.condition}</span>
      {a.progress ? (
        <>
          <div className="slr-measure">
            <span className="slr-rep__cond">in progress</span>
            <span className="slr-measure__value">{a.progress.current} / {a.progress.required}</span>
          </div>
          <Bar percent={(a.progress.current / a.progress.required) * 100} height={6} />
        </>
      ) : null}
      {a.unlockedOn ? (
        <span className="slr-pending">
          Unlocked {a.unlockedOn} · {a.xp} Hunter XP{a.title ? ` · title “${a.title}”` : ''}
        </span>
      ) : null}
      {status ? (
        <span className="slr-rep__invalid">
          {status} — the unlock date and the Hunter XP stay exactly as they were.
        </span>
      ) : null}
    </div>
  );
}

function Statistics() {
  const month = new Date().toISOString().slice(0, 7);
  const r = useQuery({
    queryKey: ['monthly', month],
    queryFn: () => get('monthlyReport', { params: { month } }),
    staleTime: 60_000,
  });
  const s = useQuery({ queryKey: ['status'], queryFn: () => get('status'), staleTime: 60_000 });

  if (r.isPending) return <Panel tone="muted"><p className="slr-pending">Loading…</p></Panel>;
  if (r.isError || !r.data) {
    return <Panel tone="muted"><p style={{ margin: 0 }}>The System cannot reach the server.</p></Panel>;
  }

  const m = r.data as MonthlyReportView;
  const st = s.data as StatusView | undefined;
  const axp = Object.entries(m.axpByAttribute) as [string, number][];
  const peak = Math.max(800, ...axp.map(([, v]) => v));

  return (
    <>
      <Panel tone="strong">
        <div className="slr-tiles">
          <div className="slr-tile">
            <span className="slr-tile__label">Hunter XP · {m.month}</span>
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
            <span className="slr-tile__label">Weekly Raid Clears</span>
            <span className="slr-tile__value">{m.raidClears}</span>
          </div>
        </div>
      </Panel>

      <Panel>
        <PanelTitle right={st ? `Hunter Rank ${st.hunterRank}` : undefined}>
          HUNTER BALANCE · AXP THIS MONTH
        </PanelTitle>
        {axp.map(([k, value]) => (
          <div key={k} className="slr-rep__axp">
            <div className="slr-measure">
              <span>{k}</span>
              <span className="slr-measure__value">{value.toLocaleString('en-GB')}</span>
            </div>
            <Bar percent={(value / peak) * 100} height={6} />
          </div>
        ))}
        <p className="slr-pending">D-Rank needs 600 AXP.</p>
      </Panel>

      <Panel>
        <PanelTitle>QUESTS AT STANDARD OR BETTER</PanelTitle>
        {m.standardCompletion.map((c) => (
          <div key={c.attribute} className="slr-measure">
            <span>{c.attribute}</span>
            <span className="slr-measure__value">{c.standardOrBetter} / {c.opportunities}</span>
          </div>
        ))}
      </Panel>

      <Panel tone="dashed">
        <PanelTitle>MOST IMPROVED CONSISTENCY</PanelTitle>
        <p style={{ margin: 0, fontSize: 'var(--fs-body)' }}>
          {m.mostImproved
            ? `${m.mostImproved.attribute} · +${m.mostImproved.percentPoints} points against last month`
            : (m.mostImprovedNote ?? 'Insufficient data')}
        </p>
        <PanelTitle>MOST NEGLECTED</PanelTitle>
        <p style={{ margin: 0, fontSize: 'var(--fs-body)' }}>
          {m.mostNeglected
            ? `${m.mostNeglected.attribute} · ${m.mostNeglected.percent}% Standard completion (of ${m.mostNeglected.of} opportunities)`
            : (m.mostNeglectedNote ?? 'Insufficient data')}
        </p>
      </Panel>

      <Link to="/reports/monthly/$month" params={{ month: m.month }} className="slr-btn slr-btn--ghost">
        OPEN MONTHLY REPORT
      </Link>
    </>
  );
}
