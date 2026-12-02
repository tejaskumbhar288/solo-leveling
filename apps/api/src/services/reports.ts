// Reports: achievements, statistics, System Analysis, the monthly report, the ledger and
// the weekly challenges (Stage 4 boards 9 and 9b, PRD sections 7 and 9, AC-39, D26).
//
// Every judgement in here is the engine's. This module reads history, shapes it into the
// inputs the engine declares, and turns the engine's answer into the read model. No
// threshold, no minimum and no conclusion is written here.
import {
  ACHIEVEMENTS, ACHIEVEMENT_CONDITION, ACHIEVEMENT_XP, CHALLENGES, addDays, analyse,
  emptyWeekTotals, monthlyCallouts, qualityBarFor, settleWeek, weekStart,
} from '@slr/engine';
import type {
  Attr, Finding, LocalDay, ProgressSnapshot, Rank, Trend, WeekTotals,
} from '@slr/engine';
import type {
  AchievementsView, AnalysisView, LedgerView, MonthlyReportView, WeeklyChallengesView,
} from '@slr/contracts';
import type { Db } from '../lib/db';
import { aggregateHistory } from './gatestats';
import { riskProfileAt } from './config';

const ATTRS: Attr[] = ['STR', 'COM', 'INT', 'ANA', 'DIS'];
const zeroAxp = (): Record<Attr, number> => ({ STR: 0, COM: 0, INT: 0, ANA: 0, DIS: 0 });

/** A percentage, rounded half up. Kept identical to the engine's own. */
const pct = (part: number, whole: number): number | null =>
  whole === 0 ? null : Math.floor((part * 100) / whole + 0.5);

// ---------------------------------------------------------------------------
// Achievements (PRD 7.3)
// ---------------------------------------------------------------------------

/** How far along an unearned achievement is, for the progress bar on board 9. */
const PROGRESS: Record<string, (c: Record<string, number>) => { current: number; required: number } | null> = {
  MASTER_OF_DISCIPLINE: (c) => ({ current: c.bestDisciplineStreak ?? 0, required: 30 }),
  RULE_KEEPER: (c) => ({ current: c.cleanSessions ?? 0, required: 20 }),
  PATIENT_HUNTER_I: (c) => ({ current: c.patientCredits ?? 0, required: 1 }),
  PATIENT_HUNTER_II: (c) => ({ current: c.patientCredits ?? 0, required: 10 }),
  PATIENT_HUNTER_III: (c) => ({ current: c.patientCredits ?? 0, required: 25 }),
  UNBROKEN_WEEKS_I: (c) => ({ current: c.unbrokenWeeks ?? 0, required: 1 }),
  UNBROKEN_WEEKS_II: (c) => ({ current: c.unbrokenWeeks ?? 0, required: 4 }),
  UNBROKEN_WEEKS_III: (c) => ({ current: c.unbrokenWeeks ?? 0, required: 12 }),
  PLANNED_HUNTER: (c) => ({ current: c.plansBeforeWindow ?? 0, required: 20 }),
  FIRST_BLOOD: (c) => ({ current: c.questsCompleted ?? 0, required: 1 }),
  UNSTOPPABLE: (c) => ({ current: c.bestHunterStreak ?? 0, required: 7 }),
  RELENTLESS: (c) => ({ current: c.bestHunterStreak ?? 0, required: 30 }),
  ARISE: (c) => ({ current: c.arises ?? 0, required: 1 }),
  DOUBLE_DUNGEON: (c) => ({ current: c.doubleDungeons ?? 0, required: 1 }),
  IRON_BODY_I: (c) => ({ current: c.standardWorkouts ?? 0, required: 20 }),
  IRON_BODY_II: (c) => ({ current: c.standardWorkouts ?? 0, required: 100 }),
  IRON_BODY_III: (c) => ({ current: c.standardWorkouts ?? 0, required: 300 }),
  PROBLEM_SOLVER_I: (c) => ({ current: c.problemsSolved ?? 0, required: 100 }),
  PROBLEM_SOLVER_II: (c) => ({ current: c.problemsSolved ?? 0, required: 300 }),
  PROBLEM_SOLVER_III: (c) => ({ current: c.problemsSolved ?? 0, required: 500 }),
  LONE_SOLVER: (c) => ({ current: c.independentMediums ?? 0, required: 50 }),
  EMOTIONLESS_HUNTER: (c) => ({ current: c.daysWithoutRevenge ?? 0, required: 30 }),
  WORDSMITH_I: (c) => ({ current: c.wordsAtRetention ?? 0, required: 100 }),
  WORDSMITH_II: (c) => ({ current: c.wordsAtRetention ?? 0, required: 500 }),
  WORDSMITH_III: (c) => ({ current: c.wordsAtRetention ?? 0, required: 1000 }),
  SHARP_MIND: (c) => ({ current: c.bestTimedAptitudePct ?? 0, required: 90 }),
};

