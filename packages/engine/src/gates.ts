// Mastery gates and Reassessment Trials (PRD 4.3). Lock 2 of every rank-up.
//
// A rank-up needs all three locks: AXP (scoring.ts), these gates, and from C-Rank upward a
// trial. Gates are pure functions of aggregate statistics the API computes from history;
// nothing here reads a clock or a database.
import { RANKS, rankAt, rankIndex } from './types';
import type { Attr, LocalDay, Rank } from './types';
import { addDays, daysBetween } from './calendar';

export type GateUnit = 'count' | 'percent' | 'weeks' | 'flag';

export interface GateCheck {
  id: string;
  label: string;
  current: number;
  required: number;
  unit: GateUnit;
  met: boolean;
  /** True when the measure has no value yet (too few sessions, no old words to retest). */
  insufficientData: boolean;
}

/**
 * A disciplined session is a VERIFIED Mon–Fri trading session with status Disciplined
 * (PRD 5.4). Unverified sessions never count, and weekend Discipline AXP helps the AXP
 * lock but never a session gate.
 */
export interface DisGateStats {
  disciplinedSessions: number;
  /** Adherence over the last N verified sessions, null until N exist (PRD 5.5). */
  adherenceLast20: number | null;
  adherenceLast40: number | null;
  adherenceLast60: number | null;
  adherenceLast100: number | null;
  revengeLast10: number;
  majorViolationsLast30Days: number;
  /** The current unbroken run, which is also the DIS trial. */
  consecutiveDisciplined: number;
}

export interface IntGateStats {
  solved: number;
  independent: number;
  mediumsIndependent: number;
  hardsIndependent: number;
  independentPctLast30: number | null;
  independentPctLast50: number | null;
  /** Of the 18 NeetCode topics. */
  topicsCovered: number;
  neetcode150Done: boolean;
  revisionRetentionPct: number | null;
}

export interface ComGateStats {
  words: number;
  reviewAccuracyPct: number | null;
  /** Retention measured on words at least 30 days old. */
  retentionPct: number | null;
  /** S-Rank: that retention has held for 90 days. */
  retentionHeld90Days: boolean;
  grammarTopics: number;
}

export interface StrGateStats {
  standardWorkouts: number;
  workouts: number;
  /** A8-style reading of "≥4/week over 8 weeks": consecutive complete weeks with ≥4 workouts. */
  consecutiveWeeksWith4Plus: number;
}

export interface AnaGateStats {
  questions: number;
  accuracyPct: number | null;
  level2AccuracyPct: number | null;
  level23AccuracyPct: number | null;
  level3AccuracyPct: number | null;
  /** Of the 6 areas: quant, logical, patterns, verbal, puzzles, critical. */
  areasCovered: number;
}

export interface GateStats {
  DIS: DisGateStats;
  INT: IntGateStats;
  COM: ComGateStats;
  STR: StrGateStats;
  ANA: AnaGateStats;
}

export const emptyGateStats = (): GateStats => ({
  DIS: {
    disciplinedSessions: 0, adherenceLast20: null, adherenceLast40: null, adherenceLast60: null,
    adherenceLast100: null, revengeLast10: 0, majorViolationsLast30Days: 0, consecutiveDisciplined: 0,
  },
  INT: {
    solved: 0, independent: 0, mediumsIndependent: 0, hardsIndependent: 0,
    independentPctLast30: null, independentPctLast50: null, topicsCovered: 0,
    neetcode150Done: false, revisionRetentionPct: null,
  },
  COM: { words: 0, reviewAccuracyPct: null, retentionPct: null, retentionHeld90Days: false, grammarTopics: 0 },
  STR: { standardWorkouts: 0, workouts: 0, consecutiveWeeksWith4Plus: 0 },
  ANA: { questions: 0, accuracyPct: null, level2AccuracyPct: null, level23AccuracyPct: null, level3AccuracyPct: null, areasCovered: 0 },
});

// ---------- the gate table (PRD 4.3) ----------

type Spec<S> = { id: string; label: string; required: number; unit: GateUnit; read: (s: S) => number | null };

const n = <S>(id: string, label: string, required: number, read: (s: S) => number): Spec<S> =>
  ({ id, label, required, unit: 'count', read });
const pct = <S>(id: string, label: string, required: number, read: (s: S) => number | null): Spec<S> =>
  ({ id, label, required, unit: 'percent', read });
