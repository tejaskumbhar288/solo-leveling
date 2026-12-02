// Board 10 · Profile and settings.
//
// Two things this screen has to say plainly, because they are the difference between a
// settings page and a way around the System's own safeguards:
//   1. a change applies from TOMORROW (FR-02), so nothing already credited can move;
//   2. the approved Dollar SL is not a number you edit here (AC-30) — a higher one is a
//      permission that goes through the scaling flow, and a title is cosmetic.
import { useState } from 'react';
import { Link } from '@tanstack/react-router';
import { useQuery } from '@tanstack/react-query';
import type { QuestTargets, RuleInput, SettingsView, StatusView } from '@slr/contracts';
import { get } from '../../lib/api';
import { Button, Eyebrow, Notice, Panel, PanelTitle, RankBadge, Screen } from '../../ui/primitives';
import { DAY_LETTERS, dollars, problemDetail, toCents, useLimitCommand, useSettings, useSettingsCommand } from './useSettings';
import { DataPanel } from './DataPanel';
import { usePush } from './usePush';
import { env } from '../../lib/env';
import './profile.css';

export function ProfileScreen() {
  const q = useSettings();
  const status = useQuery({ queryKey: ['status'], queryFn: () => get('status'), staleTime: 60_000 });

  if (q.isPending) {
    return <Screen label="Profile"><Panel tone="muted"><p className="slr-pending">Loading…</p></Panel></Screen>;
  }
  if (q.isError || !q.data) {
    return (
      <Screen label="Profile">
        <Panel tone="muted">
          <p style={{ margin: 0 }}>The System cannot reach the server.</p>
          <Button onClick={() => void q.refetch()}>TRY AGAIN</Button>
        </Panel>
      </Screen>
    );
  }

  const s = q.data as SettingsView;
  const st = status.data as StatusView | undefined;

  return (
    <Screen label="Profile and settings">
      <Eyebrow>[ SYSTEM ] PROFILE</Eyebrow>

      <Panel tone="strong" className="slr-prof__head">
        <div>
          <h1 className="slr-prof__name">{s.displayName.toUpperCase()}</h1>
          <p className="slr-prof__sub">
            {st ? `Level ${st.level} · ` : ''}{s.general.tz}
            {s.equippedTitle ? ` · ${s.equippedTitle.name}` : ''}
          </p>
        </div>
        <RankBadge rank={st?.hunterRank ?? '—'} size="md" label="HUNTER RANK" />
      </Panel>

      {s.pendingFrom ? (
        <Notice title={`Pending from ${s.pendingFrom}`}>
          A setting you changed takes effect at the next 03:00. Until then today keeps the
          settings it opened with — that is why nothing already credited can move.
        </Notice>
      ) : null}

      <TitlePanel s={s} />
      <SchedulePanel s={s} />
      <TierPanel s={s} />
      <LimitPanel s={s} />
      <TargetsPanel s={s} />
      <RestPanel s={s} />
      <BaselinePanel s={s} />
      <RulePanel s={s} />
      <RemindersPanel s={s} />
      <HolidayPanel s={s} />
      <DataPanel />
    </Screen>
  );
}

/** Every panel says when its change applies, in the wording of the board. */
function Group({ title, note, children }: { title: string; note?: string; children: React.ReactNode }) {
  return (
    <Panel>
      <PanelTitle right={note}>{title}</PanelTitle>
      {children}
    </Panel>
  );
}

function SaveRow({ busy, error, onSave, label = 'SAVE' }: {
  busy: boolean; error: string | null; onSave: () => void; label?: string;
}) {
  return (
    <>
      {error ? <Notice tone="warn" title="Not saved">{error}</Notice> : null}
      <Button onClick={onSave} disabled={busy}>{busy ? 'SAVING…' : label}</Button>
    </>
  );
}

// ---------- identity ----------

