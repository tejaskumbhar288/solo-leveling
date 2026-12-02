// Weekly review pattern detection (PRD 5.6), System Analysis (section 9) and the monthly
// callouts (D26 / OD-5, AC-58).
//
// Every rule here is evidence-gated: below its minimum sample the System reports
// "Insufficient data" instead of a conclusion. Findings NEVER change Hunter XP, AXP,
// streaks or ranks — they are read-only observations with an optional suggested quest.
import type { Attr, LocalDay } from './types';
import type { RuleId } from './trading';

// ---------------------------------------------------------------------------
// 5.6 — weekly review pattern detection
// ---------------------------------------------------------------------------

export type MistakeTag =
  | 'fomo' | 'early_entry' | 'late_entry' | 'moved_stop'
  | 'overtrading' | 'revenge' | 'ignored_plan' | 'hesitation' | (string & {});

export type FocusGrade = 'achieved' | 'partly' | 'missed';

export interface WeekRecord {
  weekStart: LocalDay;
  mistakeTags: MistakeTag[];
  /** Broken rules across the week's sessions, one entry per occurrence. */
  brokenRules: RuleId[];
  focusGrade: FocusGrade | null;
}

export interface SessionRecord {
  day: LocalDay;
  /** ISO weekday 1=Mon..7=Sun. */
  weekday: number;
  violation: boolean;
  /** Minutes from the window opening to the first entry; null when no trade was taken. */
  minutesIntoWindow: number | null;
  windowLengthMinutes: number;
  /** True when a violation followed a stopped-out trade in the SAME session (not P&L). */
  afterStopOut: boolean;
}

export type PatternKind =
  | 'recurring_mistake' | 'most_broken_rule' | 'day_of_week_cluster'
  | 'window_timing' | 'after_stop_out' | 'focus_follow_through';

export interface Pattern {
  kind: PatternKind;
  title: string;
  detail: string;
  sample: string;
}

const LOOKBACK_WEEKS = 4;
/** A day-of-week cluster needs at least this many violations before it means anything. */
const MIN_VIOLATIONS_FOR_CLUSTER = 3;
const WEEKDAY = ['', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];

const countBy = <T>(xs: T[], key: (x: T) => string): Map<string, number> => {
  const m = new Map<string, number>();
  for (const x of xs) {
    const k = key(x);
    m.set(k, (m.get(k) ?? 0) + 1);
  }
  return m;
};
const topOf = (m: Map<string, number>): [string, number] | null => {
  let best: [string, number] | null = null;
  for (const [k, v] of m) if (!best || v > best[1]) best = [k, v];
  return best;
};
const label = (tag: string) => tag.replace(/_/g, ' ');

/**
 * Patterns for the Weekly Hunter Review. `weeks` are the last four review records
 * (most recent last); `sessions` are the sessions those weeks contain.
 */