const weeks = <S>(id: string, label: string, required: number, read: (s: S) => number): Spec<S> =>
  ({ id, label, required, unit: 'weeks', read });
const flag = <S>(id: string, label: string, read: (s: S) => boolean): Spec<S> =>
  ({ id, label, required: 1, unit: 'flag', read: (s) => (read(s) ? 1 : 0) });

type Up = Exclude<Rank, 'E'>;

const DIS_GATES: Record<Up, Spec<DisGateStats>[]> = {
  D: [n('dis.sessions', 'disciplined sessions', 10, (s) => s.disciplinedSessions)],
  C: [
    n('dis.sessions', 'disciplined sessions', 30, (s) => s.disciplinedSessions),
    pct('dis.adherence20', 'adherence (last 20)', 85, (s) => s.adherenceLast20),
    { id: 'dis.revenge10', label: 'revenge trades (last 10)', required: 0, unit: 'count', read: (s) => s.revengeLast10 },
  ],
  B: [
    n('dis.sessions', 'disciplined sessions', 60, (s) => s.disciplinedSessions),
    pct('dis.adherence40', 'adherence (last 40)', 90, (s) => s.adherenceLast40),
    { id: 'dis.major30d', label: 'major violations in 30 days', required: 1, unit: 'count', read: (s) => s.majorViolationsLast30Days },
  ],
  A: [
    n('dis.sessions', 'disciplined sessions', 120, (s) => s.disciplinedSessions),
    pct('dis.adherence60', 'adherence (last 60)', 95, (s) => s.adherenceLast60),
  ],
  S: [
    n('dis.sessions', 'disciplined sessions', 250, (s) => s.disciplinedSessions),
    pct('dis.adherence100', 'adherence (last 100)', 97, (s) => s.adherenceLast100),
  ],
};

/** Gates whose requirement is a MAXIMUM, not a minimum (zero revenge, at most one violation). */
const AT_MOST = new Set(['dis.revenge10', 'dis.major30d']);

const INT_GATES: Record<Up, Spec<IntGateStats>[]> = {
  D: [
    n('int.solved', 'problems solved', 30, (s) => s.solved),
    n('int.independent', 'solved independently', 10, (s) => s.independent),
  ],
  C: [
    n('int.solved', 'problems solved', 100, (s) => s.solved),
    n('int.mediums', 'Mediums solved independently', 40, (s) => s.mediumsIndependent),
    pct('int.indep30', 'independent (last 30)', 50, (s) => s.independentPctLast30),
  ],
  B: [
    n('int.solved', 'problems solved', 200, (s) => s.solved),
    n('int.hards', 'Hards solved independently', 10, (s) => s.hardsIndependent),
    pct('int.indep50', 'independent (last 50)', 65, (s) => s.independentPctLast50),
    n('int.topics', 'NeetCode topics covered', 18, (s) => s.topicsCovered),
  ],
  A: [
    flag('int.nc150', 'NeetCode 150 complete', (s) => s.neetcode150Done),
    n('int.hards', 'Hards solved independently', 25, (s) => s.hardsIndependent),
    pct('int.retention', 'revision retention', 80, (s) => s.revisionRetentionPct),
  ],
  S: [
    n('int.solved', 'problems solved', 400, (s) => s.solved),
    n('int.hards', 'Hards solved independently', 60, (s) => s.hardsIndependent),
  ],
};

const COM_GATES: Record<Up, Spec<ComGateStats>[]> = {
  D: [
    n('com.words', 'words learned', 100, (s) => s.words),
    pct('com.accuracy', 'review accuracy', 70, (s) => s.reviewAccuracyPct),
  ],
  C: [
    n('com.words', 'words learned', 300, (s) => s.words),
    pct('com.retention', 'retention (words 30+ days old)', 75, (s) => s.retentionPct),
    n('com.grammar', 'grammar topics', 10, (s) => s.grammarTopics),
  ],
  B: [
    n('com.words', 'words learned', 600, (s) => s.words),
    pct('com.retention', 'retention (words 30+ days old)', 80, (s) => s.retentionPct),
    n('com.grammar', 'grammar topics', 25, (s) => s.grammarTopics),
  ],
  A: [
    n('com.words', 'words learned', 1000, (s) => s.words),
    pct('com.retention', 'retention (words 30+ days old)', 85, (s) => s.retentionPct),
  ],
  S: [
    n('com.words', 'words learned', 1500, (s) => s.words),
    pct('com.retention', 'retention (words 30+ days old)', 85, (s) => s.retentionPct),
    flag('com.held90', 'retention held for 90 days', (s) => s.retentionHeld90Days),
  ],
};

