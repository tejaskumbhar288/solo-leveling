// The Weekly Hunter Review (PRD 5.6). Items 1–5 are filled by the System, 6–8 by the
// Hunter. It pays Discipline XP even though no trading happens on Sunday, and it never
// changes the Discipline streak.
import {
  addDays, classifySession, detectPatterns, isoWeekday, reviewTier, slippageCents, weekStart,
  zonedInstant,
} from '@slr/engine';
import type { LocalDay, RuleId, SessionRecord, WeekRecord } from '@slr/engine';
import type { SubmitWeeklyReview, WeeklyReviewView } from '@slr/contracts';
import { centsOf, type Db } from '../lib/db';
import { fail } from '../lib/idempotency';
import { resolveConfig, riskProfileAt } from './config';

interface RuleDefRow { id: RuleId; severity: 'major' | 'minor'; group: string; active?: boolean; requiresMaxDailyLoss?: boolean }

export interface WeekAuto {
  sessionsVerified: number;
  sessionsEligible: number;
  followedEveryRule: number;
  revengeTrades: number;
  outsideWindowOrSchedule: number;
  risk: {
    tradesWithinDollarSl: number;
    tradesTotal: number;
    stopsWidened: number;
    dailyLossVsLimit: string | null;
    slippageCents: number;
    overruns: number;
  };
  adherencePercent: number | null;
  /** Per-session detail the pattern detector needs. */
  sessions: SessionRecord[];
  brokenRules: RuleId[];
}

/** Items 1–5 of the review, computed from the week's finalized facts. */
export async function weekAuto(db: Db, userId: string, week: LocalDay): Promise<WeekAuto> {
  const weekEnd = addDays(week, 6);
  const days = await db
    .selectFrom('days').select(['day', 'day_type', 'is_rest'])
    .where('user_id', '=', userId)
    .where('day', '>=', week).where('day', '<=', weekEnd)
    .where('day_type', '=', 'trading').where('is_rest', '=', false)
    .orderBy('day', 'asc').execute();

  const sessions = await db.selectFrom('trading_sessions').selectAll()
    .where('user_id', '=', userId).where('day', '>=', week).where('day', '<=', weekEnd).execute();
  const byDay = new Map(sessions.map((s) => [s.day, s]));
  const tradeRows = sessions.length
    ? await db.selectFrom('trade_entries').selectAll()
      .where('session_id', 'in', sessions.map((s) => s.id)).orderBy('entry_at').execute()
    : [];

  const incidents = await db.selectFrom('trading_incidents').selectAll()
    .where('user_id', '=', userId).where('day', '>=', week).where('day', '<=', weekEnd).execute();
  const overruns = await db.selectFrom('risk_overruns').select(['id'])
    .where('user_id', '=', userId).where('day', '>=', week).where('day', '<=', weekEnd).execute();

  let verified = 0;
  let followedAll = 0;
  let revenge = 0;
  let withinSl = 0;
  let tradesTotal = 0;
  let stopsWidened = 0;
  let slippage = 0;
  const adherences: number[] = [];
  const records: SessionRecord[] = [];
  const brokenRules: RuleId[] = [];

  for (const d of days) {
    const cfg = await resolveConfig(db, userId, d.day);
    const windowStart = zonedInstant(d.day, cfg.day.windowStart, cfg.day.tz);
    const windowEnd = zonedInstant(d.day, cfg.day.windowEnd, cfg.day.tz);
    const risk = await riskProfileAt(db, userId, new Date(windowEnd));
    const rules = (cfg.rules as RuleDefRow[]).filter((r) => r.active !== false);
    const applicable = rules.filter((r) => !(r.requiresMaxDailyLoss && risk.maxDailyLossCents == null));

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
    if (c.status !== 'unverified') {
      verified += 1;
      adherences.push(applicable.length === 0 ? 100 : ((applicable.length - broken.length) * 100) / applicable.length);
      brokenRules.push(...broken);
      if (broken.length === 0) followedAll += 1;
      if (c.revenge) revenge += 1;
      if (broken.includes('R3b')) stopsWidened += 1;
    }

    tradesTotal += trades.length;
    withinSl += trades.filter((t) => t.plannedDollarSlCents <= risk.approvedDollarSlCents).length;
    slippage += trades.reduce((sum, t) => sum + slippageCents(t), 0);

    const firstEntry = tradeRows.find((t) => s && t.session_id === s.id);
    records.push({
      day: d.day,
      weekday: isoWeekday(d.day),
      violation: c.status === 'violation',
      minutesIntoWindow: firstEntry ? Math.round((firstEntry.entry_at.getTime() - windowStart) / 60_000) : null,
      windowLengthMinutes: Math.round((windowEnd - windowStart) / 60_000),
      // "After a stop-out" reads the exit type, never P&L (PRD 5.6).
      afterStopOut: c.status === 'violation' && trades.length > 1 && trades[0]!.exitType === 'stop',
    });
  }

  const maxDailyLoss = (await riskProfileAt(db, userId, new Date(Date.parse(`${weekEnd}T23:59:59Z`)))).maxDailyLossCents;

  return {
    sessionsVerified: verified,
    sessionsEligible: days.length,
    followedEveryRule: followedAll,
    revengeTrades: revenge,
    // Item 4 includes off-schedule incidents in that Mon–Sun week (PRD 5.6).
    outsideWindowOrSchedule: incidents.length,
    risk: {
      tradesWithinDollarSl: withinSl,
      tradesTotal,
      stopsWidened,
      dailyLossVsLimit: maxDailyLoss == null ? null : `limit $${maxDailyLoss / 100}`,
      slippageCents: slippage,
      overruns: overruns.length,
    },
    adherencePercent: adherences.length
      ? Math.floor(adherences.reduce((a, b) => a + b, 0) / adherences.length + 0.5)
      : null,
    sessions: records,
    brokenRules,
  };
}