export function detectPatterns(weeks: WeekRecord[], sessions: SessionRecord[]): Pattern[] {
  const recent = weeks.slice(-LOOKBACK_WEEKS);
  const out: Pattern[] = [];

  // Recurring mistake: the same tag in at least 2 of the last 4 weeks.
  const weeksWithTag = new Map<string, number>();
  for (const w of recent) {
    for (const tag of new Set(w.mistakeTags)) {
      weeksWithTag.set(tag, (weeksWithTag.get(tag) ?? 0) + 1);
    }
  }
  for (const [tag, n] of [...weeksWithTag].sort((a, b) => b[1] - a[1])) {
    if (n < 2) continue;
    out.push({
      kind: 'recurring_mistake',
      title: `Recurring: ${label(tag)}`,
      detail: `Tagged in ${n} of the last ${recent.length} weeks`,
      sample: `${recent.length} weeks`,
    });
    break; // the strongest one; the rest are in the tag list already
  }

  // Most-broken rule over the last 4 weeks.
  const rules = countBy(recent.flatMap((w) => w.brokenRules), (r) => r);
  const topRule = topOf(rules);
  if (topRule && topRule[1] > 0) {
    out.push({
      kind: 'most_broken_rule',
      title: `Most-broken rule: ${topRule[0]}`,
      detail: `${topRule[1]} ${topRule[1] === 1 ? 'time' : 'times'} over ${recent.length} weeks`,
      sample: `${recent.length} weeks`,
    });
  }

  // Day-of-week cluster: half or more of the violations on one weekday, minimum 3.
  const violations = sessions.filter((s) => s.violation);
  if (violations.length >= MIN_VIOLATIONS_FOR_CLUSTER) {
    const byDay = countBy(violations, (s) => String(s.weekday));
    const top = topOf(byDay);
    if (top && top[1] * 2 >= violations.length) {
      out.push({
        kind: 'day_of_week_cluster',
        title: `${WEEKDAY[Number(top[0])]} is your weak day`,
        detail: `${top[1]} of ${violations.length} violations fell on a ${WEEKDAY[Number(top[0])]}`,
        sample: `${violations.length} violations`,
      });
    }
  }

  // Window timing: violations concentrated in the first or last 30 minutes.
  const timed = violations.filter((s) => s.minutesIntoWindow !== null);
  if (timed.length >= MIN_VIOLATIONS_FOR_CLUSTER) {
    const early = timed.filter((s) => s.minutesIntoWindow! <= 30).length;
    const late = timed.filter((s) => s.minutesIntoWindow! >= s.windowLengthMinutes - 30).length;
    const [where, n] = early >= late ? ['first', early] as const : ['last', late] as const;
    if (n * 2 >= timed.length) {
      out.push({
        kind: 'window_timing',
        title: `Window timing: the ${where} 30 minutes`,
        detail: `${n} of ${timed.length} slips came in the ${where} 30 minutes of the window`,
        sample: `${timed.length} violations`,
      });
    }
  }

  // After a stop-out: uses the trade's EXIT TYPE, never P&L.
  const afterStop = violations.filter((s) => s.afterStopOut).length;
  if (violations.length >= MIN_VIOLATIONS_FOR_CLUSTER && afterStop * 2 >= violations.length) {
    out.push({
      kind: 'after_stop_out',
      title: 'Violations follow a stop-out',
      detail: `${afterStop} of ${violations.length} came in a trade after a stopped-out trade the same session`,
      sample: `${violations.length} violations`,
    });
  }

  // Focus follow-through: how many weekly focuses were graded achieved.
  const graded = recent.filter((w) => w.focusGrade !== null);
  if (graded.length >= 2) {
    const achieved = graded.filter((w) => w.focusGrade === 'achieved').length;
    out.push({
      kind: 'focus_follow_through',
      title: 'Focus follow-through',
      detail: `${achieved} of ${graded.length} weekly focuses graded achieved`,
      sample: `${graded.length} graded weeks`,
    });
  }

  return out;
}

// ---------------------------------------------------------------------------
// Section 9 — System Analysis
// ---------------------------------------------------------------------------

export type FindingStatus = 'improving' | 'declining' | 'needs_attention' | 'record' | 'insufficient_data';

export interface Finding {
  id: string;
  attribute: string;
  title: string;
  evidence: string;
  status: FindingStatus;
  sample: string;
  period: string;
  minimum: string;
  suggestion: string | null;
}

/** Two equal windows of the same measure: `recent` is the later one. */
export interface Window { value: number | null; sample: number }
export interface Trend { recent: Window; previous: Window }