const STR_GATES: Record<Up, Spec<StrGateStats>[]> = {
  D: [n('str.standard', 'Standard workouts', 20, (s) => s.standardWorkouts)],
  C: [
    n('str.workouts', 'workouts', 60, (s) => s.workouts),
    weeks('str.weeks8', 'consecutive weeks with 4+ workouts', 8, (s) => s.consecutiveWeeksWith4Plus),
  ],
  B: [
    n('str.workouts', 'workouts', 150, (s) => s.workouts),
    weeks('str.weeks16', 'consecutive weeks with 4+ workouts', 16, (s) => s.consecutiveWeeksWith4Plus),
  ],
  A: [n('str.workouts', 'workouts', 300, (s) => s.workouts)],
  S: [n('str.workouts', 'workouts', 500, (s) => s.workouts)],
};

const ANA_GATES: Record<Up, Spec<AnaGateStats>[]> = {
  D: [
    n('ana.questions', 'questions answered', 100, (s) => s.questions),
    pct('ana.accuracy', 'accuracy', 60, (s) => s.accuracyPct),
  ],
  C: [
    n('ana.questions', 'questions answered', 400, (s) => s.questions),
    pct('ana.level2', 'accuracy at Level 2', 70, (s) => s.level2AccuracyPct),
    n('ana.areas', 'areas covered', 4, (s) => s.areasCovered),
  ],
  B: [
    n('ana.questions', 'questions answered', 1000, (s) => s.questions),
    pct('ana.level23', 'accuracy at Levels 2–3', 75, (s) => s.level23AccuracyPct),
    n('ana.areas', 'areas covered', 6, (s) => s.areasCovered),
  ],
  A: [
    n('ana.questions', 'questions answered', 2000, (s) => s.questions),
    pct('ana.level3', 'accuracy at Level 3', 80, (s) => s.level3AccuracyPct),
  ],
  S: [
    n('ana.questions', 'questions answered', 3000, (s) => s.questions),
    pct('ana.level3', 'accuracy at Level 3', 85, (s) => s.level3AccuracyPct),
  ],
};

const TABLE = { DIS: DIS_GATES, INT: INT_GATES, COM: COM_GATES, STR: STR_GATES, ANA: ANA_GATES } as const;

/** The gate checklist for one rank-up, exactly as the Attributes board lists it. */
export function evaluateGates(attr: Attr, target: Rank, stats: GateStats): GateCheck[] {
  if (target === 'E') return [];
  const specs = TABLE[attr][target as Up] as Spec<unknown>[];
  const s = stats[attr] as unknown;
  return specs.map((spec) => {
    const raw = spec.read(s);
    const atMost = AT_MOST.has(spec.id);
    // A percentage with no sample yet is NOT a pass: the System shows "Insufficient data"
    // rather than concluding (PRD section 9).
    const insufficientData = raw === null;
    const current = raw ?? 0;
    const met = insufficientData ? false : atMost ? current <= spec.required : current >= spec.required;
    return { id: spec.id, label: spec.label, current, required: spec.required, unit: spec.unit, met, insufficientData };
  });
}

export const gatesPassed = (attr: Attr, target: Rank, stats: GateStats): boolean =>
  target === 'E' || evaluateGates(attr, target, stats).every((g) => g.met);

// ---------- Reassessment Trials (PRD 4.3) ----------

/**
 * `automatic` trials the System can settle itself (a run of sessions, the Improvement Index).
 * `recorded` trials the Hunter takes and records the result of.
 */
export type TrialKind = 'automatic' | 'recorded';

export interface TrialDef {
  attribute: Attr;
  targetRank: Up;
  kind: TrialKind;
  description: string;
  /** For automatic trials: the threshold, read from gate stats or the Improvement Index. */
  required?: number;
}