function TitlePanel({ s }: { s: SettingsView }) {
  const equip = useSettingsCommand('equipTitle');
  const [error, setError] = useState<string | null>(null);

  const pick = async (code: string | null) => {
    setError(null);
    try { await equip.mutateAsync({ code }); } catch (e) { setError(problemDetail(e) ?? 'That could not be saved.'); }
  };

  return (
    <Group title="EQUIPPED TITLE" note="cosmetic · never a rank">
      <div className="slr-chips__row">
        <button
          type="button"
          aria-pressed={s.equippedTitle === null}
          className={`slr-chip${s.equippedTitle === null ? ' slr-chip--on' : ''}`}
          onClick={() => void pick(null)}
        >NONE</button>
        {s.availableTitles.map((t) => (
          <button
            key={t.code}
            type="button"
            aria-pressed={s.equippedTitle?.code === t.code}
            className={`slr-chip${s.equippedTitle?.code === t.code ? ' slr-chip--on' : ''}`}
            onClick={() => void pick(t.code)}
          >{t.name.toUpperCase()}</button>
        ))}
      </div>
      <p className="slr-pending">
        {s.availableTitles.length
          ? 'A title changes nothing: it earns no XP and caps no rank.'
          : 'Titles come from achievements. None is unlocked yet, and none is needed.'}
      </p>
      {error ? <Notice tone="warn" title="Not saved">{error}</Notice> : null}
    </Group>
  );
}

// ---------- trading schedule ----------

function SchedulePanel({ s }: { s: SettingsView }) {
  const save = useSettingsCommand('setSchedule');
  const [weekdays, setWeekdays] = useState<number[]>(s.schedule.weekdays);
  const [start, setStart] = useState(s.schedule.windowStart);
  const [end, setEnd] = useState(s.schedule.windowEnd);
  const [error, setError] = useState<string | null>(null);

  const toggle = (iso: number) =>
    setWeekdays((w) => (w.includes(iso) ? w.filter((d) => d !== iso) : [...w, iso].sort()));

  const send = async () => {
    setError(null);
    try {
      await save.mutateAsync({ weekdays, windowStart: start, windowEnd: end });
    } catch (e) { setError(problemDetail(e) ?? 'That could not be saved.'); }
  };

  return (
    <Group title="TRADING SCHEDULE" note="applies from tomorrow">
      <div className="slr-prof__days" role="group" aria-label="Trading days">
        {DAY_LETTERS.map((letter, i) => {
          const iso = i + 1;
          const on = weekdays.includes(iso);
          return (
            <button
              key={iso}
              type="button"
              aria-label={`Trading day ${iso}`}
              aria-pressed={on}
              className={`slr-prof__day${on ? ' slr-prof__day--on' : ''}`}
              onClick={() => toggle(iso)}
            >{letter}</button>
          );
        })}
      </div>
      <div className="slr-tiles">
        <label className="slr-field">
          <span className="slr-field__label">Window opens</span>
          <input className="slr-input" type="time" value={start} onChange={(e) => setStart(e.target.value)} />
        </label>
        <label className="slr-field">
          <span className="slr-field__label">Window closes</span>
          <input className="slr-input" type="time" value={end} onChange={(e) => setEnd(e.target.value)} />
        </label>
      </div>
      <div className="slr-measure">
        <span>Day reset</span>
        <span className="slr-measure__value">{s.general.resetTime} · late journals stay with the session</span>
      </div>
      <p className="slr-pending">
        A day outside this schedule is a non-trading day: no Discipline session is expected,
        and trading on one is an off-schedule incident, not a session.
      </p>
      <SaveRow busy={save.isPending} error={error} onSave={() => void send()} />
    </Group>
  );
}

// ---------- Dollar SL tiers ----------