export async function buildReview(db: Db, userId: string, week: LocalDay): Promise<WeeklyReviewView> {
  const auto = await weekAuto(db, userId, week);

  // The last four weeks feed pattern detection (PRD 5.6).
  const history: WeekRecord[] = [];
  const allSessions: SessionRecord[] = [];
  for (let i = 3; i >= 0; i--) {
    const w = addDays(week, -7 * i);
    const row = await db.selectFrom('weekly_reviews').selectAll()
      .where('user_id', '=', userId).where('week_start', '=', w).executeTakeFirst();
    const a = i === 0 ? auto : await weekAuto(db, userId, w);
    history.push({
      weekStart: w,
      mistakeTags: (row?.mistake_tags as string[]) ?? [],
      brokenRules: a.brokenRules,
      focusGrade: (row?.focus_grade as 'achieved' | null) ?? null,
    });
    allSessions.push(...a.sessions);
  }

  const stored = await db.selectFrom('weekly_reviews').selectAll()
    .where('user_id', '=', userId).where('week_start', '=', week).executeTakeFirst();
  const previous = await db.selectFrom('weekly_reviews').selectAll()
    .where('user_id', '=', userId).where('week_start', '=', addDays(week, -7)).executeTakeFirst();
  const amendments = stored
    ? await db.selectFrom('weekly_review_amendments').selectAll()
      .where('review_id', '=', stored.id).orderBy('amended_at', 'asc').execute()
    : [];

  const submitted: SubmitWeeklyReview | null = stored?.submitted_at
    ? {
      acknowledged: true,
      mistakeTags: (stored.mistake_tags as string[]) ?? [],
      learnings: stored.learnings ?? undefined,
      focus: stored.focus ?? undefined,
      lastFocusGrade: (stored.focus_grade as 'achieved' | undefined) ?? undefined,
      rule_change: undefined,
      ruleChange: stored.rule_change ?? undefined,
    } as SubmitWeeklyReview
    : null;

  const tier = submitted
    ? reviewTier({
      review: {
        acknowledged: submitted.acknowledged,
        writtenAnswers: [submitted.learnings, submitted.focus].filter(Boolean).length,
        allItemsDone: !!submitted.focus && !!submitted.learnings && submitted.mistakeTags.length > 0,
        ruleChangeRecorded: !!submitted.ruleChange,
        lastFocusGraded: !!submitted.lastFocusGrade,
      },
    } as never)
    : 0;

  return {
    weekStart: week,
    weekEnd: addDays(week, 6),
    auto: {
      sessionsVerified: auto.sessionsVerified,
      sessionsEligible: auto.sessionsEligible,
      followedEveryRule: auto.followedEveryRule,
      revengeTrades: auto.revengeTrades,
      outsideWindowOrSchedule: auto.outsideWindowOrSchedule,
      risk: auto.risk,
      adherencePercent: auto.adherencePercent,
    },
    patterns: detectPatterns(history, allSessions),
    lastFocus: previous?.focus
      ? { text: previous.focus, grade: (previous.focus_grade as 'achieved' | null) ?? null }
      : null,
    submitted,
    submittedAt: stored?.submitted_at?.toISOString() ?? null,
    tier,
    amendments: amendments.map((a) => ({
      at: a.amended_at.toISOString(),
      causeIncidentId: a.cause_incident_id,
      summary: 'Amended after an incident was reported for that week. The original time is kept and no XP changes.',
    })),
    xp: { min: 15, std: 35, bonus: 45 },
    axp: { min: 10, std: 20, bonus: 25 },
  };
}

