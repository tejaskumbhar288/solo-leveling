// Board 8 · Weekly Hunter Review. Items 1–5 are filled by the System; 6–8 are yours.
// It pays Discipline XP even though no trading happens on Sunday, and it never changes
// the Discipline streak.
import { useEffect, useState } from 'react';
import { Link, useParams } from '@tanstack/react-router';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { FocusGrade, WeeklyReviewView } from '@slr/contracts';
import { get } from '../../lib/api';
import { enqueue } from '../../offline/outbox';
import { Button, Eyebrow, Notice, Panel, PanelTitle, Screen } from '../../ui/primitives';
import './reviews.css';

const TAGS = [
  { id: 'fomo', label: 'FOMO' },
  { id: 'early_entry', label: 'Early entry' },
  { id: 'late_entry', label: 'Late entry' },
  { id: 'moved_stop', label: 'Moved stop' },
  { id: 'overtrading', label: 'Overtrading' },
  { id: 'revenge', label: 'Revenge' },
  { id: 'ignored_plan', label: 'Ignored plan' },
  { id: 'hesitation', label: 'Hesitation' },
] as const;

const dollars = (c: number) => `$${(c / 100).toFixed(c % 100 === 0 ? 0 : 2)}`;

export function WeeklyReview() {
  const { week } = useParams({ from: '/reports/weekly-review/$week' });
  const qc = useQueryClient();
  const q = useQuery({
    queryKey: ['weeklyReview', week],
    queryFn: () => get('weeklyReview', { params: { week } }),
    staleTime: 30_000,
  });

  const submit = useMutation({
    mutationFn: async (body: Parameters<typeof enqueue<'submitWeeklyReview'>>[1]['body']) =>
      (await enqueue('submitWeeklyReview', { body, params: { week } })).result,
    onSuccess: (view) => {
      if (view) qc.setQueryData(['weeklyReview', week], view);
      void qc.invalidateQueries({ queryKey: ['status'] });
      void qc.invalidateQueries({ queryKey: ['board'] });
    },
  });

  const [tags, setTags] = useState<string[]>([]);
  const [learnings, setLearnings] = useState('');
  const [focus, setFocus] = useState('');
  const [grade, setGrade] = useState<FocusGrade | null>(null);
  const [ruleChange, setRuleChange] = useState('');
  const [error, setError] = useState<string | null>(null);

  const r = q.data as WeeklyReviewView | undefined;

  useEffect(() => {
    if (!r?.submitted) return;
    setTags(r.submitted.mistakeTags);
    setLearnings(r.submitted.learnings ?? '');
    setFocus(r.submitted.focus ?? '');
    setGrade(r.submitted.lastFocusGrade ?? null);
    setRuleChange(r.submitted.ruleChange ?? '');
  }, [r?.submittedAt]);

  if (q.isPending) {
    return <Screen label="Weekly review"><Panel tone="muted"><p className="slr-pending">Loading…</p></Panel></Screen>;
  }
  if (q.isError || !r) {
    return (
      <Screen label="Weekly review">
        <Panel tone="muted">
          <p style={{ margin: 0 }}>The System cannot reach the server.</p>
          <Button onClick={() => void q.refetch()}>TRY AGAIN</Button>
        </Panel>
      </Screen>
    );
  }

  // The tier the review will reach, shown live so the Hunter knows what is still missing.
  const written = [learnings.trim(), focus.trim()].filter(Boolean).length;
  const minDone = written >= 1;
  const stdDone = minDone && !!focus.trim() && !!learnings.trim() && tags.length > 0;
  const bonusDone = stdDone && !!ruleChange.trim() && grade !== null;
  const tier = bonusDone ? 3 : stdDone ? 2 : minDone ? 1 : 0;

  const send = async () => {
    setError(null);
    try {
      await submit.mutateAsync({
        acknowledged: true,
        mistakeTags: tags,
        learnings: learnings.trim() || undefined,
        focus: focus.trim() || undefined,
        lastFocusGrade: grade ?? undefined,
        ruleChange: ruleChange.trim() || undefined,
      });
    } catch (e) {
      setError((e as { problem?: { detail?: string } })?.problem?.detail ?? 'That could not be saved.');
    }
  };

  const a = r.auto;

  return (
    <Screen label="Weekly Hunter Review">
      <Eyebrow right={r.submittedAt ? 'SUBMITTED' : undefined}>[ SYSTEM ] SPECIAL QUEST</Eyebrow>
      <h1 className="slr-rev__h1">WEEKLY HUNTER REVIEW</h1>
      <p className="slr-pending">Trading week {r.weekStart} – {r.weekEnd}</p>

      <div className="slr-rev__tiers">
        {([['MIN', r.xp.min, 1], ['STD', r.xp.std, 2], ['BONUS', r.xp.bonus, 3]] as const).map(([label, xp, n]) => (
          <div key={label} className={`slr-rev__tier${tier >= n ? ' slr-rev__tier--on' : ''}${tier === n ? ' slr-rev__tier--now' : ''}`}>
            <span>{label}</span><span>{xp}</span>
          </div>
        ))}
      </div>
      <div className="slr-rev__tier-help">
        <span><b>MIN</b> auto-summary acknowledged + 1 written answer · {r.axp.min} AXP</span>
        <span><b>STD</b> all 8 items, mistakes tagged, next week’s focus set · {r.axp.std} AXP</span>
        <span><b>BONUS</b> Standard + last week’s focus graded + one rule or process change · {r.axp.bonus} AXP</span>
      </div>

      <Panel tone="strong">
        <PanelTitle>ITEMS 1–5 · FILLED BY THE SYSTEM</PanelTitle>
        <AutoRow n="1" label="Trading sessions completed" value={`${a.sessionsVerified} / ${a.sessionsEligible}`} good={a.sessionsVerified === a.sessionsEligible} />
        <AutoRow n="2" label="Sessions that followed every rule" value={`${a.followedEveryRule} / ${a.sessionsVerified}`} good={a.followedEveryRule === a.sessionsVerified} />
        <AutoRow n="3" label="Revenge trades" value={String(a.revengeTrades)} good={a.revengeTrades === 0} />
        <AutoRow n="4" label="Outside the window or schedule, incidents included" value={String(a.outsideWindowOrSchedule)} good={a.outsideWindowOrSchedule === 0} />
        <AutoRow
          n="5"
          label="Risk: planned Dollar SL · stops widened · overruns"
          value={`${a.risk.tradesWithinDollarSl}/${a.risk.tradesTotal} · ${a.risk.stopsWidened} · ${a.risk.overruns}`}
          good={a.risk.tradesWithinDollarSl === a.risk.tradesTotal && a.risk.stopsWidened === 0}
        />
        {a.risk.slippageCents > 0 ? (
          <p className="slr-pending">
            Slippage recorded: {dollars(a.risk.slippageCents)}. Slippage on a stop placed at entry is
            never a violation.
          </p>
        ) : null}
        {a.adherencePercent != null ? (
          <p className="slr-pending">Adherence this week: {a.adherencePercent}%</p>
        ) : null}
      </Panel>

      {r.patterns.length ? (
        <Panel tone="dashed">
          <span className="slr-rev__eyebrow">PATTERNS DETECTED</span>
          {r.patterns.map((p) => (
            <div key={p.kind} className="slr-rev__pattern">
              <span className="slr-rev__pattern-title">{p.title}</span>
              {/* Several details already name their window ("2 times over 4 weeks"), so
                  appending the sample would repeat it. */}
              <span className="slr-rev__pattern-detail">
                {p.detail.includes(p.sample) ? p.detail : `${p.detail} · ${p.sample}`}
              </span>
            </div>
          ))}
        </Panel>
      ) : null}

      {r.amendments.length ? (
        <Notice tone="warn" title="This review has been amended">
          {r.amendments[0]!.summary}
        </Notice>
      ) : null}

      {r.lastFocus ? (
        <Panel>
          <span className="slr-field__label">Last week’s focus</span>
          <span style={{ fontSize: 'var(--fs-body-lg)' }}>{r.lastFocus.text}</span>
          <div className="slr-rev__grade" role="group" aria-label="Grade last week’s focus">
            {(['achieved', 'partly', 'missed'] as const).map((g) => (
              <button
                key={g}
                type="button"
                aria-pressed={grade === g}
                className={`slr-rev__grade-btn${grade === g ? ' slr-rev__grade-btn--on' : ''}`}
                onClick={() => setGrade(g)}
              >
                {g.toUpperCase()}
              </button>
            ))}
          </div>
        </Panel>
      ) : null}

      <Panel>
        <div className="slr-field">
          <span className="slr-field__label"><b>6</b> Mistakes I made</span>
          <div className="slr-chips__row">
            {TAGS.map((t) => (
              <button
                key={t.id}
                type="button"
                aria-pressed={tags.includes(t.id)}
                className={`slr-rev__tag${tags.includes(t.id) ? ' slr-rev__tag--on' : ''}`}
                onClick={() => setTags((xs) => (xs.includes(t.id) ? xs.filter((x) => x !== t.id) : [...xs, t.id]))}
              >
                {t.label}
              </button>
            ))}
          </div>
        </div>

        <label className="slr-field">
          <span className="slr-field__label"><b>7</b> What I learned this week</span>
          <textarea className="slr-textarea" rows={3} value={learnings} onChange={(e) => setLearnings(e.target.value)} />
        </label>

        <label className="slr-field">
          <span className="slr-field__label"><b>8</b> Next week’s focus (one thing)</span>
          <textarea className="slr-textarea" rows={2} value={focus} onChange={(e) => setFocus(e.target.value)} />
        </label>

        <label className="slr-field">
          <span className="slr-field__label">Bonus · one rule or process change (optional)</span>
          <input
            className="slr-input"
            placeholder="e.g. add 'first 15 min: observe only' to my plan"
            value={ruleChange}
            onChange={(e) => setRuleChange(e.target.value)}
          />
        </label>
      </Panel>

      {error ? <Notice tone="warn" title="Not saved">{error}</Notice> : null}

      <Button variant="cta" onClick={() => void send()} disabled={submit.isPending || tier === 0}>
        {submit.isPending ? 'SAVING…' : r.submittedAt ? 'UPDATE REVIEW' : 'COMPLETE REVIEW'}
      </Button>

      <p className="slr-pending">
        One review per trading week. Hunter XP gets the streak multiplier; Discipline AXP
        never does. Editing it later never pays again, and it never changes your Discipline
        streak. An incident reported after submitting reopens this review as amended, with
        its original time kept.
      </p>

      <Link to="/discipline" className="slr-btn slr-btn--ghost">BACK TO DISCIPLINE</Link>
    </Screen>
  );
}

function AutoRow({ n, label, value, good }: { n: string; label: string; value: string; good: boolean }) {
  return (
    <div className="slr-rev__auto">
      <span className="slr-rev__auto-label"><span className="slr-rev__auto-n">{n}</span>{label}</span>
      <span className={`slr-rev__auto-value${good ? '' : ' slr-rev__auto-value--warn'}`}>{value}</span>
    </div>
  );
}