export async function buildAchievements(
  db: Db, userId: string, snapshot: ProgressSnapshot,
): Promise<AchievementsView> {
  const [unlocks, events, user] = await Promise.all([
    db.selectFrom('achievement_unlocks').selectAll().where('user_id', '=', userId).execute(),
    db.selectFrom('achievement_status_events').selectAll()
      .where('user_id', '=', userId).orderBy('at', 'asc').execute(),
    db.selectFrom('users').select('equipped_title').where('id', '=', userId).executeTakeFirst(),
  ]);

  const unlockedOn = new Map(unlocks.map((u) => [u.code, u.unlocked_day]));
  const history = new Map<string, { status: 'valid' | 'historically_invalidated' | 'restored'; at: string; cause: string | null }[]>();
  for (const e of events) {
    const list = history.get(e.code) ?? [];
    list.push({ status: e.status as 'valid', at: e.at.toISOString(), cause: e.cause_id });
    history.set(e.code, list);
  }

  const counters = snapshot.counters as unknown as Record<string, number>;
  const equipped = user?.equipped_title ?? null;

  const achievements = ACHIEVEMENTS.map((a) => {
    const on = unlockedOn.get(a.code) ?? null;
    const hist = history.get(a.code) ?? [];
    const progress = on ? null : (PROGRESS[a.code]?.(counters) ?? null);
    return {
      code: a.code,
      name: a.name,
      tier: a.tier,
      condition: ACHIEVEMENT_CONDITION[a.code] ?? a.name,
      title: a.title ?? null,
      unlockedOn: on,
      // D29/D34: the Hunter XP is never taken back, whatever the status becomes.
      xp: ACHIEVEMENT_XP[a.tier],
      status: on ? (hist.at(-1)?.status ?? 'valid') : null,
      statusHistory: hist,
      progress,
    };
  });

  return {
    unlocked: unlocks.length,
    total: ACHIEVEMENTS.length,
    equippedTitle: equipped ? (ACHIEVEMENTS.find((a) => a.code === equipped)?.title ?? null) : null,
    achievements,
  };
}

// ---------------------------------------------------------------------------
// System Analysis (PRD section 9)
// ---------------------------------------------------------------------------

interface LogRow { day: LocalDay; kind: string; data: Record<string, unknown> }

const emptyTrend = (): Trend => ({ recent: { value: null, sample: 0 }, previous: { value: null, sample: 0 } });

/** Split rows into two equal windows ending today: [previous, recent]. */
function windows<T extends { day: LocalDay }>(rows: T[], today: LocalDay, days: number): [T[], T[]] {
  const recentFrom = addDays(today, -(days - 1));
  const prevFrom = addDays(today, -(2 * days - 1));
  return [
    rows.filter((r) => r.day >= prevFrom && r.day < recentFrom),
    rows.filter((r) => r.day >= recentFrom),
  ];
}