function TierPanel({ s }: { s: SettingsView }) {
  const save = useSettingsCommand('setTiers');
  const [draft, setDraft] = useState(() => s.risk.tiers.map((t) => ({
    ...t,
    sl: t.dollarSlCents == null ? '' : String(t.dollarSlCents / 100),
    mdl: t.maxDailyLossCents == null ? '' : String(t.maxDailyLossCents / 100),
  })));
  const [error, setError] = useState<string | null>(null);

  const set = (tierNo: number, k: 'sl' | 'mdl', v: string) =>
    setDraft((d) => d.map((t) => (t.tierNo === tierNo ? { ...t, [k]: v } : t)));

  const send = async () => {
    setError(null);
    try {
      await save.mutateAsync({
        tiers: draft.map((t) => ({
          tierNo: t.tierNo,
          dollarSlCents: t.sl.trim() === '' ? null : toCents(t.sl),
          maxDailyLossCents: t.mdl.trim() === '' ? null : toCents(t.mdl),
          requiredRank: t.requiredRank,
          consistencySessions: t.consistencySessions,
        })),
      });
    } catch (e) { setError(problemDetail(e) ?? 'That could not be saved.'); }
  };

  return (
    <Group title="DOLLAR SL TIERS" note="raising = scaling flow">
      <Notice title={`You are on Tier ${s.risk.tierNo}: maximum ${dollars(s.risk.approvedDollarSlCents)}`}>
        Lower amounts are always allowed. This is the planned risk at entry; slippage can
        exceed it and is not a violation. Raising the tier you are on is not a setting —
        it goes through the assessment, 24 hours of cooling-off and your explicit approval.
      </Notice>

      {draft.map((t) => {
        const current = t.tierNo === s.risk.tierNo;
        return (
          <div key={t.tierNo} className={`slr-prof__tier${current ? ' slr-prof__tier--on' : ''}`}>
            <div className="slr-measure">
              <span>Tier {t.tierNo}{current ? ' · current' : ''}</span>
              <span className="slr-measure__value">needs {t.requiredRank}-Rank · {t.consistencySessions} sessions</span>
            </div>
            <div className="slr-tiles">
              <label className="slr-field">
                <span className="slr-field__label">Dollar SL</span>
                <input
                  className="slr-input slr-input--num"
                  inputMode="decimal"
                  aria-label={`Tier ${t.tierNo} Dollar SL`}
                  placeholder="not set"
                  value={t.sl}
                  readOnly={current}
                  onChange={(e) => set(t.tierNo, 'sl', e.target.value)}
                />
              </label>
              <label className="slr-field">
                <span className="slr-field__label">Max daily loss at that tier</span>
                <input
                  className="slr-input slr-input--num"
                  inputMode="decimal"
                  aria-label={`Tier ${t.tierNo} max daily loss`}
                  placeholder="not set"
                  value={t.mdl}
                  onChange={(e) => set(t.tierNo, 'mdl', e.target.value)}
                />
              </label>
            </div>
            {current ? (
              <p className="slr-pending">
                The tier you are on is read-only here. {dollars(s.risk.approvedDollarSlCents)} is what
                the System checks every trade against.
              </p>
            ) : null}
          </div>
        );
      })}

      <Link to="/discipline/progression" className="slr-btn slr-btn--ghost">OPEN TRADING PROGRESSION</Link>
      <SaveRow busy={save.isPending} error={error} onSave={() => void send()} label="SAVE TIER AMOUNTS" />
    </Group>
  );
}

// ---------- the daily loss limit ----------