/**
 * One review per trading week. Editing it later never pays again, and it never changes
 * the Discipline streak (PRD 5.6).
 */
export async function submitReview(
  db: Db, userId: string, week: LocalDay, cmd: SubmitWeeklyReview, nowMs: number,
): Promise<void> {
  if (isoWeekday(week) !== 1) fail('VALIDATION_FAILED', 'a week starts on a Monday');
  if (!cmd.acknowledged) fail('VALIDATION_FAILED', 'acknowledge the System summary first');

  const auto = await weekAuto(db, userId, week);
  const existing = await db.selectFrom('weekly_reviews').select(['id', 'submitted_at'])
    .where('user_id', '=', userId).where('week_start', '=', week).executeTakeFirst();

  const values = {
    auto_snapshot: JSON.stringify(auto) as never,
    mistake_tags: cmd.mistakeTags,
    learnings: cmd.learnings ?? null,
    focus: cmd.focus ?? null,
    focus_grade: cmd.lastFocusGrade ?? null,
    rule_change: cmd.ruleChange ?? null,
  };

  if (existing) {
    // An edit updates the content but NEVER moves submitted_at: the first submission is
    // what the reward was paid for, and editing later must not pay again.
    await db.updateTable('weekly_reviews').set(values).where('id', '=', existing.id).execute();
  } else {
    await db.insertInto('weekly_reviews')
      .values({ user_id: userId, week_start: week, ...values, submitted_at: new Date(nowMs) })
      .execute();
  }

  await db.insertInto('audit_log').values({
    user_id: userId, actor: 'user',
    action: existing ? 'edit_weekly_review' : 'submit_weekly_review',
    entity: 'weekly_reviews', entity_id: week,
    after: JSON.stringify({ focus: cmd.focus, tags: cmd.mistakeTags.length }) as never,
  }).execute();
}

/** The Monday of the week a day belongs to; 'latest' means the most recent complete week. */
export function resolveWeek(raw: string, today: LocalDay): LocalDay {
  if (raw === 'latest') {
    // The review covers the trading week that has finished, so on Sunday it is this week.
    const thisWeek = weekStart(today);
    return isoWeekday(today) === 7 ? thisWeek : addDays(thisWeek, -7);
  }
  return weekStart(raw);
}
