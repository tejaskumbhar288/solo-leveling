// Aggregating history into the GateStats the engine's mastery gates read (PRD 4.3).
//
// This module counts; it decides nothing. Every threshold and every comparison lives in
// packages/engine, so a gate can only ever be changed in one place.
import { addDays, classifySession, emptyGateStats, improvementIndexPct, weekStart, zonedInstant } from '@slr/engine';
import type { GateStats, LocalDay, RuleId, StrengthTests, TrialAttempt } from '@slr/engine';
import { centsOf, type Db } from '../lib/db';
import { resolveConfig, riskProfileAt } from './config';

/** The 18 NeetCode topics; a topic outside the list still counts towards "solved". */
const pct = (part: number, whole: number): number | null =>
  whole === 0 ? null : Math.floor((part * 100) / whole + 0.5);

interface ProblemRow { difficulty: 'E' | 'M' | 'H'; independence: 'independent' | 'hint' | 'solution'; isRevision: boolean; topic?: string; day: LocalDay }
interface AptitudeRow { area: string; level: number; attempted: number; correct: number; timedTest: boolean; day: LocalDay }

export interface HistoryAggregates {
  gates: GateStats;
  /** For the automatic DIS trial and the dashboard. */
  disciplinedRun: number;
  improvementIndexPct: number | null;
  /** Achievement counters that need history rather than a day's logs. */
  wordsAtRetention: number;
  bestTimedAptitudePct: number;
  daysWithoutRevenge: number;
  sessionsInLast30Days: number;
  trialAttempts: TrialAttempt[];
}

