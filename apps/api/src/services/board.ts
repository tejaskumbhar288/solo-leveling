// The Quest Board read model (Stage 4 boards 4, 7a, 7b).
//
// Tiers are COMPUTED from the day's logs; nothing is ticked by hand (FR-05). Every XP
// figure here is base Hunter XP and is labelled pending: the credited total is only ever
// written by finalizeDay (D23).
import {
  BASE_XP, clearBonus, disQuestFor, emptyLogs, evaluateTiers, streakMultBp,
  divRoundHalfUp, dayTypeOf,
} from '@slr/engine';
import type { Attr, DayLogs, DayType, LocalDay, ProgressSnapshot, Tier } from '@slr/engine';
import type { BoardView, QuestView } from '@slr/contracts';

/** One row of a quest's tier table, as BoardView declares it. */
type TierRow = QuestView['tiers'][number];
import type { Db } from '../lib/db';
import { resolveConfig, riskProfileAt } from './config';
import { buildDayInputs } from './inputs';

const HEADING: Record<DayType, string> = {
  trading: 'TRADING DAY',
  saturday: 'TRAINING DAY',
  sunday: 'STRATEGY & RECOVERY',
  holiday: 'NON-TRADING DAY',
  rest: 'REST DAY',
};

const ATTR_ORDER: Attr[] = ['DIS', 'STR', 'INT', 'COM', 'ANA'];

const TITLE: Record<Attr, Record<string, string>> = {
  DIS: { session: 'Trading Session', study: 'Discipline Study', review: 'Weekly Hunter Review' },
  STR: { trading: 'Workout', saturday: 'Workout', sunday: 'Recovery', holiday: 'Workout' },
  COM: { trading: 'English', saturday: "This week's vocabulary", sunday: 'Weekly English Assessment', holiday: 'English' },
  INT: { trading: 'NeetCode problems', saturday: 'Revise solved problems', sunday: 'DSA revision', holiday: 'NeetCode problems' },
  ANA: { trading: 'Aptitude', saturday: 'Aptitude puzzles', sunday: 'Aptitude practice', holiday: 'Aptitude' },
};

/** The requirement wording of each tier, copied from the approved boards. */
function tierText(attr: Attr, type: DayType, disQuest: string | null): [string, string, string] {
  if (attr === 'DIS') {
    if (disQuest === 'session') {
      return [
        'Report submitted, zero major violations',
        'Zero violations + journal. A justified no-trade day counts',
        'Standard + plan saved before the window opens',
      ];
    }
    if (disQuest === 'review') {
      return [
        'Auto-summary acknowledged + 1 written answer',
        "All 8 items, mistakes tagged, next week's focus set",
        "Standard + last week's focus graded + one rule or process change",
      ];
    }
    return [
      '15 min on trading psychology or concepts',
      '30 min + 3 key takeaways recorded',
      'Standard + one takeaway linked to a past journal entry',
    ];
  }
  if (attr === 'STR') {
    if (type === 'sunday') {
      return ['10 min stretching or mobility', '20–30 min recovery or light activity', 'Standard + a 45-min walk or light session'];
    }
    return ['At least 15 min of activity', 'Planned workout completed', 'Standard + an extra session'];
  }
  if (attr === 'COM') {
    if (type === 'saturday') {
      return ["Review 10 of this week's words", 'Quiz on all 25 words from Mon–Fri', 'Standard + use 5 of them in sentences'];
    }
    if (type === 'sunday') {
      return ["Vocabulary quiz on this week's words", 'Quiz + grammar test + one short paragraph', 'Standard + rubric self-grade of the paragraph'];
    }
    return [
      'Vocabulary revision quiz on 5 learned words',
      'Revision quiz + 5 new words with meaning and usage + 1 grammar exercise + 3 professional sentence rewrites',
      'Standard + 3 more new words, or a short professional writing piece',
    ];
  }
  if (attr === 'INT') {
    if (type === 'saturday') {
      return ['1 solved problem re-solved', '3 re-solved (System suggests ones that needed help)', '5 re-solved, or 3 + 1 new'];
    }
    if (type === 'sunday') {
      return ['1 problem on your weakest topic', '3 problems on that topic', '5 problems on that topic'];
    }
    return [
      '1 problem logged with difficulty, topic and how you solved it',
      '5 problems logged',
      '7 problems, or 5 + 2 revisions',
    ];
  }
  if (type === 'sunday') return ['10 min, logged', '10 questions answered and scored', 'Timed test'];
  if (type === 'saturday') return ['10 min of puzzles, logged', '10 puzzles answered and scored', '20 puzzles or a timed set'];
  return ['10 min of practice, with questions logged', '10 questions answered and scored', '20 questions or a timed test'];
}