function LimitPanel({ s }: { s: SettingsView }) {
  const save = useLimitCommand();
  const [amount, setAmount] = useState(s.risk.maxDailyLossCents == null ? '' : String(s.risk.maxDailyLossCents / 100));
  const [why, setWhy] = useState('');
  const [changes, setChanges] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState<string | null>(null);

  const cents = toCents(amount);
  const raising = s.risk.maxDailyLossCents != null && cents != null && cents > s.risk.maxDailyLossCents;

  const send = async () => {
    setError(null);
    setPending(null);
    if (cents == null) { setError('Enter an amount in dollars.'); return; }
    try {
      const r = await save.mutateAsync({
        cents,
        ...(raising ? { review: { whyRaising: why, whatChanges: changes } } : {}),
      });
      if (r && 'immediate' in r && !r.immediate) {
        setPending('Your 24 hours have started. Nothing has changed yet; confirm it after they are up.');
      }
    } catch (e) { setError(problemDetail(e) ?? 'That could not be saved.'); }
  };

  return (
    <Group title="DAILY LOSS LIMIT" note="separate from the Dollar SL">
      <div className="slr-measure">
        <span>Max daily loss</span>
        <span className="slr-measure__value">{dollars(s.risk.maxDailyLossCents)}</span>
      </div>
      <p className="slr-pending">
        {s.risk.maxDailyLossCents == null
          ? 'Not set. Rule R3c is inactive while it is unset, and scaling waits on it — nothing else does.'
          : 'R3c is active: a trade whose planned Dollar SL could take the day past this is a violation.'}
      </p>

      <label className="slr-field">
        <span className="slr-field__label">Amount in dollars</span>
        <input
          className="slr-input slr-input--num"
          inputMode="decimal"
          aria-label="Max daily loss"
          value={amount}
          onChange={(e) => setAmount(e.target.value)}
        />
      </label>

      {raising ? (
        <>
          <Notice tone="warn" title="Raising it takes a review and 24 hours">
            Setting it for the first time or lowering it is immediate. Raising it needs these
            two answers, 24 hours of cooling-off and an explicit confirmation afterwards.
          </Notice>
          <label className="slr-field">
            <span className="slr-field__label">Why are you raising it?</span>
            <textarea className="slr-textarea" rows={2} value={why} onChange={(e) => setWhy(e.target.value)} />
          </label>
          <label className="slr-field">
            <span className="slr-field__label">What changes in how you trade?</span>
            <textarea className="slr-textarea" rows={2} value={changes} onChange={(e) => setChanges(e.target.value)} />
          </label>
        </>
      ) : null}

      {pending ? <Notice title="Cooling-off running">{pending}</Notice> : null}
      <SaveRow
        busy={save.isPending}
        error={error}
        onSave={() => void send()}
        label={raising ? 'START THE 24 HOURS' : 'SAVE THE LIMIT'}
      />
    </Group>
  );
}

// ---------- quest targets ----------

type NumField = { path: [keyof QuestTargets, string]; label: string; help?: string };

