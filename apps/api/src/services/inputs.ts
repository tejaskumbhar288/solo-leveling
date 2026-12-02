// Turning stored rows into engine inputs. This module does NO rule evaluation: it only
// reshapes data, so every rule stays in packages/engine (the non-negotiable in CLAUDE.md).
import { addDays, emptyLogs, gatesPassed, isoWeekday, trialPassed } from '@slr/engine';
import type { Attr, DayLogs, LocalDay, Rank, SessionReport, Trade } from '@slr/engine';
import { centsOf, type Db } from '../lib/db';
import type { ResolvedConfig } from './config';
import { aggregateHistory } from './gatestats';

export interface DayInputs {
  logs: DayLogs;
  session: { report: SessionReport | null; planBeforeWindow: boolean } | null;
  sundayIsRest: boolean;
  gatesPassed: (attr: Attr, rank: Rank) => boolean;
  trialPassed: (attr: Attr, rank: Rank) => boolean;
}

type LogRow = { id: string; kind: string; data: unknown; occurred_at: Date };

/** Fold the day's activity logs into the shape the engine's quest and AXP rules read. */
export function foldLogs(rows: LogRow[]): DayLogs {
  const l = emptyLogs();
  l.problems = [];
  l.aptitude = [];
  let reviews = 0;
  let correctReviews = 0;
  let grammarAttempted = 0;
  let grammarCorrect = 0;

  for (const row of rows) {
    const d = row.data as Record<string, unknown>;
    switch (row.kind) {
      case 'workout':
        l.workouts.push({
          minutes: Number(d.minutes ?? 0),
          intensity: (d.intensity as 'light' | 'moderate' | 'hard') ?? 'moderate',
          planned: d.activity === 'planned',
          kind: 'workout',
        });
        break;
      case 'recovery':
        l.workouts.push({
          minutes: Number(d.minutes ?? 0),
          intensity: (d.intensity as 'light' | 'moderate' | 'hard') ?? 'light',
          kind: 'recovery',
        });
        break;
      case 'new_word':
        l.com.newWordsWithUsage += 1;
        break;
      case 'word_review':
        reviews += 1;
        if (d.correct === true) correctReviews += 1;
        break;
      case 'grammar':
        l.com.grammarExercises += 1;
        grammarAttempted += Number(d.attempted ?? 0);
        grammarCorrect += Number(d.correct ?? 0);
        break;
      case 'rewrite':
        l.com.rewrites += 1;
        break;
      case 'writing':
        l.com.writingPiece = true;
        break;
      case 'problem': {
        const p = {
          difficulty: (d.difficulty as 'E' | 'M' | 'H') ?? 'M',
          independence: (d.independence as 'independent' | 'hint' | 'solution') ?? 'hint',
          isRevision: d.isRevision === true,
        };
        l.problems.push(p);
        if (p.isRevision) l.int.revisions += 1;
        else l.int.newProblems += 1;
        break;
      }
      case 'aptitude': {
        const attempted = Number(d.attempted ?? 0);
        const correct = Number(d.correct ?? 0);
        const level = Number(d.level ?? 1);
        const byLevel: [number, number, number] = [0, 0, 0];
        byLevel[Math.min(2, Math.max(0, level - 1)) as 0 | 1 | 2] = correct;
        l.aptitude.push({ correctByLevel: byLevel, attempted });
        l.ana.questions += attempted;
        l.ana.minutes += Number(d.minutes ?? 0);
        if (d.timedTest === true) l.ana.timedTest = true;
        break;
      }
      case 'study':
        l.study = {
          minutes: Number(d.minutes ?? 0) + (l.study?.minutes ?? 0),
          takeaways: (Array.isArray(d.takeaways) ? d.takeaways.length : 0) + (l.study?.takeaways ?? 0),
          linkedToJournal: l.study?.linkedToJournal || typeof d.linkedJournalDay === 'string',
        };
        break;
      default:
        break; // strength_assessment feeds the Improvement Index, not a quest tier
    }
  }

  l.com.reviewedWords = reviews;
  l.com.correctReviews = correctReviews;
  l.com.grammarAccuracyPct = grammarAttempted > 0
    ? Math.floor((grammarCorrect * 100) / grammarAttempted + 0.5)
    : null;
  return l;
}