/** The "2/5", "48m", "✓" counter the board shows against each tier row. */
function progressText(attr: Attr, type: DayType, logs: DayLogs, tier: Tier, row: 1 | 2 | 3): string {
  const met = tier >= row;
  switch (attr) {
    case 'STR': {
      const mins = logs.workouts.reduce((s, w) => s + w.minutes, 0);
      if (row === 1) return `${mins}m`;
      if (row === 2) return met ? '✓' : '—';
      return `${Math.max(0, logs.workouts.length - 1)}/1`;
    }
    case 'INT': {
      const n = logs.int.newProblems;
      const r = logs.int.revisions;
      if (type === 'saturday' || type === 'sunday') {
        const v = type === 'saturday' ? r : logs.int.weakTopicProblems;
        return `${v}/${[0, 1, 3, 5][row]}`;
      }
      if (row === 1) return `${n}/1`;
      if (row === 2) return `${n}/5`;
      return `${n}/7${r > 0 ? ` · ${r} rev` : ''}`;
    }
    case 'ANA': {
      if (row === 1) return logs.ana.questions > 0 ? `${logs.ana.questions}q` : `${logs.ana.minutes}m`;
      if (row === 2) return `${logs.ana.questions}/10`;
      return logs.ana.timedTest ? '✓ timed' : `${logs.ana.questions}/20`;
    }
    case 'COM': {
      if (row === 1) return `${logs.com.reviewedWords}/5`;
      if (row === 2) {
        const parts = [
          logs.com.reviewedWords >= 5, logs.com.newWordsWithUsage >= 5,
          logs.com.grammarExercises >= 1, logs.com.rewrites >= 3,
        ].filter(Boolean).length;
        return `${parts}/4`;
      }
      return logs.com.writingPiece ? '✓' : `${logs.com.newWordsWithUsage}/8`;
    }
    case 'DIS':
      return met ? '✓' : '—';
  }
}

const ACTION: Record<Attr, { label: string; sheet: string }> = {
  DIS: { label: 'PLAN / REPORT SESSION', sheet: 'session' },
  STR: { label: 'LOG ACTIVITY', sheet: 'STR' },
  INT: { label: 'LOG PROBLEM', sheet: 'INT' },
  COM: { label: 'CONTINUE ENGLISH', sheet: 'COM' },
  ANA: { label: 'START PRACTICE', sheet: 'ANA' },
};

const BADGE: Record<Tier, string> = { 0: 'NOT STARTED', 1: 'MIN ✓', 2: 'STD ✓', 3: 'BONUS ✓' };

