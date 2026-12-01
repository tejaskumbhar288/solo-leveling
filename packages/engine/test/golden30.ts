// The golden 30-day scenario (PRD 4.4, "Re-simulated first 30 days under these rules").
//
// The PRD records the OUTCOME of this simulation, not the day-by-day logs that produced it:
//   Level 20 · 5,376 Hunter XP · D-Rank Hunter · STR, COM and DIS reach D-Rank ·
//   INT and ANA end just under 600 AXP · the Hunter streak reaches 25 because the day-17
//   revenge trade reset only the Discipline streak.
//
// So this file reconstructs a scenario from those stated facts and freezes its whole output.
// Every choice below is a reading of the document, never a number tuned to match a total:
//
//   · 30 days from Monday 2 November 2026, the default Mon–Fri schedule.
//   · Day 5 is missed entirely, which is what breaks the Hunter streak. Days 6–30 then
//     count, giving exactly the stated streak of 25.
//   · Day 6 is a Minimum day. Arise needs every quest at Standard or better (6.5), so a
//     Minimum day back is what stops the streak being restored — without this the engine
//     correctly fires Arise and the streak reads 29, not 25.
//   · Day 17 is a revenge trade (R5 broken), a Violation. Its session is still REPORTED,
//     so the Hunter streak survives and only the Discipline streak resets — exactly the
//     behaviour the PRD calls out.
//   · The pre-session plan is saved from day 8, the start of week 2: a Hunter who builds
//     the habit after the first week. This is a narrative choice, not a fitted one.
//   · Log quality is set so the attributes land where the PRD says they land. That profile
//     is not arbitrary: STR, COM and DIS at D with INT and ANA below D is the ONLY shape
//     that yields a D-Rank Hunter at Level 20, because the median and weakest+1 caps both
//     need it. The document's own numbers are internally consistent.
import {
  DEFAULT_CONFIG, dayTypeOf, emptyLogs, finalizeDay, hunterRank, initialSnapshot,
  isoWeekday, levelFromTotal,
} from '../src';
import type { Attr, DayLogs, FinalizeOutput, LocalDay, ProgressSnapshot, Rank, SessionReport, Tier } from '../src';
import { cleanReport, days, withAnswer } from './helpers';

export const START: LocalDay = '2026-11-02';     // a Monday
export const MISSED_DAY = 5;
export const MINIMUM_DAY = 6;
export const REVENGE_DAY = 17;
export const PLAN_FROM_DAY = 8;
/** The figure printed in PRD 4.4. */
export const PRD_TOTAL_HUNTER_XP = 5376;

type Profile = 'none' | 'min' | 'std';

function logsFor(day: LocalDay, profile: Profile): DayLogs {
  const l = emptyLogs();
  if (profile === 'none') return l;
  const wd = isoWeekday(day);
  const sat = wd === 6;
  const sun = wd === 7;
  const std = profile === 'std';

  // Strength: a 38-minute moderate session on an active day, a light recovery one on Sunday.
  l.workouts = sun
    ? [{ minutes: std ? 25 : 12, intensity: 'light', kind: 'recovery' }]
    : [{ minutes: std ? 38 : 16, intensity: 'moderate', planned: std }];

  // Communication: the Standard day is the full set — revision quiz, five new words,
  // a grammar exercise and three rewrites.
  l.com = sat
    ? { reviewedWords: 10, reviewQuizAllWeek: std, newWordsWithUsage: 0, grammarExercises: 0, rewrites: 0, writingPiece: false, correctReviews: 12, grammarAccuracyPct: 80 }
    : sun
      ? { reviewedWords: 0, newWordsWithUsage: 0, grammarExercises: 0, rewrites: 0, writingPiece: false, weeklyQuizDone: true, grammarTestDone: std, paragraphDone: std, correctReviews: 14, grammarAccuracyPct: 80 }
      : { reviewedWords: 5, newWordsWithUsage: std ? 5 : 0, grammarExercises: std ? 1 : 0, rewrites: std ? 3 : 0, writingPiece: false, correctReviews: 8, grammarAccuracyPct: 80 };

  // Intelligence: a Hunter in month one still needs hints on most Mediums, which is why
  // INT ends below 600 despite hitting the Standard tier most days.
  const weekdayProblems = std ? 5 : 1;
  l.int = sat
    ? { newProblems: 0, revisions: std ? 3 : 1, weakTopicProblems: 0 }
    : sun
      ? { newProblems: 0, revisions: 0, weakTopicProblems: std ? 3 : 1 }
      : { newProblems: weekdayProblems, revisions: 0, weakTopicProblems: 0 };
  const count = sat || sun ? (std ? 3 : 1) : weekdayProblems;
  l.problems = Array.from({ length: count }, (_, i) => ({
    difficulty: (i < 2 ? 'E' : 'M') as 'E' | 'M',
    independence: (i === 0 ? 'independent' : 'hint') as 'independent' | 'hint',
    isRevision: false,
  }));

  // Analytical: ten questions at Level 1, seven correct.
  l.ana = { minutes: 15, questions: std ? 10 : 0, timedTest: false };
  l.aptitude = std ? [{ correctByLevel: [7, 0, 0], attempted: 10 }] : [{ correctByLevel: [2, 0, 0], attempted: 4 }];

  if (sat) l.study = { minutes: std ? 30 : 15, takeaways: std ? 3 : 0, linkedToJournal: false };
  if (sun) l.review = { acknowledged: true, writtenAnswers: 1, allItemsDone: std, ruleChangeRecorded: false, lastFocusGraded: false };
  return l;
}