export async function analysisInput(db: Db, userId: string, snapshot: ProgressSnapshot, today: LocalDay) {
  const [rawLogs, sessions, incidents, overruns, firstDay, agg, words] = await Promise.all([
    db.selectFrom('activity_logs').select(['day', 'kind', 'data'])
      .where('user_id', '=', userId).where('deleted_at', 'is', null).where('day', '<=', today)
      .orderBy('day', 'asc').execute(),
    db.selectFrom('trading_sessions').selectAll()
      .where('user_id', '=', userId).where('day', '<=', today)
      .orderBy('day', 'asc').execute(),
    db.selectFrom('trading_incidents').select(['day']).where('user_id', '=', userId).execute(),
    db.selectFrom('risk_overruns').select(['day']).where('user_id', '=', userId).execute(),
    db.selectFrom('days').select('day').where('user_id', '=', userId).orderBy('day', 'asc').limit(1).executeTakeFirst(),
    aggregateHistory(db, userId, today),
    db.selectFrom('vocab_words').select(['next_review_day']).where('user_id', '=', userId).execute(),
  ]);

  const logs: LogRow[] = rawLogs.map((r) => ({ day: r.day, kind: r.kind, data: r.data as Record<string, unknown> }));
  const since = firstDay?.day ?? today;

  // --- vocabulary retention over two 4-week windows
  const reviews = logs.filter((l) => l.kind === 'word_review');
  const [prevRev, recRev] = windows(reviews, today, 28);
  const retention: Trend = {
    previous: { value: pct(prevRev.filter((r) => r.data.correct === true).length, prevRev.length), sample: prevRev.length },
    recent: { value: pct(recRev.filter((r) => r.data.correct === true).length, recRev.length), sample: recRev.length },
  };

  // --- DSA help rate by difficulty and by topic, over the last 20 at that difficulty
  const problems = logs.filter((l) => l.kind === 'problem');
  const helpRate = (rows: LogRow[]) =>
    pct(rows.filter((r) => r.data.independence !== 'independent').length, rows.length) ?? 0;
  const byDifficulty = (['E', 'M', 'H'] as const).map((difficulty) => {
    const rows = problems.filter((p) => (p.data.difficulty ?? 'M') === difficulty).slice(-20);
    return { difficulty, helpRatePct: helpRate(rows), sample: rows.length };
  });
  const topics = new Map<string, LogRow[]>();
  for (const p of problems) {
    const t = typeof p.data.topic === 'string' ? p.data.topic : null;
    if (!t) continue;
    topics.set(t, [...(topics.get(t) ?? []), p]);
  }
  const byTopic = [...topics].map(([topic, rows]) => ({
    topic, helpRatePct: helpRate(rows.slice(-20)), sample: Math.min(rows.length, 20),
  }));

  // --- trading adherence over two windows of 20 sessions
  const reported = sessions.filter((s) => s.report_submitted_at !== null);
  const recentSessions = reported.slice(-20);
  const previousSessions = reported.slice(-40, -20);
  const adherenceOf = (rows: typeof reported): number | null => {
    let followed = 0;
    let total = 0;
    for (const s of rows) {
      for (const v of Object.values((s.answers ?? {}) as Record<string, boolean>)) {
        total += 1;
        if (v) followed += 1;
      }
    }
    return pct(followed, total);
  };
  const adherence: Trend = {
    previous: { value: adherenceOf(previousSessions), sample: previousSessions.length },
    recent: { value: adherenceOf(recentSessions), sample: recentSessions.length },
  };
  const violationsIn = (rows: typeof reported) =>
    rows.reduce((n, s) => n + Object.values((s.answers ?? {}) as Record<string, boolean>).filter((v) => v === false).length, 0);

  // --- workouts per week over two 4-week windows
  const workouts = logs.filter((l) => l.kind === 'workout');
  const [prevW, recW] = windows(workouts, today, 28);
  const perWeek = (rows: LogRow[]): Trend['recent'] => {
    const weeks = new Set(rows.map((r) => weekStart(r.day)));
    return { value: rows.length === 0 ? null : Math.floor((rows.length * 10) / 4 + 0.5) / 10, sample: weeks.size };
  };
  const workoutsPerWeek: Trend = { previous: perWeek(prevW), recent: perWeek(recW) };

  // --- aptitude accuracy and seconds per question over two 4-week windows
  const apt = logs.filter((l) => l.kind === 'aptitude');
  const [prevA, recA] = windows(apt, today, 28);
  const sum = (rows: LogRow[], k: string) => rows.reduce((n, r) => n + Number(r.data[k] ?? 0), 0);
  const accuracy = (rows: LogRow[]): Trend['recent'] => ({
    value: pct(sum(rows, 'correct'), sum(rows, 'attempted')),
    sample: sum(rows, 'attempted'),
  });
  const speed = (rows: LogRow[]): Trend['recent'] => {
    const attempted = sum(rows, 'attempted');
    const minutes = sum(rows, 'minutes');
    return { value: attempted === 0 ? null : Math.floor((minutes * 60 * 10) / attempted + 0.5) / 10, sample: attempted };
  };

  // --- AXP this month, from the ledger rather than a running total
  const monthStart = `${today.slice(0, 7)}-01`;
  const axpRows = await db.selectFrom('ledger_entries').select(['attribute', 'amount'])
    .where('user_id', '=', userId).where('currency', '=', 'AXP')
    .where('day', '>=', monthStart).where('day', '<=', today).execute();
  const axpThisMonth = zeroAxp();
  for (const r of axpRows) {
    if (r.attribute && ATTRS.includes(r.attribute as Attr)) axpThisMonth[r.attribute as Attr] += r.amount;
  }

  const risk = await riskProfileAt(db, userId, new Date(`${today}T23:59:59Z`));
  const wordsDue = words.filter((w) => w.next_review_day <= today).length;
  void incidents;

  return {
    input: {
      period: `${since} – ${today}`,
      vocabRetention: retention,
      wordsDue,
      dsaByDifficulty: byDifficulty,
      dsaByTopic: byTopic,
      tradingAdherence: adherence,
      violationCounts: { recent: violationsIn(recentSessions), previous: violationsIn(previousSessions) },
      workoutsPerWeek,
      improvementIndexPct: agg.improvementIndexPct,
      aptitudeAccuracy: { previous: accuracy(prevA), recent: accuracy(recA) },
      aptitudeSecondsPerQuestion: { previous: speed(prevA), recent: speed(recA) },
      axpThisMonth,
      dormant: ATTRS.filter((a) => snapshot.dormant?.dormant?.[a]),
      // D32: an overrun is recorded, never a violation, and none can exist before the
      // max daily loss is set.
      riskOverruns: {
        count: overruns.length,
        sessions: reported.length,
        maxDailyLossSet: risk.maxDailyLossCents != null,
      },
    },
    since,
  };
}