const TARGET_FIELDS: { title: string; note: string; fields: NumField[] }[] = [
  {
    title: 'TRADING-DAY QUEST TARGETS',
    note: 'Min / Std / Bonus · Hunter XP',
    fields: [
      { path: ['STR', 'minMinutes'], label: 'Strength · Min minutes of activity' },
      { path: ['STR', 'bonusSessions'], label: 'Strength · sessions for Bonus' },
      { path: ['STR', 'dailyMinuteCap'], label: 'Strength · minutes counted per day', help: 'A11' },
      { path: ['COM', 'minReviewedWords'], label: 'Communication · words in the Min revision quiz' },
      { path: ['COM', 'stdNewWords'], label: 'Communication · new words for Std' },
      { path: ['COM', 'stdGrammarExercises'], label: 'Communication · grammar exercises for Std' },
      { path: ['COM', 'stdRewrites'], label: 'Communication · sentence rewrites for Std' },
      { path: ['COM', 'bonusNewWords'], label: 'Communication · new words for Bonus' },
      { path: ['INT', 'minProblems'], label: 'Intelligence · problems for Min' },
      { path: ['INT', 'stdProblems'], label: 'Intelligence · problems for Std' },
      { path: ['INT', 'bonusProblems'], label: 'Intelligence · problems for Bonus' },
      { path: ['INT', 'bonusRevisions'], label: 'Intelligence · revisions that can stand in' },
      { path: ['ANA', 'minMinutes'], label: 'Analytical · minutes for Min' },
      { path: ['ANA', 'stdQuestions'], label: 'Analytical · questions for Std' },
      { path: ['ANA', 'bonusQuestions'], label: 'Analytical · questions for Bonus' },
      { path: ['DIS', 'studyMinMinutes'], label: 'Discipline study · minutes for Min' },
      { path: ['DIS', 'studyStdMinutes'], label: 'Discipline study · minutes for Std' },
      { path: ['DIS', 'studyStdTakeaways'], label: 'Discipline study · takeaways for Std' },
    ],
  },
  {
    title: 'SATURDAY · TRAINING DAY',
    note: 'the same five quests, different criteria',
    fields: [
      { path: ['COM', 'saturdayMinReviewedWords'], label: "Communication · words from this week to review" },
      { path: ['COM', 'saturdayBonusSentences'], label: 'Communication · sentences for Bonus' },
      { path: ['INT', 'saturdayMinRevisions'], label: 'Intelligence · re-solved for Min' },
      { path: ['INT', 'saturdayStdRevisions'], label: 'Intelligence · re-solved for Std' },
      { path: ['INT', 'saturdayBonusRevisions'], label: 'Intelligence · re-solved for Bonus' },
    ],
  },
  {
    title: 'SUNDAY · STRATEGY & RECOVERY',
    note: 'recovery, not training',
    fields: [
      { path: ['STR', 'sundayMinMinutes'], label: 'Strength · recovery minutes for Min' },
      { path: ['STR', 'sundayStdMinutes'], label: 'Strength · recovery minutes for Std' },
      { path: ['STR', 'sundayBonusLongMinutes'], label: 'Strength · minutes for the Bonus walk' },
      { path: ['INT', 'sundayMinWeakTopic'], label: 'Intelligence · flagged-topic problems for Min' },
      { path: ['INT', 'sundayStdWeakTopic'], label: 'Intelligence · flagged-topic problems for Std' },
      { path: ['INT', 'sundayBonusWeakTopic'], label: 'Intelligence · flagged-topic problems for Bonus' },
    ],
  },
];

function TargetsPanel({ s }: { s: SettingsView }) {
  const save = useSettingsCommand('setQuestTargets');
  const [draft, setDraft] = useState<QuestTargets>(s.targets.targets);
  const [error, setError] = useState<string | null>(null);

  const set = (group: keyof QuestTargets, key: string, v: string) =>
    setDraft((d) => ({ ...d, [group]: { ...d[group], [key]: Number(v.replace(/[^0-9]/g, '')) || 0 } }));

  const send = async () => {
    setError(null);
    try { await save.mutateAsync({ targets: draft }); }
    catch (e) { setError(problemDetail(e) ?? 'That could not be saved.'); }
  };

  return (
    <>
      {TARGET_FIELDS.map((g) => (
        <Group key={g.title} title={g.title} note={g.note}>
          {g.fields.map((f) => (
            <label key={`${f.path[0]}.${f.path[1]}`} className="slr-prof__row">
              <span>{f.label}</span>
              <input
                className="slr-input slr-input--num"
                inputMode="numeric"
                aria-label={f.label}
                value={String((draft[f.path[0]] as Record<string, number>)[f.path[1]] ?? '')}
                onChange={(e) => set(f.path[0], f.path[1], e.target.value)}
              />
            </label>
          ))}
          {g.title.startsWith('TRADING') ? (
            <p className="slr-pending">
              Tiers are calculated from what you log. You never pick a tier by hand, and the
              Hunter XP each tier pays (10/25/35, and 15/35/45 for Discipline) is fixed.
            </p>
          ) : null}
        </Group>
      ))}
      <Panel tone="dashed">
        <SaveRow busy={save.isPending} error={error} onSave={() => void send()} label="SAVE ALL QUEST TARGETS" />
        <p className="slr-pending">
          Saved targets apply from tomorrow, so today's tiers are judged by the targets
          today opened with.
        </p>
      </Panel>
    </>
  );
}