export interface GoldenDay {
  n: number;
  day: LocalDay;
  type: string;
  hunterXp: number;
  multiplierBp: number | null;
  hunterStreak: number;
  disciplineStreak: number;
}

export interface GoldenResult {
  totalHunterXp: number;
  level: number;
  hunterRank: Rank;
  cappedBy: string;
  hunterStreak: number;
  disciplineStreak: number;
  axp: Record<Attr, number>;
  ranks: Record<Attr, Rank>;
  perDay: GoldenDay[];
  outs: FinalizeOutput[];
  snapshot: ProgressSnapshot;
}

/** Replays the whole scenario. Deterministic: no clock, no randomness. */
export function runGolden(): GoldenResult {
  const all = days(START, 30);
  let snap = initialSnapshot();
  const perDay: GoldenDay[] = [];
  const outs: FinalizeOutput[] = [];

  all.forEach((day, i) => {
    const n = i + 1;
    const type = dayTypeOf(day, DEFAULT_CONFIG);
    const profile: Profile = n === MISSED_DAY ? 'none' : n === MINIMUM_DAY ? 'min' : 'std';
    const tier: Tier = profile === 'none' ? 0 : profile === 'min' ? 1 : 2;
    void tier;

    let report: SessionReport | null = null;
    if (type === 'trading') {
      report = n === MISSED_DAY ? null
        : n === REVENGE_DAY ? withAnswer(cleanReport(), 'R5', false)
          : cleanReport();
    }

    const out = finalizeDay({
      day, type, sundayIsRest: false,
      logs: logsFor(day, profile),
      session: type === 'trading' ? { report, planBeforeWindow: n >= PLAN_FROM_DAY } : null,
      approvedDollarSlCents: 2000,
      maxDailyLossCents: null,
      gatesPassed: () => true,
      trialPassed: () => false,
      prior: snap,
    });

    outs.push(out);
    snap = out.next;
    perDay.push({
      n, day, type,
      hunterXp: out.dayResult.hxp?.total ?? 0,
      multiplierBp: out.dayResult.hxp?.multBp ?? null,
      hunterStreak: snap.streaks.hunter,
      disciplineStreak: snap.streaks.discipline,
    });
  });

  const level = levelFromTotal(snap.totalHxp).level;
  const hr = hunterRank(level, snap.ranks);
  return {
    totalHunterXp: snap.totalHxp,
    level,
    hunterRank: hr.rank,
    cappedBy: hr.cap,
    hunterStreak: snap.streaks.hunter,
    disciplineStreak: snap.streaks.discipline,
    axp: snap.axp,
    ranks: snap.ranks,
    perDay, outs, snapshot: snap,
  };
}