function subtitleFor(attr: Attr, type: DayType, logs: DayLogs, approvedDollarSlCents: number, windowStart: string, windowEnd: string): string {
  switch (attr) {
    case 'DIS':
      return type === 'trading'
        ? `Window ${windowStart}–${windowEnd} · max approved Dollar SL $${approvedDollarSlCents / 100}`
        : 'Non-trading day · study, don’t trade';
    case 'STR': {
      const mins = logs.workouts.reduce((s, w) => s + w.minutes, 0);
      return mins > 0 ? `Logged: ${mins} min` : 'Not started';
    }
    case 'INT':
      return logs.int.newProblems + logs.int.revisions > 0
        ? `${logs.int.newProblems} logged · ${logs.int.revisions} revised`
        : 'Not started';
    case 'COM':
      return logs.com.reviewedWords + logs.com.newWordsWithUsage > 0
        ? `${logs.com.reviewedWords} reviewed · ${logs.com.newWordsWithUsage} new words`
        : 'Not started';
    case 'ANA':
      return logs.ana.questions > 0 ? `${logs.ana.questions} questions · ${logs.ana.minutes} min` : 'Not started';
  }
}

export async function buildBoard(
  db: Db, userId: string, day: LocalDay, snapshot: ProgressSnapshot, nowMs: number,
): Promise<BoardView> {
  const cfg = await resolveConfig(db, userId, day);
  const row = await db
    .selectFrom('days').select(['day_type', 'is_rest', 'status', 'grace_ends_at'])
    .where('user_id', '=', userId).where('day', '=', day)
    .executeTakeFirst();

  const isRest = row?.is_rest === true;
  const dayType: DayType = isRest ? 'rest' : ((row?.day_type as DayType) ?? dayTypeOf(day, cfg.day, false));
  const finalized = row?.status === 'finalized';

  const inputs = await buildDayInputs(db, userId, day, cfg);
  const logs = inputs.logs ?? emptyLogs();
  const risk = await riskProfileAt(db, userId, new Date(nowMs));

  const tiers = evaluateTiers({
    type: dayType,
    logs,
    sundayIsRest: inputs.sundayIsRest,
    // Pending view: the session is not classified until the day finalizes, so the DIS
    // quest shows what the report so far would earn, never a credited outcome.
    sessionOutcome: null,
    planBeforeWindow: inputs.session?.planBeforeWindow ?? false,
  });

  const disQuest = disQuestFor(dayType, inputs.sundayIsRest);
  const quests: QuestView[] = [];

  if (tiers) {
    for (const attr of ATTR_ORDER) {
      const tier = tiers[attr];
      const [minText, stdText, bonusText] = tierText(attr, dayType, attr === 'DIS' ? disQuest : null);
      const xp = attr === 'DIS' ? BASE_XP.dis : BASE_XP.nonDis;
      const rows: TierRow[] = [
        { tier: 1, label: 'MIN', baseXp: xp[1], requirement: minText, progress: progressText(attr, dayType, logs, tier, 1), met: tier >= 1 },
        { tier: 2, label: 'STD', baseXp: xp[2], requirement: stdText, progress: progressText(attr, dayType, logs, tier, 2), met: tier >= 2 },
        { tier: 3, label: 'BONUS', baseXp: xp[3], requirement: bonusText, progress: progressText(attr, dayType, logs, tier, 3), met: tier >= 3 },
      ];
      quests.push({
        attribute: attr,
        title: attr === 'DIS'
          ? (TITLE.DIS[disQuest ?? 'study'] ?? 'Discipline')
          : (TITLE[attr][dayType] ?? TITLE[attr].trading!),
        subtitle: subtitleFor(attr, dayType, logs, risk.approvedDollarSlCents, cfg.day.windowStart, cfg.day.windowEnd),
        tier,
        badge: BADGE[tier],
        tiers: rows,
        action: ACTION[attr],
      });
    }
  }

  const base = tiers
    ? (Object.keys(tiers) as Attr[]).reduce((s, a) => s + (a === 'DIS' ? BASE_XP.dis : BASE_XP.nonDis)[tiers[a]], 0)
    : 0;
  const clear = tiers ? clearBonus(tiers) : 0;
  // The multiplier shown is the LAST FINALIZED streak's, for information only (D23).
  const multBp = streakMultBp(snapshot.streaks.hunter);

  const restUsed = await restDaysUsedThisWeek(db, userId, day);
  const hasAnyLog = await db
    .selectFrom('activity_logs').select('id')
    .where('user_id', '=', userId).where('day', '=', day).where('deleted_at', 'is', null)
    .limit(1).executeTakeFirst();

  return {
    day,
    dayType,
    heading: HEADING[dayType],
    pending: {
      baseXp: base,
      clearBonus: clear,
      multiplierBp: multBp,
      projectedTotal: divRoundHalfUp((base + clear) * multBp, 100),
      atMinOrBetter: tiers ? Object.values(tiers).filter((t) => t >= 1).length : 0,
      questCount: tiers ? Object.keys(tiers).length : 0,
    },
    quests,
    weeklyReviewAvailable: disQuest === 'review',
    rest: {
      isRestDay: isRest,
      remainingThisWeek: Math.max(0, cfg.restDaysPerWeek - restUsed),
      // A rest day can only be declared before the day's first log (PRD 6.3).
      declarable: !finalized && !isRest && restUsed < cfg.restDaysPerWeek && !hasAnyLog,
    },
    banners: buildBanners(dayType, snapshot, finalized),
    editableUntil: (row?.grace_ends_at ?? new Date(nowMs)).toISOString(),
    finalized,
  };
}