export async function aggregateHistory(db: Db, userId: string, today: LocalDay): Promise<HistoryAggregates> {
  const gates = emptyGateStats();

  // ---------- logs ----------
  const logs = await db
    .selectFrom('activity_logs').select(['day', 'kind', 'data'])
    .where('user_id', '=', userId).where('deleted_at', 'is', null)
    .where('day', '<=', today)
    .orderBy('day', 'asc')
    .execute();

  const problems: ProblemRow[] = [];
  const aptitude: AptitudeRow[] = [];
  const workoutDays: LocalDay[] = [];
  const grammarTopics = new Set<string>();
  let assessments: { day: LocalDay; tests: StrengthTests }[] = [];
  let reviewsTotal = 0;
  let reviewsCorrect = 0;

  for (const row of logs) {
    const d = row.data as Record<string, unknown>;
    switch (row.kind) {
      case 'problem':
        problems.push({
          difficulty: (d.difficulty as 'E' | 'M' | 'H') ?? 'M',
          independence: (d.independence as 'independent' | 'hint' | 'solution') ?? 'hint',
          isRevision: d.isRevision === true,
          topic: typeof d.topic === 'string' ? d.topic : undefined,
          day: row.day,
        });
        break;
      case 'aptitude':
        aptitude.push({
          area: String(d.area ?? ''), level: Number(d.level ?? 1),
          attempted: Number(d.attempted ?? 0), correct: Number(d.correct ?? 0),
          timedTest: d.timedTest === true, day: row.day,
        });
        break;
      case 'workout':
        workoutDays.push(row.day);
        break;
      case 'word_review':
        reviewsTotal += 1;
        if (d.correct === true) reviewsCorrect += 1;
        break;
      case 'grammar':
        if (typeof d.topic === 'string') grammarTopics.add(d.topic.trim().toLowerCase());
        break;
      case 'strength_assessment':
        assessments.push({
          day: row.day,
          tests: {
            pushups: Number(d.pushups ?? 0), plankSeconds: Number(d.plankSeconds ?? 0),
            squats: Number(d.squats ?? 0), run2kmSeconds: Number(d.run2kmSeconds ?? 0),
          },
        });
        break;
      default:
        break;
    }
  }

  // ---------- INT ----------
  const solved = problems.filter((p) => !p.isRevision);
  const independent = (p: ProblemRow) => p.independence === 'independent';
  const last = <T>(xs: T[], n: number) => xs.slice(-n);
  gates.INT.solved = solved.length;
  gates.INT.independent = solved.filter(independent).length;
  gates.INT.mediumsIndependent = solved.filter((p) => p.difficulty === 'M' && independent(p)).length;
  gates.INT.hardsIndependent = solved.filter((p) => p.difficulty === 'H' && independent(p)).length;
  gates.INT.independentPctLast30 = solved.length >= 30
    ? pct(last(solved, 30).filter(independent).length, 30) : null;
  gates.INT.independentPctLast50 = solved.length >= 50
    ? pct(last(solved, 50).filter(independent).length, 50) : null;
  gates.INT.topicsCovered = new Set(solved.map((p) => p.topic).filter(Boolean)).size;
  const revisions = problems.filter((p) => p.isRevision);
  gates.INT.revisionRetentionPct = revisions.length >= 10
    ? pct(revisions.filter(independent).length, revisions.length) : null;

  // ---------- COM ----------
  const words = await db.selectFrom('vocab_words').select(['added_day', 'leitner_box'])
    .where('user_id', '=', userId).execute();
  gates.COM.words = words.length;
  gates.COM.reviewAccuracyPct = reviewsTotal >= 10 ? pct(reviewsCorrect, reviewsTotal) : null;
  // Retention is measured on words at least 30 days old (PRD 4.3).
  const old = words.filter((w) => w.added_day <= addDays(today, -30));
  gates.COM.retentionPct = old.length >= 10
    ? pct(old.filter((w) => w.leitner_box >= 3).length, old.length) : null;
  gates.COM.grammarTopics = grammarTopics.size;

  // ---------- STR ----------
  gates.STR.workouts = workoutDays.length;
  gates.STR.standardWorkouts = new Set(workoutDays).size;
  gates.STR.consecutiveWeeksWith4Plus = consecutiveWeeksWith4Plus(workoutDays, today);

  // ---------- ANA ----------
  const attempted = aptitude.reduce((s, a) => s + a.attempted, 0);
  const correct = aptitude.reduce((s, a) => s + a.correct, 0);
  gates.ANA.questions = attempted;
  gates.ANA.accuracyPct = attempted >= 20 ? pct(correct, attempted) : null;
  const atLevel = (levels: number[]) => {
    const rows = aptitude.filter((a) => levels.includes(a.level));
    const at = rows.reduce((s, a) => s + a.attempted, 0);
    return at >= 20 ? pct(rows.reduce((s, a) => s + a.correct, 0), at) : null;
  };
  gates.ANA.level2AccuracyPct = atLevel([2]);
  gates.ANA.level23AccuracyPct = atLevel([2, 3]);
  gates.ANA.level3AccuracyPct = atLevel([3]);
  gates.ANA.areasCovered = new Set(aptitude.map((a) => a.area).filter(Boolean)).size;

  // ---------- DIS: every eligible session, classified by the engine ----------
  const dis = await disciplineStats(db, userId, today);
  gates.DIS = dis.gates;

  // ---------- the Improvement Index ----------
  assessments = assessments.sort((a, b) => (a.day < b.day ? -1 : 1));
  const baselineRow = await db.selectFrom('strength_baselines').selectAll()
    .where('user_id', '=', userId).executeTakeFirst();
  const baseline: StrengthTests | null = baselineRow
    ? {
      pushups: baselineRow.pushups, plankSeconds: baselineRow.plank_seconds,
      squats: baselineRow.squats, run2kmSeconds: baselineRow.run_2km_seconds,
    }
    : assessments[0]?.tests ?? null;
  const latest = assessments.at(-1)?.tests ?? null;
  const index = baseline && latest ? improvementIndexPct(baseline, latest) : null;

  const attempts = await db.selectFrom('trial_attempts').selectAll()
    .where('user_id', '=', userId).orderBy('attempted_at', 'asc').execute();

  const timed = aptitude.filter((a) => a.timedTest && a.attempted > 0);
  const bestTimed = timed.length
    ? Math.max(...timed.map((a) => pct(a.correct, a.attempted) ?? 0)) : 0;

  return {
    gates,
    disciplinedRun: dis.currentRun,
    improvementIndexPct: index,
    // A word is "holding" once it has climbed past the first Leitner box.
    wordsAtRetention: words.filter((w) => w.leitner_box >= 3).length,
    bestTimedAptitudePct: bestTimed,
    daysWithoutRevenge: dis.daysWithoutRevenge,
    sessionsInLast30Days: dis.sessionsInLast30Days,
    trialAttempts: attempts.map((a) => ({
      attribute: a.attribute as TrialAttempt['attribute'],
      targetRank: a.target_rank as TrialAttempt['targetRank'],
      passed: a.passed,
      day: a.attempted_at.toISOString().slice(0, 10),
    })),
  };
}

/** "≥4/week over 8 weeks" read as consecutive complete weeks with four or more workouts. */
function consecutiveWeeksWith4Plus(days: LocalDay[], today: LocalDay): number {
  if (!days.length) return 0;
  const byWeek = new Map<LocalDay, number>();
  for (const d of days) byWeek.set(weekStart(d), (byWeek.get(weekStart(d)) ?? 0) + 1);
  let run = 0;
  // Count back from the last COMPLETE week, so a week still in progress never breaks it.
  let w = addDays(weekStart(today), -7);
  for (let i = 0; i < 520; i++) {
    if ((byWeek.get(w) ?? 0) < 4) break;
    run += 1;
    w = addDays(w, -7);
  }
  return run;
}