export interface AnalysisInput {
  period: string;
  vocabRetention: Trend;
  /** Words whose next review is due. */
  wordsDue: number;
  /** Help rate (hint or solution) per difficulty over the last 20 at that difficulty. */
  dsaByDifficulty: { difficulty: 'E' | 'M' | 'H'; helpRatePct: number; sample: number }[];
  dsaByTopic: { topic: string; helpRatePct: number; sample: number }[];
  tradingAdherence: Trend;
  violationCounts: { recent: number; previous: number };
  workoutsPerWeek: Trend;
  improvementIndexPct: number | null;
  aptitudeAccuracy: Trend;
  aptitudeSecondsPerQuestion: Trend;
  /** AXP gained this month per attribute, and which attributes are dormant. */
  axpThisMonth: Record<Attr, number>;
  dormant: Attr[];
  /** Risk overruns are recorded, never violations (D32). */
  riskOverruns: { count: number; sessions: number; maxDailyLossSet: boolean };
}

export const MINIMUMS = {
  vocabReviewsPerWindow: 40,
  dsaProblemsPerDifficulty: 10,
  dsaProblemsPerTopic: 5,
  tradingSessionsPerWindow: 10,
  workoutWeeksPerWindow: 4,
  aptitudeQuestionsPerWindow: 100,
} as const;

/** A trend is reportable only when BOTH windows meet the minimum. */
const trendReady = (t: Trend, min: number): boolean =>
  t.recent.value !== null && t.previous.value !== null && t.recent.sample >= min && t.previous.sample >= min;

const insufficient = (
  id: string, attribute: string, title: string, evidence: string, sample: string, period: string, minimum: string,
): Finding => ({ id, attribute, title, evidence, status: 'insufficient_data', sample, period, minimum, suggestion: null });

const round1 = (n: number) => Math.round(n * 10) / 10;