export async function buildAnalysis(
  db: Db, userId: string, snapshot: ProgressSnapshot, today: LocalDay, nowMs: number,
): Promise<AnalysisView> {
  const { input, since } = await analysisInput(db, userId, snapshot, today);
  const findings: Finding[] = analyse(input as never);
  return {
    updatedAt: new Date(nowMs).toISOString(),
    historySince: since,
    needsAttention: findings.filter((f) => f.status === 'needs_attention').length,
    insufficientData: findings.filter((f) => f.status === 'insufficient_data').length,
    findings,
  };
}

/** The one-line strip the Status screen shows (PRD 2). Empty until a finding exists. */
export async function analysisSummary(
  db: Db, userId: string, snapshot: ProgressSnapshot, today: LocalDay,
): Promise<{ findings: number; awaitingData: number; headline: string | null }> {
  const { input } = await analysisInput(db, userId, snapshot, today);
  const findings = analyse(input as never);
  const attention = findings.filter((f) => f.status === 'needs_attention');
  const awaiting = findings.filter((f) => f.status === 'insufficient_data');
  return {
    findings: attention.length,
    awaitingData: awaiting.length,
    headline: attention[0]?.title ?? null,
  };
}

// ---------------------------------------------------------------------------
// The weekly challenges (PRD 7.1)
// ---------------------------------------------------------------------------

export async function weekTotals(db: Db, userId: string, from: LocalDay, to: LocalDay): Promise<WeekTotals> {
  const t = emptyWeekTotals();
  const [logs, sessions, incidents, days] = await Promise.all([
    db.selectFrom('activity_logs').select(['day', 'kind', 'data'])
      .where('user_id', '=', userId).where('deleted_at', 'is', null)
      .where('day', '>=', from).where('day', '<=', to).execute(),
    db.selectFrom('trading_sessions').selectAll()
      .where('user_id', '=', userId).where('day', '>=', from).where('day', '<=', to).execute(),
    db.selectFrom('trading_incidents').select(['day'])
      .where('user_id', '=', userId).where('day', '>=', from).where('day', '<=', to).execute(),
    db.selectFrom('days').select(['day', 'day_type'])
      .where('user_id', '=', userId).where('day', '>=', from).where('day', '<=', to).execute(),
  ]);

  t.eligibleSessions = days.filter((d) => d.day_type === 'trading').length;
  t.verifiedSessions = sessions.filter((s) => s.report_submitted_at !== null).length;
  t.majorViolations = sessions.reduce((n, s) =>
    n + Object.values((s.answers ?? {}) as Record<string, boolean>).filter((v) => v === false).length, 0);
  t.offScheduleIncidents = incidents.length;

  for (const l of logs) {
    const d = l.data as Record<string, unknown>;
    switch (l.kind) {
      case 'workout': if (Number(d.minutes ?? 0) > 0) t.standardWorkouts += 1; break;
      case 'vocab': t.newWords += 1; break;
      case 'word_review':
        t.wordReviews += 1;
        if (d.correct === true) t.correctWordReviews += 1;
        break;
      case 'problem':
        t.problems += 1;
        if (d.independence === 'independent') t.independentProblems += 1;
        break;
      case 'aptitude':
        t.aptitudeSessions += 1;
        t.aptitudeAttempted += Number(d.attempted ?? 0);
        t.aptitudeCorrect += Number(d.correct ?? 0);
        break;
    }
  }
  return t;
}

