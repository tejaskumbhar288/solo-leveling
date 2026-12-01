// Weekly challenges and the Weekly Raid Clear (PRD 7.1), settled when Sunday finalizes.
// Each completed challenge pays 75 Hunter XP; all five pay a further 100, so the maximum
// is 475 a week. These are one-off rewards, OUTSIDE the daily ceiling (7.2).
import { rankIndex } from './types';
import type { Attr, LocalDay, Rank } from './types';

export const CHALLENGE_XP = 75;
export const RAID_CLEAR_XP = 100;
export const MAX_WEEKLY_XP = 5 * CHALLENGE_XP + RAID_CLEAR_XP; // 475

export type ChallengeCode = 'unbroken_blade' | 'iron_week' | 'lexicon_hunt' | 'dungeon_sweep' | 'mind_gate';

export interface ChallengeDef {
  code: ChallengeCode;
  attribute: Attr;
  name: string;
  /** How the goal is described on the Quest Board. */
  target: string;
  /** Multiplier applied to the Standard setting: targets are Standard x 5 days. */
  standardDays: number;
  qualityBar: { id: string; label: string; basePercent: number } | null;
}

export const CHALLENGES: ChallengeDef[] = [
  {
    code: 'unbroken_blade', attribute: 'DIS', name: 'Unbroken Blade',
    target: 'Every trading session of the week verified', standardDays: 0,
    qualityBar: null, // its bar is "zero major violations", a count not a percentage
  },
  { code: 'iron_week', attribute: 'STR', name: 'Iron Week', target: '5 workouts at Standard', standardDays: 5, qualityBar: null },
  {
    code: 'lexicon_hunt', attribute: 'COM', name: 'Lexicon Hunt', target: '25 new words', standardDays: 5,
    qualityBar: { id: 'review_accuracy', label: 'review accuracy', basePercent: 75 },
  },
  {
    code: 'dungeon_sweep', attribute: 'INT', name: 'Dungeon Sweep', target: '25 problems', standardDays: 5,
    qualityBar: { id: 'independent', label: 'solved independently', basePercent: 30 },
  },
  {
    code: 'mind_gate', attribute: 'ANA', name: 'Mind Gate', target: '5 sessions', standardDays: 5,
    qualityBar: { id: 'accuracy', label: 'accuracy', basePercent: 65 },
  },
];

/** The quality bars rise by 5 percentage points per attribute rank above D (7.1). */
export function qualityBarFor(base: number, rank: Rank): number {
  const above = Math.max(0, rankIndex(rank) - rankIndex('D'));
  return Math.min(100, base + 5 * above);
}

/** What the week actually produced, per attribute. */
export interface WeekTotals {
  /** DIS: eligible trading sessions in the week, and how many were verified. */
  eligibleSessions: number;
  verifiedSessions: number;
  majorViolations: number;
  /** An off-schedule incident is a major violation and fails Unbroken Blade. */
  offScheduleIncidents: number;

  standardWorkouts: number;

  newWords: number;
  wordReviews: number;
  correctWordReviews: number;

  problems: number;
  independentProblems: number;

  aptitudeSessions: number;
  aptitudeAttempted: number;
  aptitudeCorrect: number;
}

export const emptyWeekTotals = (): WeekTotals => ({
  eligibleSessions: 0, verifiedSessions: 0, majorViolations: 0, offScheduleIncidents: 0,
  standardWorkouts: 0,
  newWords: 0, wordReviews: 0, correctWordReviews: 0,
  problems: 0, independentProblems: 0,
  aptitudeSessions: 0, aptitudeAttempted: 0, aptitudeCorrect: 0,
});

/** The Standard targets a week's goals are computed from (Standard setting x 5 days). */
export interface StandardTargets { workouts: number; newWordsPerDay: number; problemsPerDay: number; aptitudeSessions: number }
export const DEFAULT_STANDARDS: StandardTargets = { workouts: 1, newWordsPerDay: 5, problemsPerDay: 5, aptitudeSessions: 1 };

export interface ChallengeResult {
  code: ChallengeCode;
  attribute: Attr;
  name: string;
  target: string;
  progress: number;
  goal: number;
  qualityBar: { id: string; label: string; required: number; value: number | null; met: boolean } | null;
  complete: boolean;
  xp: number;
}

export interface WeeklySettlement {
  weekStart: LocalDay;
  challenges: ChallengeResult[];
  raidClear: boolean;
  totalXp: number;
}

/** A percentage to one decimal, rounded half up. 17 of 26 is 65.4, not 65.8. */
const pct = (part: number, whole: number): number | null =>
  whole === 0 ? null : Math.floor((part * 1000) / whole + 0.5) / 10;

/**
 * Settle the week. Pure: the caller supplies the totals and the ranks that applied.
 *
 * Unbroken Blade uses the ACTUAL eligible trading sessions in the week, so market
 * holidays and a weekday rest day shrink the goal rather than failing it (7.1).
 */
export function settleWeek(
  weekStart: LocalDay,
  totals: WeekTotals,
  ranks: Record<Attr, Rank>,
  standards: StandardTargets = DEFAULT_STANDARDS,
): WeeklySettlement {
  const results: ChallengeResult[] = [];

  for (const def of CHALLENGES) {
    let progress = 0;
    let goal = 0;
    let barValue: number | null = null;
    let barMet = true;

    switch (def.code) {
      case 'unbroken_blade': {
        goal = totals.eligibleSessions;
        progress = totals.verifiedSessions;
        // Its quality bar is a count: zero major violations, incidents included.
        barMet = totals.majorViolations + totals.offScheduleIncidents === 0;
        break;
      }
      case 'iron_week': {
        goal = standards.workouts * def.standardDays;
        progress = totals.standardWorkouts;
        break;
      }
      case 'lexicon_hunt': {
        goal = standards.newWordsPerDay * def.standardDays;
        progress = totals.newWords;
        barValue = pct(totals.correctWordReviews, totals.wordReviews);
        break;
      }
      case 'dungeon_sweep': {
        goal = standards.problemsPerDay * def.standardDays;
        progress = totals.problems;
        barValue = pct(totals.independentProblems, totals.problems);
        break;
      }
      case 'mind_gate': {
        goal = standards.aptitudeSessions * def.standardDays;
        progress = totals.aptitudeSessions;
        barValue = pct(totals.aptitudeCorrect, totals.aptitudeAttempted);
        break;
      }
    }

    let bar: ChallengeResult['qualityBar'] = null;
    if (def.qualityBar) {
      const required = qualityBarFor(def.qualityBar.basePercent, ranks[def.attribute]);
      // No sample at all cannot clear a quality bar.
      barMet = barValue !== null && barValue >= required;
      bar = { id: def.qualityBar.id, label: def.qualityBar.label, required, value: barValue, met: barMet };
    }

    // A week with no eligible session cannot complete Unbroken Blade: there is nothing
    // to have been disciplined about, and a goal of 0 must not pay 75 XP for free.
    const targetMet = goal > 0 && progress >= goal;
    const complete = targetMet && barMet;
    results.push({
      code: def.code, attribute: def.attribute, name: def.name, target: def.target,
      progress, goal, qualityBar: bar, complete, xp: complete ? CHALLENGE_XP : 0,
    });
  }

  const raidClear = results.every((r) => r.complete);
  const totalXp = results.reduce((s, r) => s + r.xp, 0) + (raidClear ? RAID_CLEAR_XP : 0);
  if (totalXp > MAX_WEEKLY_XP) throw new Error(`invariant: weekly XP ${totalXp} > ${MAX_WEEKLY_XP}`);
  return { weekStart, challenges: results, raidClear, totalXp };
}
