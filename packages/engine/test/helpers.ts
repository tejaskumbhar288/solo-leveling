import { emptyLogs, finalizeDay, initialSnapshot, dayTypeOf, DEFAULT_CONFIG, isoWeekday } from '../src';
import type { DayLogs, FinalizeOutput, ProgressSnapshot, SessionReport, LocalDay, Tier, RuleId } from '../src';

/** Logs that put every non-DIS quest at the given tier on a trading day. */
export function tradingLogs(tier: Tier): DayLogs {
  const l = emptyLogs();
  if (tier >= 1) {
    l.workouts = [{ minutes: 30, intensity: 'moderate', planned: tier >= 2 }];
    if (tier === 3) l.workouts.push({ minutes: 20, intensity: 'light' });
    l.com = { reviewedWords: 5, newWordsWithUsage: tier >= 2 ? (tier === 3 ? 8 : 5) : 0, grammarExercises: tier >= 2 ? 1 : 0, rewrites: tier >= 2 ? 3 : 0, writingPiece: false, correctReviews: 4, grammarAccuracyPct: 80 };
    l.int = { newProblems: tier === 1 ? 1 : tier === 2 ? 5 : 7, revisions: 0, weakTopicProblems: 0 };
    l.problems = Array.from({ length: l.int.newProblems }, () => ({ difficulty: 'M' as const, independence: 'independent' as const, isRevision: false }));
    l.ana = { minutes: 15, questions: tier === 1 ? 0 : tier === 2 ? 10 : 20, timedTest: false };
    l.aptitude = [{ correctByLevel: [Math.max(0, l.ana.questions - 2), 0, 0], attempted: l.ana.questions }];
  }
  return l;
}

/** Weekend logs: non-DIS at tier, plus Study (Saturday) or Review (Sunday) at disTier. */
export function weekendLogs(day: LocalDay, tier: Tier, disTier: Tier): DayLogs {
  const l = emptyLogs();
  const sat = isoWeekday(day) === 6;
  if (tier >= 1) {
    l.workouts = sat ? [{ minutes: 30, intensity: 'moderate', planned: tier >= 2 }] : [{ minutes: tier >= 2 ? 25 : 12, intensity: 'light', kind: 'recovery' }];
    if (tier === 3) l.workouts.push({ minutes: 45, intensity: 'light' });
    l.com = sat
      ? { reviewedWords: 10, reviewQuizAllWeek: tier >= 2, sentencesUsingWeekWords: tier === 3 ? 5 : 0, newWordsWithUsage: 0, grammarExercises: 0, rewrites: 0, writingPiece: false }
      : { reviewedWords: 0, newWordsWithUsage: 0, grammarExercises: 0, rewrites: 0, writingPiece: false, weeklyQuizDone: true, grammarTestDone: tier >= 2, paragraphDone: tier >= 2, rubricSelfGraded: tier === 3 };
    l.int = sat ? { newProblems: tier === 3 ? 1 : 0, revisions: tier === 1 ? 1 : 3, weakTopicProblems: 0 } : { newProblems: 0, revisions: 0, weakTopicProblems: [0, 1, 3, 5][tier]! };
    l.ana = { minutes: 15, questions: tier === 1 ? 0 : 10, timedTest: tier === 3 };
  }
  if (sat && disTier >= 1) l.study = { minutes: disTier >= 2 ? 30 : 15, takeaways: disTier >= 2 ? 3 : 0, linkedToJournal: disTier === 3 };
  if (!sat && disTier >= 1) l.review = { acknowledged: true, writtenAnswers: 1, allItemsDone: disTier >= 2, ruleChangeRecorded: disTier === 3, lastFocusGraded: disTier === 3 };
  return l;
}

const yes = (): Partial<Record<RuleId, boolean>> => ({ R1: true, R2: true, R3b: true, R3c: true, R4: true, R5: true, R6: true, R7: true });
export const cleanReport = (over: Partial<SessionReport> = {}): SessionReport => ({
  trades: [{ plannedDollarSlCents: 1800, exitType: 'stop' }],
  answers: yes(),
  journal: true,
  ...over,
});
export const noTradeReport = (reason: NonNullable<SessionReport['noTrade']>['reason'] = 'no_valid_setup', hesitation = false): SessionReport => ({
  trades: [], answers: {}, journal: true, noTrade: { reason, hesitation, checkInInWindow: true, note: 'ok' },
});
export const withAnswer = (r: SessionReport, id: RuleId, v: boolean): SessionReport => ({ ...r, answers: { ...r.answers, [id]: v } });

export interface DayPlan { day: LocalDay; tier?: Tier; disTier?: Tier; report?: SessionReport | null; plan?: boolean; rest?: boolean }

/** Run a sequence of days through finalizeDay. */
export function run(days: DayPlan[], start: ProgressSnapshot = initialSnapshot()): { snap: ProgressSnapshot; outs: FinalizeOutput[] } {
  let snap = start;
  const outs: FinalizeOutput[] = [];
  for (const d of days) {
    const type = dayTypeOf(d.day, DEFAULT_CONFIG, !!d.rest);
    const tier = d.tier ?? 2;
    const logs = type === 'saturday' || type === 'sunday' ? weekendLogs(d.day, tier, d.disTier ?? 2) : type === 'rest' ? emptyLogs() : tradingLogs(tier);
    const out = finalizeDay({
      day: d.day, type, sundayIsRest: false, logs,
      session: type === 'trading' ? { report: d.report === undefined ? cleanReport() : d.report, planBeforeWindow: !!d.plan } : null,
      approvedDollarSlCents: 2000, maxDailyLossCents: null,
      gatesPassed: () => true, trialPassed: () => false, prior: snap,
    });
    outs.push(out);
    snap = out.next;
  }
  return { snap, outs };
}

/** Consecutive local days from a start date. */
export function days(start: LocalDay, n: number): LocalDay[] {
  const out: LocalDay[] = [];
  const t0 = Date.UTC(+start.slice(0, 4), +start.slice(5, 7) - 1, +start.slice(8, 10));
  for (let i = 0; i < n; i++) out.push(new Date(t0 + i * 86_400_000).toISOString().slice(0, 10));
  return out;
}
export const hxpOf = (o: FinalizeOutput) => o.ledger.filter((l) => l.currency === 'HXP' && l.sourceType === 'daily_quests').reduce((s, l) => s + l.amount, 0);
export const axpOf = (o: FinalizeOutput, a: string) => o.ledger.filter((l) => l.currency === 'AXP' && l.attribute === a).reduce((s, l) => s + l.amount, 0);