/** The engine reads the session as rule answers plus trades; the DB stores them separately. */
export function foldSession(
  row: {
    plan: unknown; plan_saved_at: Date | null; check_in_at: Date | null;
    report_submitted_at: Date | null; answers: unknown; journal: string | null;
    no_trade: unknown; risk_control_bypass: boolean;
  } | undefined,
  trades: { planned_dollar_sl_cents: string; actual_loss_cents: string | null; exit_type: string; entered_after_overrun: boolean; pnl_cents: string | null }[],
  windowStartMs: number,
): { report: SessionReport | null; planBeforeWindow: boolean } {
  if (!row || !row.report_submitted_at) {
    // No report by finalization: the engine classifies it Unverified (PRD 5.4).
    return { report: null, planBeforeWindow: false };
  }
  const nt = row.no_trade as { reason?: string; note?: string; hesitation?: boolean } | null;
  const report: SessionReport = {
    trades: trades.map((t): Trade => ({
      plannedDollarSlCents: centsOf(t.planned_dollar_sl_cents) ?? 0,
      actualLossCents: centsOf(t.actual_loss_cents),
      exitType: t.exit_type as Trade['exitType'],
      enteredAfterOverrun: t.entered_after_overrun,
      pnlCents: centsOf(t.pnl_cents),
    })),
    answers: (row.answers as SessionReport['answers']) ?? {},
    journal: !!row.journal && row.journal.trim().length > 0,
    riskControlBypass: row.risk_control_bypass,
  };
  if (nt?.reason) {
    report.noTrade = {
      reason: nt.reason as NonNullable<SessionReport['noTrade']>['reason'],
      note: nt.note,
      hesitation: nt.hesitation === true,
      checkInInWindow: row.check_in_at != null && row.check_in_at.getTime() <= windowStartMs + 3 * 3600_000
        && row.check_in_at.getTime() >= windowStartMs,
    };
  }
  return {
    report,
    planBeforeWindow: row.plan_saved_at != null && row.plan_saved_at.getTime() < windowStartMs,
  };
}

export async function buildDayInputs(db: Db, userId: string, day: LocalDay, cfg: ResolvedConfig): Promise<DayInputs> {
  const [logRows, sessionRow, restSunday] = await Promise.all([
    db.selectFrom('activity_logs')
      .select(['id', 'kind', 'data', 'occurred_at'])
      .where('user_id', '=', userId).where('day', '=', day).where('deleted_at', 'is', null)
      .orderBy('occurred_at', 'asc')
      .execute(),
    db.selectFrom('trading_sessions').selectAll()
      .where('user_id', '=', userId).where('day', '=', day)
      .executeTakeFirst(),
    sundayOfWeekIsRest(db, userId, day),
  ]);

  const trades = sessionRow
    ? await db.selectFrom('trade_entries')
      .select(['planned_dollar_sl_cents', 'actual_loss_cents', 'exit_type', 'entered_after_overrun', 'pnl_cents'])
      .where('session_id', '=', sessionRow.id)
      .orderBy('entry_at', 'asc')
      .execute()
    : [];

  const windowStartMs = zoned(day, cfg.day.windowStart, cfg.day.tz);

  // Gates and trials are evaluated against the history up to AND INCLUDING this day, so a
  // rank-up lands on the day that earned it rather than the day after.
  const history = await aggregateHistory(db, userId, day);
  const auto = {
    disciplinedRun: history.disciplinedRun,
    improvementIndexPct: history.improvementIndexPct,
  };

  return {
    logs: foldLogs(logRows as LogRow[]),
    session: foldSession(sessionRow, trades, windowStartMs),
    sundayIsRest: restSunday,
    gatesPassed: (attr, rank) => gatesPassed(attr, rank, history.gates),
    trialPassed: (attr, rank) => trialPassed(attr, rank, history.trialAttempts, day, auto),
  };
}

async function sundayOfWeekIsRest(db: Db, userId: string, day: LocalDay): Promise<boolean> {
  const wd = isoWeekday(day);
  const sunday = addDays(day, 7 - wd);
  const row = await db
    .selectFrom('days').select('is_rest')
    .where('user_id', '=', userId).where('day', '=', sunday)
    .executeTakeFirst();
  return row?.is_rest === true;
}


function zoned(day: LocalDay, hhmm: string, tz: string): number {
  const [h, m] = hhmm.split(':').map(Number);
  const guess = Date.UTC(+day.slice(0, 4), +day.slice(5, 7) - 1, +day.slice(8, 10), h ?? 0, m ?? 0);
  let t = guess;
  for (let i = 0; i < 2; i++) {
    const parts = new Intl.DateTimeFormat('en-GB', {
      timeZone: tz, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit',
      hour: '2-digit', minute: '2-digit', second: '2-digit',
    }).formatToParts(new Date(t));
    const p: Record<string, number> = {};
    for (const part of parts) if (part.type !== 'literal') p[part.type] = Number(part.value);
    const asUtc = Date.UTC(p.year!, p.month! - 1, p.day!, p.hour!, p.minute!, p.second!);
    t = t - (asUtc - guess);
  }
  return t;
}