export async function buildChallenges(
  db: Db, userId: string, week: LocalDay, snapshot: ProgressSnapshot, today: LocalDay,
): Promise<WeeklyChallengesView> {
  const end = addDays(week, 6);
  const totals = await weekTotals(db, userId, week, end);
  const settled = await db.selectFrom('days').select('status')
    .where('user_id', '=', userId).where('day', '=', end).executeTakeFirst();

  const s = settleWeek(week, totals, snapshot.ranks);
  return {
    weekStart: week,
    challenges: s.challenges.map((c) => {
      const def = CHALLENGES.find((d) => d.code === c.code);
      return {
        code: c.code,
        attribute: c.attribute,
        name: c.name,
        target: c.target,
        progress: c.progress,
        goal: Math.max(1, c.goal),
        qualityBar: c.qualityBar
          ? {
            label: c.qualityBar.label,
            required: c.qualityBar.required,
            value: c.qualityBar.value,
            met: c.qualityBar.met,
            // The bar rises 5 points per attribute rank above D (7.1).
            base: def?.qualityBar?.basePercent ?? c.qualityBar.required,
          }
          : null,
        complete: c.complete,
        xp: 75 as const,
      };
    }),
    raidClear: { complete: s.raidClear, xp: 100 as const },
    settled: (settled?.status === 'finalized') && end <= today,
    maxXp: 475 as const,
  };
}

/** Exported so a test can assert the bar actually moves with the rank. */
export const barFor = qualityBarFor;

// ---------------------------------------------------------------------------
// The monthly report (D26, AC-58)
// ---------------------------------------------------------------------------

const monthRange = (month: string): [LocalDay, LocalDay] => {
  const [y, m] = month.split('-').map(Number) as [number, number];
  const last = new Date(Date.UTC(y, m, 0)).getUTCDate();
  return [`${month}-01`, `${month}-${String(last).padStart(2, '0')}`];
};

const previousMonth = (month: string): string => {
  const [y, m] = month.split('-').map(Number) as [number, number];
  return m === 1 ? `${y - 1}-12` : `${y}-${String(m - 1).padStart(2, '0')}`;
};

/** Quests at Standard or better, over the opportunities the month actually offered. */
async function completion(db: Db, userId: string, month: string) {
  const [from, to] = monthRange(month);
  const rows = await db.selectFrom('day_results').select(['day', 'result'])
    .where('user_id', '=', userId).where('day', '>=', from).where('day', '<=', to).execute();

  const out = ATTRS.map((attribute) => ({ attribute, standardOrBetter: 0, opportunities: 0 }));
  for (const r of rows) {
    const tiers = (r.result as { tiers: Record<Attr, number> | null }).tiers;
    if (!tiers) continue;
    for (const o of out) {
      const tier = tiers[o.attribute];
      if (tier === undefined) continue;
      o.opportunities += 1;
      if (tier >= 2) o.standardOrBetter += 1;
    }
  }
  return out;
}