export const TRIALS: TrialDef[] = [
  { attribute: 'DIS', targetRank: 'C', kind: 'automatic', required: 10, description: '10 disciplined sessions in a row' },
  { attribute: 'DIS', targetRank: 'B', kind: 'automatic', required: 20, description: '20 disciplined sessions in a row' },
  { attribute: 'DIS', targetRank: 'A', kind: 'automatic', required: 40, description: '40 disciplined sessions in a row' },
  { attribute: 'DIS', targetRank: 'S', kind: 'automatic', required: 60, description: '60 disciplined sessions in a row' },

  { attribute: 'INT', targetRank: 'C', kind: 'recorded', description: '2 unseen Mediums, 45 minutes each' },
  { attribute: 'INT', targetRank: 'B', kind: 'recorded', description: '2 Mediums in 25 minutes each + 1 Hard in 45' },
  { attribute: 'INT', targetRank: 'A', kind: 'recorded', description: '2 Mediums + 1 Hard in 90 minutes' },
  { attribute: 'INT', targetRank: 'S', kind: 'recorded', description: '3 contest problems in 90 minutes' },

  { attribute: 'COM', targetRank: 'C', kind: 'recorded', description: '25-word random recall, 80% or better' },
  { attribute: 'COM', targetRank: 'B', kind: 'recorded', description: 'Rubric trial: a professional email and a rewrite set' },
  { attribute: 'COM', targetRank: 'A', kind: 'recorded', description: 'Rubric trial: a 2-minute recorded explanation' },
  { attribute: 'COM', targetRank: 'S', kind: 'recorded', description: 'Rubric trial: a 5-minute technical talk' },

  { attribute: 'STR', targetRank: 'C', kind: 'automatic', required: 15, description: 'Improvement Index of 15% or better' },
  { attribute: 'STR', targetRank: 'B', kind: 'automatic', required: 30, description: 'Improvement Index of 30% or better' },
  { attribute: 'STR', targetRank: 'A', kind: 'automatic', required: 50, description: 'Improvement Index of 50% or better' },
  { attribute: 'STR', targetRank: 'S', kind: 'automatic', required: 75, description: 'Improvement Index of 75% or better' },

  { attribute: 'ANA', targetRank: 'C', kind: 'recorded', description: '20-question timed test, 70% or better' },
  { attribute: 'ANA', targetRank: 'B', kind: 'recorded', description: '30 questions timed, 75% or better' },
  { attribute: 'ANA', targetRank: 'A', kind: 'recorded', description: 'Full mock, 80% or better' },
  { attribute: 'ANA', targetRank: 'S', kind: 'recorded', description: 'Hardest-tier timed test, 85% or better' },
];

export const trialFor = (attr: Attr, target: Rank): TrialDef | null =>
  TRIALS.find((t) => t.attribute === attr && t.targetRank === target) ?? null;

export interface TrialAttempt { attribute: Attr; targetRank: Rank; passed: boolean; day: LocalDay }

export interface TrialState {
  def: TrialDef | null;
  /** D-Rank needs no trial, so there is nothing to take. */
  applicable: boolean;
  passed: boolean;
  /** A failed trial costs nothing and can be retried after 7 days (PRD 4.3). */
  retryAfter: LocalDay | null;
  available: boolean;
  attempts: TrialAttempt[];
}

export const TRIAL_RETRY_DAYS = 7;
/** A passed Reassessment Gate pays 100 Hunter XP, outside the daily ceiling (PRD 7.2). */
export const TRIAL_XP = 100;

/**
 * The trial lock for one rank-up. `today` decides only whether a retry cooldown has
 * elapsed; nothing here reads a clock.
 */
export function trialState(
  attr: Attr, target: Rank, attempts: TrialAttempt[], today: LocalDay,
  auto?: { disciplinedRun?: number; improvementIndexPct?: number | null },
): TrialState {
  const def = trialFor(attr, target);
  const mine = attempts
    .filter((a) => a.attribute === attr && a.targetRank === target)
    .sort((a, b) => (a.day < b.day ? -1 : a.day > b.day ? 1 : 0));

  if (!def) {
    // D-Rank (and E) need no trial: the lock is open by definition.
    return { def: null, applicable: false, passed: true, retryAfter: null, available: false, attempts: mine };
  }

  if (def.kind === 'automatic') {
    const value = attr === 'DIS' ? auto?.disciplinedRun ?? 0 : auto?.improvementIndexPct ?? null;
    const passed = value !== null && value >= (def.required ?? 0);
    // An automatic trial is settled by the System, so it has no cooldown to wait out.
    return { def, applicable: true, passed, retryAfter: null, available: !passed, attempts: mine };
  }

  const passed = mine.some((a) => a.passed);
  const lastFail = [...mine].reverse().find((a) => !a.passed);
  const retryAfter = passed || !lastFail ? null : addDays(lastFail.day, TRIAL_RETRY_DAYS);
  const available = !passed && (retryAfter === null || daysBetween(retryAfter, today) >= 0);
  return { def, applicable: true, passed, retryAfter, available, attempts: mine };
}