// ---------- rest day ----------

function RestPanel({ s }: { s: SettingsView }) {
  const save = useSettingsCommand('setRestPolicy');
  const [error, setError] = useState<string | null>(null);

  const pick = async (n: number) => {
    setError(null);
    try { await save.mutateAsync({ restDaysPerWeek: n }); }
    catch (e) { setError(problemDetail(e) ?? 'That could not be saved.'); }
  };

  return (
    <Group title="WEEKLY REST DAY" note="floating · you choose each week">
      <div className="slr-chips__row">
        {[0, 1, 2].map((n) => (
          <button
            key={n}
            type="button"
            aria-pressed={s.restDaysPerWeek === n}
            className={`slr-chip${s.restDaysPerWeek === n ? ' slr-chip--on' : ''}`}
            onClick={() => void pick(n)}
          >{n} A WEEK</button>
        ))}
      </div>
      <p className="slr-pending">
        A rest day is declared before the day's first log. It freezes every streak rather
        than breaking one, and it is never a missed day.
      </p>
      {error ? <Notice tone="warn" title="Not saved">{error}</Notice> : null}
    </Group>
  );
}

// ---------- Strength baselines ----------

function BaselinePanel({ s }: { s: SettingsView }) {
  const save = useSettingsCommand('setStrengthBaselines');
  const b = s.strengthBaselines;
  const [pushups, setPushups] = useState(String(b?.pushups ?? ''));
  const [plank, setPlank] = useState(String(b?.plankSeconds ?? ''));
  const [squats, setSquats] = useState(String(b?.squats ?? ''));
  const [run, setRun] = useState(String(b?.run2kmSeconds ?? ''));
  const [error, setError] = useState<string | null>(null);

  const send = async () => {
    setError(null);
    try {
      await save.mutateAsync({
        pushups: Number(pushups) || 0,
        plankSeconds: Number(plank) || 0,
        squats: Number(squats) || 0,
        run2kmSeconds: Number(run) || 1,
      });
    } catch (e) { setError(problemDetail(e) ?? 'That could not be saved.'); }
  };

  return (
    <Group title="STRENGTH BASELINES" note={b ? 'recorded' : 'needed for the Improvement Index'}>
      <p className="slr-pending">
        These four numbers are what the Strength Reassessment Trial measures against. They
        are a starting point, not a target, and nothing is scored against them until a trial.
      </p>
      <div className="slr-tiles">
        <label className="slr-field">
          <span className="slr-field__label">Push-ups in one set</span>
          <input className="slr-input slr-input--num" inputMode="numeric" aria-label="Push-ups" value={pushups} onChange={(e) => setPushups(e.target.value)} />
        </label>
        <label className="slr-field">
          <span className="slr-field__label">Plank, seconds</span>
          <input className="slr-input slr-input--num" inputMode="numeric" aria-label="Plank seconds" value={plank} onChange={(e) => setPlank(e.target.value)} />
        </label>
        <label className="slr-field">
          <span className="slr-field__label">Squats in one set</span>
          <input className="slr-input slr-input--num" inputMode="numeric" aria-label="Squats" value={squats} onChange={(e) => setSquats(e.target.value)} />
        </label>
        <label className="slr-field">
          <span className="slr-field__label">2 km run, seconds</span>
          <input className="slr-input slr-input--num" inputMode="numeric" aria-label="2 km run seconds" value={run} onChange={(e) => setRun(e.target.value)} />
        </label>
      </div>
      <SaveRow busy={save.isPending} error={error} onSave={() => void send()} label="RECORD BASELINES" />
    </Group>
  );
}

// ---------- the rule set ----------