function buildBanners(dayType: DayType, snapshot: ProgressSnapshot, finalized: boolean): BoardView['banners'] {
  const banners: BoardView['banners'] = [];
  if (finalized) {
    banners.push({
      kind: 'finalized',
      title: 'This day has finalized',
      body: 'Its rewards are credited and it is read-only. A trading incident can still be reported for it.',
    });
  }
  if (dayType === 'saturday' || dayType === 'sunday' || dayType === 'holiday') {
    banners.push({
      kind: 'non_trading',
      title: 'Non-trading day',
      body: `No session, no journal due, no violations. Discipline streak paused at ${snapshot.streaks.discipline} sessions. A trade placed today is an off-schedule incident.`,
    });
  }
  if (snapshot.streaks.pendingArise) {
    banners.push({
      kind: 'arise',
      title: 'ARISE',
      body: `Reach Standard on every quest today and your ${snapshot.streaks.pendingArise.hunter}-day streak is restored.`,
    });
  }
  if (snapshot.streaks.consecutiveMissed >= 3) {
    banners.push({
      kind: 'return',
      title: 'Return of the Hunter',
      body: 'Minimum on every active quest today counts as a Daily Clear and pays +50 Hunter XP.',
    });
  }
  const dormant = (Object.entries(snapshot.dormant.dormant) as [Attr, boolean][])
    .filter(([, v]) => v).map(([k]) => k);
  if (dormant.length) {
    banners.push({
      kind: 'dormant',
      title: `${dormant.join(', ')} dormant`,
      body: 'Nothing has been lost. The first quest back in each pays a +15 revival bonus.',
    });
  }
  return banners;
}

/** The floating rest day is one a week (PRD 6.3). */
async function restDaysUsedThisWeek(db: Db, userId: string, day: LocalDay): Promise<number> {
  const wd = new Date(Date.UTC(+day.slice(0, 4), +day.slice(5, 7) - 1, +day.slice(8, 10))).getUTCDay();
  const iso = wd === 0 ? 7 : wd;
  const monday = shift(day, 1 - iso);
  const sunday = shift(day, 7 - iso);
  const rows = await db
    .selectFrom('days').select('day')
    .where('user_id', '=', userId).where('is_rest', '=', true)
    .where('day', '>=', monday).where('day', '<=', sunday)
    .execute();
  return rows.length;
}

const shift = (day: LocalDay, n: number): LocalDay =>
  new Date(Date.UTC(+day.slice(0, 4), +day.slice(5, 7) - 1, +day.slice(8, 10)) + n * 86_400_000)
    .toISOString().slice(0, 10);