export function analyse(x: AnalysisInput): Finding[] {
  const out: Finding[] = [];
  const P = x.period;

  // --- Vocabulary retention trend: reported when the change is 5 points or more.
  {
    const min = `${MINIMUMS.vocabReviewsPerWindow} reviews in each of two 4-week windows`;
    if (!trendReady(x.vocabRetention, MINIMUMS.vocabReviewsPerWindow)) {
      out.push(insufficient('com.retention', 'COMMUNICATION', 'Vocabulary retention trend',
        'Compares review accuracy over the last 4 weeks with the 4 weeks before.',
        `${x.vocabRetention.recent.sample} reviews in the latest window`, P, min));
    } else {
      const a = x.vocabRetention.previous.value!;
      const b = x.vocabRetention.recent.value!;
      const delta = b - a;
      if (Math.abs(delta) >= 5) {
        out.push({
          id: 'com.retention', attribute: 'COMMUNICATION', title: 'Vocabulary retention trend',
          evidence: `Retention ${delta < 0 ? 'down' : 'up'} ${a}% → ${b}%.${x.wordsDue > 0 ? ` ${x.wordsDue} words are due for review.` : ''}`,
          status: delta < 0 ? 'declining' : 'improving',
          sample: `${x.vocabRetention.recent.sample} + ${x.vocabRetention.previous.sample} reviews`, period: P, minimum: min,
          suggestion: delta < 0 && x.wordsDue > 0 ? 'a revision quiz on the words that are due' : null,
        });
      }
    }
  }

  // --- DSA difficulty needing revision: flagged at a help rate of 50% or more.
  for (const d of x.dsaByDifficulty) {
    const name = d.difficulty === 'E' ? 'Easy' : d.difficulty === 'M' ? 'Medium' : 'Hard';
    const min = `${MINIMUMS.dsaProblemsPerDifficulty} problems at that difficulty`;
    if (d.sample < MINIMUMS.dsaProblemsPerDifficulty) continue;
    if (d.helpRatePct < 50) continue;
    const needed = Math.round((d.helpRatePct / 100) * d.sample);
    out.push({
      id: `int.difficulty.${d.difficulty}`, attribute: 'INTELLIGENCE',
      title: `${name} problems need revision.`,
      evidence: `${needed} of the last ${d.sample} ${name} problems needed a hint or the solution (${d.helpRatePct}%, flag at ≥50%).`,
      status: 'needs_attention', sample: `${d.sample} ${name} problems`, period: P, minimum: min,
      suggestion: `3 ${name} re-solves on Saturday`,
    });
  }

  // --- DSA topic gap: the topic with the highest help rate.
  {
    const eligible = x.dsaByTopic.filter((t) => t.sample >= MINIMUMS.dsaProblemsPerTopic);
    const worst = eligible.sort((a, b) => b.helpRatePct - a.helpRatePct)[0];
    if (worst) {
      const needed = Math.round((worst.helpRatePct / 100) * worst.sample);
      out.push({
        id: 'int.topic', attribute: 'INTELLIGENCE', title: `${worst.topic} is your weakest DSA topic.`,
        evidence: `${needed} of ${worst.sample} ${worst.topic} problems needed help (${worst.helpRatePct}%), the highest help rate of any topic.`,
        status: 'needs_attention', sample: `${worst.sample} ${worst.topic} problems`, period: P,
        minimum: `${MINIMUMS.dsaProblemsPerTopic} problems in the topic`,
        suggestion: `3 ${worst.topic} problems on Sunday`,
      });
    }
  }

  // --- Trading discipline trend: adherence over 20 sessions vs the 20 before (3 points).
  {
    const min = `${MINIMUMS.tradingSessionsPerWindow} sessions in each window`;
    if (!trendReady(x.tradingAdherence, MINIMUMS.tradingSessionsPerWindow)) {
      const have = x.tradingAdherence.recent.sample + x.tradingAdherence.previous.sample;
      const short = Math.max(0, MINIMUMS.tradingSessionsPerWindow - x.tradingAdherence.previous.sample);
      out.push(insufficient('dis.trend', 'DISCIPLINE · TRADING', 'Trading discipline trend',
        `Compares adherence over your last 20 sessions with the 20 before. You have ${have} sessions, so the earlier window has only ${x.tradingAdherence.previous.sample}.`,
        `${have} sessions (${x.tradingAdherence.recent.sample} + ${x.tradingAdherence.previous.sample})`, P,
        `${min} · ready after ${short} more`));
    } else {
      const a = x.tradingAdherence.previous.value!;
      const b = x.tradingAdherence.recent.value!;
      const delta = b - a;
      if (Math.abs(delta) >= 3) {
        out.push({
          id: 'dis.trend', attribute: 'DISCIPLINE · TRADING', title: 'Trading discipline trend',
          evidence: `Discipline ${delta < 0 ? 'slipped' : 'improved'}: ${a}% → ${b}%, violations ${x.violationCounts.previous} → ${x.violationCounts.recent}.`,
          status: delta < 0 ? 'declining' : 'improving',
          sample: `${x.tradingAdherence.recent.sample} + ${x.tradingAdherence.previous.sample} sessions`, period: P, minimum: min,
          suggestion: null,
        });
      }
    }
  }

  // --- Risk overruns: always listed, because every overrun stays visible (D32).
  out.push({
    id: 'dis.overruns', attribute: 'DISCIPLINE · RISK', title: 'Risk overruns',
    evidence: x.riskOverruns.maxDailyLossSet
      ? `${x.riskOverruns.count} risk ${x.riskOverruns.count === 1 ? 'overrun' : 'overruns'} in ${x.riskOverruns.sessions} sessions. An overrun is recorded, never a violation.`
      : `0 risk overruns in ${x.riskOverruns.sessions} sessions. Your max daily loss is not set yet, so none can occur until it is.`,
    status: 'record', sample: `${x.riskOverruns.sessions} sessions`, period: P,
    minimum: 'None · every overrun is listed', suggestion: null,
  });

  // --- Exercise consistency: Standard workouts per week, 4 weeks vs the 4 before.
  {
    const min = `${MINIMUMS.workoutWeeksPerWindow} weeks in each window`;
    if (!trendReady(x.workoutsPerWeek, MINIMUMS.workoutWeeksPerWindow)) {
      out.push(insufficient('str.consistency', 'STRENGTH', 'Exercise consistency trend',
        'Compares Standard workouts per week across two 4-week windows.',
        `${x.workoutsPerWeek.recent.sample} weeks in the latest window`, P, min));
    } else {
      const a = round1(x.workoutsPerWeek.previous.value!);
      const b = round1(x.workoutsPerWeek.recent.value!);
      const idx = x.improvementIndexPct;
      out.push({
        id: 'str.consistency', attribute: 'STRENGTH', title: 'Exercise consistency trend',
        evidence: `${b >= a ? 'Up' : 'Down'} from ${a} to ${b} workouts per week.${idx !== null ? ` Latest Improvement Index ${idx}%.` : ''}`,
        status: b >= a ? 'improving' : 'declining',
        sample: `${x.workoutsPerWeek.recent.sample} + ${x.workoutsPerWeek.previous.sample} weeks`, period: P, minimum: min,
        suggestion: b < a ? 'one extra Standard workout a week' : null,
      });
    }
  }

  // --- Aptitude accuracy and speed.
  {
    const min = `${MINIMUMS.aptitudeQuestionsPerWindow} questions in each of two 4-week windows`;
    if (!trendReady(x.aptitudeAccuracy, MINIMUMS.aptitudeQuestionsPerWindow)) {
      out.push(insufficient('ana.trend', 'ANALYTICAL', 'Aptitude accuracy and speed trend',
        'Compares accuracy and seconds per question across two 4-week windows.',
        `${x.aptitudeAccuracy.recent.sample} questions in the latest window`, P, min));
    } else {
      const a = x.aptitudeAccuracy.previous.value!;
      const b = x.aptitudeAccuracy.recent.value!;
      const sa = x.aptitudeSecondsPerQuestion.previous.value;
      const sb = x.aptitudeSecondsPerQuestion.recent.value;
      const speed = sa !== null && sb !== null
        ? `, ${Math.abs(Math.round(sa - sb))} s ${sb <= sa ? 'faster' : 'slower'} per question` : '';
      out.push({
        id: 'ana.trend', attribute: 'ANALYTICAL', title: 'Aptitude accuracy and speed trend',
        evidence: `Accuracy ${a}% → ${b}%${speed}.`,
        status: b >= a ? 'improving' : 'declining',
        sample: `${x.aptitudeAccuracy.recent.sample} + ${x.aptitudeAccuracy.previous.sample} questions`, period: P, minimum: min,
        suggestion: null,
      });
    }
  }

  // --- Balance: the attribute with the lowest AXP growth, plus any dormant attribute.
  {
    const entries = Object.entries(x.axpThisMonth) as [Attr, number][];
    const lowest = entries.reduce((lo, e) => (e[1] < lo[1] ? e : lo), entries[0]!);
    const others = entries.filter((e) => e[0] !== lowest[0]).map((e) => e[1]).sort((a, b) => a - b);
    const highest = others.at(-1) ?? 0;

    // There is only something to say when the attributes actually differ. On a fresh
    // account every one of them is at 0, and naming one of five equal zeros as the
    // neglected attribute is not a finding — it is the alphabet. Section 9's own rule
    // applies: below the evidence it needs, the System says so instead of concluding.
    if (highest === 0 || lowest[1] === highest) {
      out.push(insufficient('balance.lowest', 'BALANCE', 'Attribute balance',
        'Compares the AXP each attribute gained this month.',
        `${entries.reduce((n, e) => n + e[1], 0).toLocaleString('en-GB')} AXP this month`, P,
        'at least one attribute ahead of another'));
    } else {
      out.push({
        id: 'balance.lowest', attribute: 'BALANCE', title: `${lowest[0]} gained the least AXP this month.`,
        evidence: `${lowest[1].toLocaleString('en-GB')} AXP, against ${others[0]?.toLocaleString('en-GB')}–${highest.toLocaleString('en-GB')} for the others.`,
        status: 'needs_attention', sample: 'All logs', period: P, minimum: 'None (monthly comparison)',
        suggestion: `one extra ${lowest[0]} session`,
      });
    }
    for (const a of x.dormant) {
      out.push({
        id: `balance.dormant.${a}`, attribute: 'BALANCE', title: `${a} is dormant.`,
        evidence: `No ${a} AXP for 4 active days running. Nothing has been lost: the first quest back pays a revival bonus.`,
        status: 'needs_attention', sample: 'All logs', period: P, minimum: 'None',
        suggestion: `any ${a} quest at Minimum`,
      });
    }
  }

  return out;
}