function RulePanel({ s }: { s: SettingsView }) {
  const save = useSettingsCommand('setRules');
  const [draft, setDraft] = useState<RuleInput[]>(s.rules.rules);
  const [error, setError] = useState<string | null>(null);

  const toggle = (id: string) =>
    setDraft((d) => d.map((r) => (r.id === id ? { ...r, active: !r.active } : r)));

  const send = async () => {
    setError(null);
    try { await save.mutateAsync({ rules: draft }); }
    catch (e) { setError(problemDetail(e) ?? 'That could not be saved.'); }
  };

  return (
    <Group title="TRADING RULES" note={`version ${s.rules.version} · from ${s.rules.effectiveFromDay}`}>
      <p className="slr-pending">
        A retired rule stays on every session that already answered it. Changing the set
        never re-scores a past session.
      </p>
      {draft.map((r) => (
        <div key={r.id} className="slr-prof__rule">
          <div className="slr-prof__rule-head">
            <span className="slr-prof__rule-id">{r.id}</span>
            <span className={`slr-prof__sev slr-prof__sev--${r.severity}`}>{r.severity}</span>
            <button
              type="button"
              aria-pressed={r.active}
              aria-label={`Rule ${r.id} active`}
              className={`slr-chip slr-prof__rule-toggle${r.active ? ' slr-chip--on' : ''}`}
              onClick={() => toggle(r.id)}
            >{r.active ? 'ACTIVE' : 'RETIRED'}</button>
          </div>
          <span className="slr-prof__rule-text">{r.text}</span>
          {r.autoChecked ? <span className="slr-pending">Checked by the System from your trades.</span> : null}
          {r.requiresMaxDailyLoss ? <span className="slr-pending">Inactive while the max daily loss is unset.</span> : null}
        </div>
      ))}
      <SaveRow busy={save.isPending} error={error} onSave={() => void send()} label="SAVE THE RULE SET" />
    </Group>
  );
}

// ---------- reminders ----------

const REMINDERS: { key: 'plan' | 'window' | 'checklist' | 'nudge'; label: string; help: string }[] = [
  { key: 'plan', label: 'Pre-session plan', help: 'before the window opens' },
  { key: 'window', label: 'Window opens', help: 'the session can be checked into' },
  { key: 'checklist', label: 'Session report', help: 'after the window closes' },
  { key: 'nudge', label: 'Evening log nudge', help: 'unfinished quests' },
];

function RemindersPanel({ s }: { s: SettingsView }) {
  const save = useSettingsCommand('setGeneralSettings');
  const [draft, setDraft] = useState(s.general.reminders);
  const [error, setError] = useState<string | null>(null);

  const send = async (next: typeof draft) => {
    setDraft(next);
    setError(null);
    try { await save.mutateAsync({ reminders: next }); }
    catch (e) { setError(problemDetail(e) ?? 'That could not be saved.'); }
  };

  return (
    <Group title="NOTIFICATIONS" note={s.general.tz}>
      <PushToggle />
      {REMINDERS.map((r) => (
        <div key={r.key} className="slr-prof__row">
          <span>
            {r.label}
            <br />
            <span className="slr-prof__help">{r.help}</span>
          </span>
          <span className="slr-prof__reminder">
            <input
              className="slr-input slr-input--num"
              type="time"
              aria-label={`${r.label} time`}
              value={draft[r.key] ?? ''}
              disabled={draft[r.key] === null}
              onChange={(e) => void send({ ...draft, [r.key]: e.target.value })}
            />
            <button
              type="button"
              aria-pressed={draft[r.key] !== null}
              aria-label={`${r.label} on`}
              className={`slr-chip${draft[r.key] !== null ? ' slr-chip--on' : ''}`}
              onClick={() => void send({ ...draft, [r.key]: draft[r.key] === null ? '20:00' : null })}
            >{draft[r.key] === null ? 'OFF' : 'ON'}</button>
          </span>
        </div>
      ))}
      <p className="slr-pending">
        Scaling eligibility is announced once and never repeated. There is no reminder to
        take an upgrade.
      </p>
      {error ? <Notice tone="warn" title="Not saved">{error}</Notice> : null}
    </Group>
  );
}