export async function buildMonthly(
  db: Db, userId: string, month: string,
): Promise<MonthlyReportView> {
  const [from, to] = monthRange(month);
  const [ledger, results, thisMonth, prevMonth] = await Promise.all([
    db.selectFrom('ledger_entries').select(['currency', 'attribute', 'amount', 'source_type'])
      .where('user_id', '=', userId).where('day', '>=', from).where('day', '<=', to).execute(),
    db.selectFrom('day_results').select(['day', 'result'])
      .where('user_id', '=', userId).where('day', '>=', from).where('day', '<=', to)
      .orderBy('day', 'asc').execute(),
    completion(db, userId, month),
    completion(db, userId, previousMonth(month)),
  ]);

  const axpByAttribute = zeroAxp();
  let hunterXp = 0;
  let raidClears = 0;
  for (const e of ledger) {
    if (e.currency === 'HXP') hunterXp += e.amount;
    if (e.currency === 'AXP' && e.attribute) axpByAttribute[e.attribute as Attr] += e.amount;
    if (e.source_type === 'raid_clear') raidClears += 1;
  }

  const levels = results.map((r) => (r.result as { level: number }).level ?? 1);
  const callouts = monthlyCallouts(thisMonth, prevMonth);

  return {
    month,
    version: 1,
    hunterXp,
    levelFrom: levels[0] ?? 1,
    levelTo: levels.at(-1) ?? levels[0] ?? 1,
    bestStreak: await bestStreakIn(db, userId, from, to),
    raidClears,
    axpByAttribute,
    standardCompletion: thisMonth,
    mostImproved: callouts.mostImproved
      ? { attribute: callouts.mostImproved.attribute, percentPoints: Math.round(callouts.mostImproved.pointGain ?? 0) }
      : null,
    mostNeglected: callouts.mostNeglected
      ? {
        attribute: callouts.mostNeglected.attribute,
        percent: Math.round(callouts.mostNeglected.ratePct),
        of: callouts.mostNeglected.opportunities,
      }
      : null,
    mostImprovedNote: callouts.mostImprovedNote,
    mostNeglectedNote: callouts.mostNeglectedNote,
  };
}

/** The longest run of consecutive credited days inside the window. */
async function bestStreakIn(db: Db, userId: string, from: LocalDay, to: LocalDay): Promise<number> {
  const rows = await db.selectFrom('day_results').select(['day', 'result'])
    .where('user_id', '=', userId).where('day', '>=', from).where('day', '<=', to)
    .orderBy('day', 'asc').execute();
  let best = 0;
  let run = 0;
  let prev: LocalDay | null = null;
  for (const r of rows) {
    const hxp = (r.result as { hxp: { total: number } | null }).hxp?.total ?? 0;
    if (hxp > 0 && (prev === null || addDays(prev, 1) === r.day)) run += 1;
    else run = hxp > 0 ? 1 : 0;
    prev = r.day;
    best = Math.max(best, run);
  }
  return best;
}

// ---------------------------------------------------------------------------
// The ledger (AC-39) — the breakdown behind any total
// ---------------------------------------------------------------------------

export async function buildLedger(
  db: Db, userId: string, from: LocalDay, to: LocalDay,
  filter: { currency?: 'HXP' | 'AXP'; attribute?: Attr } = {},
): Promise<LedgerView> {
  let q = db.selectFrom('ledger_entries').selectAll()
    .where('user_id', '=', userId).where('day', '>=', from).where('day', '<=', to);
  if (filter.currency) q = q.where('currency', '=', filter.currency);
  if (filter.attribute) q = q.where('attribute', '=', filter.attribute);
  const rows = await q.orderBy('day', 'asc').orderBy('created_at', 'asc').execute();

  const axp = zeroAxp();
  let hxp = 0;
  for (const r of rows) {
    if (r.currency === 'HXP') hxp += r.amount;
    else if (r.attribute) axp[r.attribute as Attr] += r.amount;
  }

  return {
    from,
    to,
    entries: rows.map((r) => ({
      id: r.id,
      day: r.day,
      currency: r.currency as 'HXP',
      attribute: (r.attribute as Attr | null) ?? null,
      amount: r.amount,
      sourceType: r.source_type as 'daily_quests',
      ruleRef: r.rule_ref,
      meta: r.meta ?? null,
      createdAt: r.created_at.toISOString(),
    })),
    totals: { hxp, axp },
  };
}

/** The KPI row on board 9: statistics, not judgements. */
export async function statistics(db: Db, userId: string, snapshot: ProgressSnapshot, today: LocalDay) {
  const month = today.slice(0, 7);
  const report = await buildMonthly(db, userId, month);
  return { month, report, ranks: snapshot.ranks as Record<Attr, Rank> };
}