export const trialPassed = (
  attr: Attr, target: Rank, attempts: TrialAttempt[], today: LocalDay,
  auto?: { disciplinedRun?: number; improvementIndexPct?: number | null },
): boolean => trialState(attr, target, attempts, today, auto).passed;

// ---------- Strength Improvement Index (PRD 4.3) ----------

export interface StrengthTests { pushups: number; plankSeconds: number; squats: number; run2kmSeconds: number }

/**
 * The average % improvement across the four tests. For the 2 km run, improvement is
 * (baseline time − new time) ÷ baseline time, because a lower time is better.
 * Returned in whole percent, rounded half up; negative when performance has fallen.
 */
export function improvementIndexPct(baseline: StrengthTests, latest: StrengthTests): number | null {
  if (baseline.pushups <= 0 || baseline.plankSeconds <= 0 || baseline.squats <= 0 || baseline.run2kmSeconds <= 0) {
    return null; // no usable baseline yet
  }
  const parts = [
    (latest.pushups - baseline.pushups) / baseline.pushups,
    (latest.plankSeconds - baseline.plankSeconds) / baseline.plankSeconds,
    (latest.squats - baseline.squats) / baseline.squats,
    (baseline.run2kmSeconds - latest.run2kmSeconds) / baseline.run2kmSeconds,
  ];
  const mean = parts.reduce((a, b) => a + b, 0) / parts.length;
  return Math.floor(mean * 100 + 0.5);
}

// ---------- Communication rubric (PRD 4.3) ----------

export interface Rubric { grammar: number; clarity: number; vocabulary: number; sentenceConstruction: number }

/**
 * A pass needs an average of 3.0 or better with nothing below 2 (B-Rank), or 3.5 or
 * better with nothing below 3 (A and S). Scored in tenths, so no float comparison.
 */
export function rubricPassed(r: Rubric, target: Rank): boolean {
  const scores = [r.grammar, r.clarity, r.vocabulary, r.sentenceConstruction];
  if (scores.some((s) => s < 1 || s > 4 || !Number.isInteger(s))) throw new Error('rubric scores are 1–4 integers');
  const sumTenths = scores.reduce((a, b) => a + b, 0) * 10;
  const avgTenths = sumTenths / scores.length;
  const strict = target === 'A' || target === 'S';
  return strict ? avgTenths >= 35 && scores.every((s) => s >= 3) : avgTenths >= 30 && scores.every((s) => s >= 2);
}

// ---------- the next rank-up, for the Attributes board ----------

export interface RankUpView {
  current: Rank;
  next: Rank | null;
  axp: { current: number; required: number; met: boolean };
  gates: GateCheck[];
  trial: TrialState;
  /** Locks 1 and 2 are open but the trial is not taken: a Reassessment Gate quest spawns. */
  gateQuestDue: boolean;
  allLocksOpen: boolean;
}

export const AXP_FOR_RANK: Record<Up, number> = { D: 600, C: 2000, B: 5000, A: 10000, S: 20000 };

export function rankUpView(
  attr: Attr, current: Rank, axp: number, stats: GateStats,
  attempts: TrialAttempt[], today: LocalDay,
  auto?: { disciplinedRun?: number; improvementIndexPct?: number | null },
): RankUpView {
  const i = rankIndex(current);
  if (i >= RANKS.length - 1) {
    return {
      current, next: null,
      axp: { current: axp, required: axp, met: true },
      gates: [],
      trial: { def: null, applicable: false, passed: true, retryAfter: null, available: false, attempts: [] },
      gateQuestDue: false, allLocksOpen: false,
    };
  }
  const next = rankAt(i + 1) as Up;
  const required = AXP_FOR_RANK[next];
  const gates = evaluateGates(attr, next, stats);
  const trial = trialState(attr, next, attempts, today, auto);
  const axpMet = axp >= required;
  const gatesMet = gates.every((g) => g.met);
  return {
    current, next,
    axp: { current: axp, required, met: axpMet },
    gates,
    trial,
    gateQuestDue: axpMet && gatesMet && trial.applicable && !trial.passed,
    allLocksOpen: axpMet && gatesMet && trial.passed,
  };
}