/**
 * Reminders only arrive if this browser is subscribed. Nothing asks on load: an
 * unprompted permission dialog is the fastest way to lose the permission for good.
 */
function PushToggle() {
  const { state, error, enable, disable } = usePush(env.vapidPublicKey ?? undefined);

  if (state === 'unsupported') {
    return (
      <Notice title="Push is not available here">
        This browser cannot receive push. On iPhone, add the app to the Home Screen
        first (iOS 16.4 or later). Every message still appears as a System window when
        you open the app.
      </Notice>
    );
  }

  return (
    <>
      <div className="slr-prof__row">
        <span>
          Push on this device
          <br />
          <span className="slr-prof__help">
            {state === 'denied'
              ? 'Blocked in the browser’s own settings; only you can undo that.'
              : 'Reminders arrive even when the app is closed.'}
          </span>
        </span>
        <Button
          variant={state === 'on' ? 'ghost' : 'primary'}
          disabled={state === 'working' || state === 'denied'}
          onClick={() => void (state === 'on' ? disable() : enable())}
        >
          {state === 'working' ? '…' : state === 'on' ? 'TURN OFF' : 'TURN ON'}
        </Button>
      </div>
      {error ? <Notice tone="warn" title="Not turned on">{error}</Notice> : null}
    </>
  );
}

// ---------- market holidays ----------

function HolidayPanel({ s }: { s: SettingsView }) {
  const save = useSettingsCommand('setHolidays');
  const [day, setDay] = useState('');
  const [note, setNote] = useState('');
  const [error, setError] = useState<string | null>(null);

  const write = async (list: { day: string; note?: string }[]) => {
    setError(null);
    try { await save.mutateAsync({ holidays: list }); }
    catch (e) { setError(problemDetail(e) ?? 'That could not be saved.'); }
  };

  const add = async () => {
    if (!day) { setError('Pick a date.'); return; }
    const list = [
      ...s.holidays.map((h) => ({ day: h.day, ...(h.note ? { note: h.note } : {}) })),
      { day, ...(note.trim() ? { note: note.trim() } : {}) },
    ];
    await write(list);
    setDay('');
    setNote('');
  };

  return (
    <Group title="MARKET HOLIDAYS" note={`${s.holidays.length} added`}>
      {s.holidays.length === 0 ? <p className="slr-pending">None added. Saturday and Sunday are already non-trading days.</p> : null}
      {s.holidays.map((h) => (
        <div key={h.day} className="slr-measure">
          <span>{h.day}{h.note ? ` · ${h.note}` : ''}</span>
          <button
            type="button"
            className="slr-prof__remove"
            aria-label={`Remove ${h.day}`}
            onClick={() => void write(s.holidays.filter((x) => x.day !== h.day).map((x) => ({ day: x.day, ...(x.note ? { note: x.note } : {}) })))}
          >REMOVE</button>
        </div>
      ))}
      <div className="slr-tiles">
        <label className="slr-field">
          <span className="slr-field__label">Date</span>
          <input className="slr-input" type="date" aria-label="Holiday date" value={day} onChange={(e) => setDay(e.target.value)} />
        </label>
        <label className="slr-field">
          <span className="slr-field__label">Note</span>
          <input className="slr-input" aria-label="Holiday note" value={note} onChange={(e) => setNote(e.target.value)} />
        </label>
      </div>
      <p className="slr-pending">
        A holiday is a fact about the market, not a preference, so it applies at once. A day
        already finalized keeps the day type it was finalized with.
      </p>
      <SaveRow busy={save.isPending} error={error} onSave={() => void add()} label="ADD HOLIDAY" />
    </Group>
  );
}