async function disciplineStats(db: Db, userId: string, today: LocalDay) {
  const days = await db
    .selectFrom('days').select(['day'])
    .where('user_id', '=', userId).where('day', '<=', today)
    .where('day_type', '=', 'trading').where('is_rest', '=', false)
    .where('status', '=', 'finalized')
    .orderBy('day', 'asc').execute();

  const sessions = await db.selectFrom('trading_sessions').selectAll()
    .where('user_id', '=', userId).where('day', '<=', today).execute();
  const byDay = new Map(sessions.map((s) => [s.day, s]));
  const tradeRows = sessions.length
    ? await db.selectFrom('trade_entries').selectAll()
      .where('session_id', 'in', sessions.map((s) => s.id)).execute()
    : [];

  const outcomes: { day: LocalDay; disciplined: boolean; unverified: boolean; adherence: number; revenge: boolean; major: boolean }[] = [];

  for (const d of days) {
    const cfg = await resolveConfig(db, userId, d.day);
    const windowStart = zonedInstant(d.day, cfg.day.windowStart, cfg.day.tz);
    const windowEnd = zonedInstant(d.day, cfg.day.windowEnd, cfg.day.tz);
    const risk = await riskProfileAt(db, userId, new Date(windowEnd));
    const rules = (cfg.rules as { id: RuleId; active?: boolean; requiresMaxDailyLoss?: boolean }[])
      .filter((r) => r.active !== false)
      .filter((r) => !(r.requiresMaxDailyLoss && risk.maxDailyLossCents == null));

    const s = byDay.get(d.day);
    const trades = tradeRows.filter((t) => s && t.session_id === s.id).map((t) => ({
      plannedDollarSlCents: centsOf(t.planned_dollar_sl_cents) ?? 0,
      actualLossCents: centsOf(t.actual_loss_cents),
      exitType: t.exit_type as 'stop' | 'target' | 'manual',
      enteredAfterOverrun: t.entered_after_overrun,
    }));
    const nt = s?.no_trade as { reason?: string; note?: string; hesitation?: boolean } | null;

    const c = classifySession(
      s?.report_submitted_at
        ? {
          trades,
          answers: (s.answers as Partial<Record<RuleId, boolean>>) ?? {},
          journal: !!s.journal && s.journal.trim().length > 0,
          ...(nt?.reason
            ? {
              noTrade: {
                reason: nt.reason as 'no_valid_setup', note: nt.note, hesitation: nt.hesitation === true,
                checkInInWindow: s.check_in_at != null && s.check_in_at.getTime() >= windowStart && s.check_in_at.getTime() <= windowEnd,
              },
            }
            : {}),
          riskControlBypass: s.risk_control_bypass,
        }
        : null,
      risk.approvedDollarSlCents,
      risk.maxDailyLossCents != null,
    );
    const broken = [...c.brokenMajor, ...c.brokenMinor];
    outcomes.push({
      day: d.day,
      disciplined: c.status === 'disciplined',
      unverified: c.status === 'unverified',
      adherence: rules.length === 0 ? 100 : ((rules.length - broken.length) * 100) / rules.length,
      revenge: c.revenge,
      major: c.brokenMajor.length > 0,
    });
  }

  const verified = outcomes.filter((o) => !o.unverified);
  const mean = (xs: number[]) => (xs.length ? Math.floor(xs.reduce((a, b) => a + b, 0) / xs.length + 0.5) : null);
  const adherenceLast = (n: number) =>
    verified.length >= n ? mean(verified.slice(-n).map((o) => o.adherence)) : null;

  // The current unbroken run of disciplined sessions.
  let run = 0;
  for (let i = outcomes.length - 1; i >= 0; i--) {
    if (!outcomes[i]!.disciplined) break;
    run += 1;
  }

  const incidents = await db.selectFrom('trading_incidents').select(['day', 'rules_broken'])
    .where('user_id', '=', userId).execute();
  const lastRevengeDay = [...outcomes].reverse().find((o) => o.revenge)?.day
    ?? [...incidents].sort((a, b) => (a.day < b.day ? 1 : -1)).find((i) => i.rules_broken.includes('R5'))?.day
    ?? null;
  const dayDiff = (a: LocalDay, b: LocalDay) =>
    Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 86_400_000);

  const from30 = addDays(today, -30);
  const gates = emptyGateStats().DIS;
  gates.disciplinedSessions = outcomes.filter((o) => o.disciplined).length;
  gates.adherenceLast20 = adherenceLast(20);
  gates.adherenceLast40 = adherenceLast(40);
  gates.adherenceLast60 = adherenceLast(60);
  gates.adherenceLast100 = adherenceLast(100);
  gates.revengeLast10 = verified.slice(-10).filter((o) => o.revenge).length
    + incidents.filter((i) => i.rules_broken.includes('R5') && i.day >= from30).length;
  gates.majorViolationsLast30Days = outcomes.filter((o) => o.major && o.day >= from30).length
    + incidents.filter((i) => i.day >= from30).length;
  gates.consecutiveDisciplined = run;

  return {
    gates,
    currentRun: run,
    daysWithoutRevenge: lastRevengeDay ? dayDiff(lastRevengeDay, today) : verified.length,
    sessionsInLast30Days: verified.filter((o) => o.day >= from30).length,
  };
}