// ---------------------------------------------------------------------------
// D26 / OD-5 / AC-58 — the two monthly callouts
// ---------------------------------------------------------------------------

/** Standard-or-better completions out of the eligible opportunities, for one attribute. */
export interface CompletionRate { attribute: Attr; standardOrBetter: number; opportunities: number }

export const MIN_OPPORTUNITIES = 8;

export interface Callout { attribute: Attr; ratePct: number; pointGain?: number; opportunities: number }
export interface MonthlyCallouts {
  mostImproved: Callout | null;
  mostNeglected: Callout | null;
  /** Shown in place of a callout that has too little data. */
  mostImprovedNote: string | null;
  mostNeglectedNote: string | null;
}

/** A percentage to one decimal, rounded half up. 17 of 26 is 65.4, not 65.8. */
const ratePct = (c: CompletionRate): number =>
  c.opportunities === 0 ? 0 : Math.floor((c.standardOrBetter * 1000) / c.opportunities + 0.5) / 10;

/**
 * Most improved consistency is the largest percentage-point gain against the previous
 * month and needs at least 8 eligible opportunities in BOTH months. Most neglected is
 * the lowest rate this month and needs 8 this month. Below either minimum the report
 * shows "Insufficient data" rather than a conclusion.
 */
export function monthlyCallouts(thisMonth: CompletionRate[], previousMonth: CompletionRate[]): MonthlyCallouts {
  const prev = new Map(previousMonth.map((c) => [c.attribute, c]));

  let mostImproved: Callout | null = null;
  for (const now of thisMonth) {
    const before = prev.get(now.attribute);
    if (!before) continue;
    if (now.opportunities < MIN_OPPORTUNITIES || before.opportunities < MIN_OPPORTUNITIES) continue;
    const gain = Math.round((ratePct(now) - ratePct(before)) * 10) / 10;
    if (gain <= 0) continue;
    if (!mostImproved || gain > mostImproved.pointGain!) {
      mostImproved = { attribute: now.attribute, ratePct: ratePct(now), pointGain: gain, opportunities: now.opportunities };
    }
  }

  let mostNeglected: Callout | null = null;
  for (const now of thisMonth) {
    if (now.opportunities < MIN_OPPORTUNITIES) continue;
    const r = ratePct(now);
    if (!mostNeglected || r < mostNeglected.ratePct) {
      mostNeglected = { attribute: now.attribute, ratePct: r, opportunities: now.opportunities };
    }
  }

  const bothMonthsEligible = thisMonth.some((c) => {
    const b = prev.get(c.attribute);
    return c.opportunities >= MIN_OPPORTUNITIES && !!b && b.opportunities >= MIN_OPPORTUNITIES;
  });

  return {
    mostImproved,
    mostNeglected,
    mostImprovedNote: mostImproved ? null
      : bothMonthsEligible
        ? 'No attribute improved its Standard completion rate this month.'
        : `Insufficient data · no previous month with ${MIN_OPPORTUNITIES} or more Standard opportunities`,
    mostNeglectedNote: mostNeglected ? null
      : `Insufficient data · no attribute with ${MIN_OPPORTUNITIES} or more Standard opportunities this month`,
  };
}
