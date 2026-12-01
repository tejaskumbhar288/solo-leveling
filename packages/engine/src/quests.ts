// Quest tiers per day template (PRD 3.1–3.2). Tiers are computed from logs, never ticked by hand.
import type { Attr, DayType, SessionOutcome, Tier } from './types';
import type { Workout, Problem, AptitudeSession } from './scoring';

export interface DayLogs {
  workouts: (Workout & { planned?: boolean; kind?: 'workout' | 'recovery' })[];
  com: {
    reviewedWords: number;      // words answered in the revision quiz today
    reviewQuizAllWeek?: boolean; // Saturday: quiz on all of this week's words
    newWordsWithUsage: number;
    grammarExercises: number;
    rewrites: number;
    writingPiece: boolean;
    sentencesUsingWeekWords?: number; // Saturday bonus
    weeklyQuizDone?: boolean;   // Sunday
    grammarTestDone?: boolean;  // Sunday
    paragraphDone?: boolean;    // Sunday
    rubricSelfGraded?: boolean; // Sunday
    correctReviews?: number;    // AXP input
    grammarAccuracyPct?: number | null; // AXP input
  };
  problems?: Problem[];          // AXP input (INT)
  aptitude?: AptitudeSession[];  // AXP input (ANA)
  int: { newProblems: number; revisions: number; weakTopicProblems: number };
  ana: { minutes: number; questions: number; timedTest: boolean };
  study?: { minutes: number; takeaways: number; linkedToJournal: boolean };
  review?: { acknowledged: boolean; writtenAnswers: number; allItemsDone: boolean; ruleChangeRecorded: boolean; lastFocusGraded: boolean };
}

export const emptyLogs = (): DayLogs => ({
  workouts: [],
  com: { reviewedWords: 0, newWordsWithUsage: 0, grammarExercises: 0, rewrites: 0, writingPiece: false },
  int: { newProblems: 0, revisions: 0, weakTopicProblems: 0 },
  ana: { minutes: 0, questions: 0, timedTest: false },
});

const t = (min: boolean, std: boolean, bonus: boolean): Tier => (min ? (std ? (bonus ? 3 : 2) : 1) : 0);
const sumMin = (ws: DayLogs['workouts'], kind?: 'recovery') =>
  ws.filter((w) => (kind ? w.kind === kind : w.kind !== 'recovery')).reduce((s, w) => s + w.minutes, 0);

export function strTier(type: DayType, l: DayLogs): Tier {
  if (type === 'sunday') {
    const total = sumMin(l.workouts, 'recovery') + sumMin(l.workouts);
    const long = l.workouts.some((w) => w.minutes >= 45);
    return t(total >= 10, total >= 20, total >= 20 && long && l.workouts.length >= 2);
  }
  const ws = l.workouts.filter((w) => w.kind !== 'recovery');
  const planned = ws.some((w) => w.planned);
  return t(sumMin(l.workouts) >= 15, planned, planned && ws.length >= 2);
}

export function comTier(type: DayType, l: DayLogs): Tier {
  const c = l.com;
  if (type === 'saturday') {
    const std = !!c.reviewQuizAllWeek;
    return t(c.reviewedWords >= 10 || std, std, std && (c.sentencesUsingWeekWords ?? 0) >= 5);
  }
  if (type === 'sunday') {
    const std = !!(c.weeklyQuizDone && c.grammarTestDone && c.paragraphDone);
    return t(!!c.weeklyQuizDone, std, std && !!c.rubricSelfGraded);
  }
  const std = c.reviewedWords >= 5 && c.newWordsWithUsage >= 5 && c.grammarExercises >= 1 && c.rewrites >= 3;
  return t(c.reviewedWords >= 5, std, std && (c.newWordsWithUsage >= 8 || c.writingPiece));
}

export function intTier(type: DayType, l: DayLogs): Tier {
  const i = l.int;
  if (type === 'saturday') return t(i.revisions >= 1, i.revisions >= 3, i.revisions >= 5 || (i.revisions >= 3 && i.newProblems >= 1));
  if (type === 'sunday') return t(i.weakTopicProblems >= 1, i.weakTopicProblems >= 3, i.weakTopicProblems >= 5);
  return t(i.newProblems >= 1, i.newProblems >= 5, i.newProblems >= 7 || (i.newProblems >= 5 && i.revisions >= 2));
}

export function anaTier(type: DayType, l: DayLogs): Tier {
  const a = l.ana;
  const min = a.minutes >= 10 || a.questions >= 10 || a.timedTest;
  const std = a.questions >= 10 || a.timedTest;
  if (type === 'sunday') return t(min, std, a.timedTest);
  return t(min, std, a.questions >= 20 || a.timedTest);
}

export function studyTier(l: DayLogs): Tier {
  const s = l.study;
  if (!s) return 0;
  const std = s.minutes >= 30 && s.takeaways >= 3;
  return t(s.minutes >= 15, std, std && s.linkedToJournal);
}

export function reviewTier(l: DayLogs): Tier {
  const r = l.review;
  if (!r) return 0;
  const std = r.allItemsDone;
  return t(r.acknowledged && r.writtenAnswers >= 1, std, std && r.ruleChangeRecorded && r.lastFocusGraded);
}

/** DIS trading-session tier from its outcome (3.2, 5.4). */
export function sessionTier(outcome: SessionOutcome, planBeforeWindow: boolean): Tier {
  if (outcome === 'violation' || outcome === 'unverified') return 0;
  if (outcome === 'minor') return 1;
  return planBeforeWindow ? 3 : 2;
}

export type DisQuest = 'session' | 'study' | 'review';
/** Which Discipline quest a day carries. Rest on Sunday moves the review to Saturday (3.1, AC-14). */
export function disQuestFor(type: DayType, sundayIsRest: boolean): DisQuest | null {
  if (type === 'rest') return null;
  if (type === 'trading') return 'session';
  if (type === 'sunday') return 'review';
  if (type === 'saturday' && sundayIsRest) return 'review';
  return 'study';
}

export interface TierInput { type: DayType; logs: DayLogs; sundayIsRest: boolean; sessionOutcome: SessionOutcome | null; planBeforeWindow: boolean }

export function evaluateTiers(x: TierInput): Record<Attr, Tier> | null {
  if (x.type === 'rest') return null;
  const dq = disQuestFor(x.type, x.sundayIsRest);
  const dis: Tier =
    dq === 'session' ? sessionTier(x.sessionOutcome ?? 'unverified', x.planBeforeWindow)
      : dq === 'review' ? reviewTier(x.logs)
        : studyTier(x.logs);
  return { STR: strTier(x.type, x.logs), COM: comTier(x.type, x.logs), INT: intTier(x.type, x.logs), ANA: anaTier(x.type, x.logs), DIS: dis };
}
