// The Trading Discipline dashboard (PRD 5.8, Stage 4 board 5).
//
// Adherence is rules followed ÷ rules applicable, averaged over VERIFIED sessions (5.5).
// Unverified sessions are excluded from adherence and from violation counts, but they
// still appear on the calendar, because hiding them would flatter the picture.
import {
  addDays, classifySession, isoWeekday, slippageCents, statOf, weekStart, zonedInstant,
} from '@slr/engine';
import type { LocalDay, ProgressSnapshot, RuleId, SessionOutcome } from '@slr/engine';
import type { DisciplineDashboard } from '@slr/contracts';
import { centsOf, type Db } from '../lib/db';
import { resolveConfig, riskProfileAt } from './config';
import { buildSessionView } from './session';

interface RuleDefRow { id: RuleId; severity: 'major' | 'minor'; group: string; active?: boolean; requiresMaxDailyLoss?: boolean }

interface Settled {
  day: LocalDay;
  outcome: SessionOutcome;
  status: 'disciplined' | 'violation' | 'unverified';
  broken: RuleId[];
  applicable: number;
  followed: number;
  revenge: boolean;
  trades: { plannedDollarSlCents: number; actualLossCents: number | null; exitType: 'stop' | 'target' | 'manual'; pnlCents: number | null }[];
  stopWidened: boolean;
}

/** Replay every eligible day's session through the engine, so the dashboard and the
 *  credited history are the same judgement. */
async function settledSessions(db: Db, userId: string, from: LocalDay, to: LocalDay): Promise<Settled[]> {
  const days = await db
    .selectFrom('days').select(['day', 'day_type', 'is_rest'])
    .where('user_id', '=', userId)
    .where('day', '>=', from).where('day', '<=', to)
    .where('day_type', '=', 'trading').where('is_rest', '=', false)
    .orderBy('day', 'asc')
    .execute();
  if (!days.length) return [];

  const sessions = await db
    .selectFrom('trading_sessions').selectAll()
    .where('user_id', '=', userId)
    .where('day', '>=', from).where('day', '<=', to)
    .execute();
  const byDay = new Map(sessions.map((s) => [s.day, s]));

  const tradeRows = sessions.length
    ? await db.selectFrom('trade_entries').selectAll()
      .where('session_id', 'in', sessions.map((s) => s.id)).orderBy('entry_at').execute()
    : [];
  const tradesBySession = new Map<string, typeof tradeRows>();
  for (const t of tradeRows) {
    const list = tradesBySession.get(t.session_id) ?? [];
    list.push(t);
    tradesBySession.set(t.session_id, list);
  }

  const out: Settled[] = [];
  for (const d of days) {
    const cfg = await resolveConfig(db, userId, d.day);
    const risk = await riskProfileAt(db, userId, new Date(zonedInstant(d.day, cfg.day.windowEnd, cfg.day.tz)));
    const rules = (cfg.rules as RuleDefRow[]).filter((r) => r.active !== false);
    const s = byDay.get(d.day);
    const trades = (s ? tradesBySession.get(s.id) ?? [] : []).map((t) => ({
      plannedDollarSlCents: centsOf(t.planned_dollar_sl_cents) ?? 0,
      actualLossCents: centsOf(t.actual_loss_cents),
      exitType: t.exit_type as 'stop' | 'target' | 'manual',
      pnlCents: centsOf(t.pnl_cents),
      enteredAfterOverrun: t.entered_after_overrun,
    }));

    const nt = s?.no_trade as { reason?: string; note?: string; hesitation?: boolean } | null;
    const windowStart = zonedInstant(d.day, cfg.day.windowStart, cfg.day.tz);
    const windowEnd = zonedInstant(d.day, cfg.day.windowEnd, cfg.day.tz);

    const report = s?.report_submitted_at
      ? {
        trades,
        answers: (s.answers as Partial<Record<RuleId, boolean>>) ?? {},
        journal: !!s.journal && s.journal.trim().length > 0,
        ...(nt?.reason
          ? {
            noTrade: {
              reason: nt.reason as 'no_valid_setup',
              note: nt.note,
              hesitation: nt.hesitation === true,
              checkInInWindow: s.check_in_at != null
                && s.check_in_at.getTime() >= windowStart && s.check_in_at.getTime() <= windowEnd,
            },
          }
          : {}),
        riskControlBypass: s.risk_control_bypass,
      }
      : null;

    const c = classifySession(report, risk.approvedDollarSlCents, risk.maxDailyLossCents != null);

    // R3c does not count as applicable until a max daily loss is set (PRD 5.2), and the
    // journal rule only applies when a report exists.
    const applicableRules = rules.filter((r) => !(r.requiresMaxDailyLoss && risk.maxDailyLossCents == null));
    const broken = [...c.brokenMajor, ...c.brokenMinor];

    out.push({
      day: d.day,
      outcome: c.outcome,
      status: c.status,
      broken,
      applicable: applicableRules.length,
      followed: Math.max(0, applicableRules.length - broken.length),
      revenge: c.revenge,
      trades,
      stopWidened: broken.includes('R3b'),
    });
  }
  return out;
}

export async function buildDashboard(
  db: Db, userId: string, snapshot: ProgressSnapshot, today: LocalDay, nowMs: number,
): Promise<DisciplineDashboard> {
  const cfg = await resolveConfig(db, userId, today);
  const risk = await riskProfileAt(db, userId, new Date(nowMs));

  // Three weeks of calendar, and all history for the totals.
  const calFrom = addDays(weekStart(today), -14);
  const first = await db.selectFrom('days').select('day')
    .where('user_id', '=', userId).orderBy('day', 'asc').limit(1).executeTakeFirst();
  const historyFrom = first?.day ?? today;

  const all = await settledSessions(db, userId, historyFrom, today);
  // Today is still in progress, so it is shown but never counted in a period average.
  const settled = all.filter((s) => s.day < today);
  const verified = settled.filter((s) => s.status !== 'unverified');

  const adherenceOf = (list: Settled[]): number | null => {
    if (!list.length) return null;
    const each = list.map((s) => (s.applicable === 0 ? 100 : (s.followed * 100) / s.applicable));
    return Math.floor(each.reduce((a, b) => a + b, 0) / each.length + 0.5);
  };

  const incidents = await db.selectFrom('trading_incidents').selectAll()
    .where('user_id', '=', userId).execute();
  const incidentDays = new Set(incidents.map((i) => i.day));

  const overruns = await db.selectFrom('risk_overruns').selectAll()
    .where('user_id', '=', userId).execute();
  const riskReviewOutstanding = overruns.some((o) => o.review_completed_at == null);

  // Violations by rule, over verified sessions only.
  const rules = (cfg.rules as RuleDefRow[]).filter((r) => r.active !== false);
  const counts = new Map<RuleId, number>();
  for (const s of verified) for (const id of s.broken) counts.set(id, (counts.get(id) ?? 0) + 1);

  // Days since the last revenge trade. A revenge trade in an incident counts too.
  const lastRevenge = [...verified].reverse().find((s) => s.revenge)?.day
    ?? [...incidents].sort((a, b) => (a.day < b.day ? 1 : -1)).find((i) => i.rules_broken.includes('R5'))?.day
    ?? null;

  const weekFrom = weekStart(today);
  const weekTrades = settled.filter((s) => s.day >= weekFrom).flatMap((s) => s.trades);

  const slippage = settled.flatMap((s) => s.trades)
    .reduce((sum, t) => sum + slippageCents(t), 0);
  const slippageTrades = settled.flatMap((s) => s.trades).filter((t) => slippageCents(t) > 0).length;

  // The P&L panel appears only when P&L has been logged, and never affects anything else.
  const withPnl = settled.filter((s) => s.trades.some((t) => t.pnlCents != null));
  const disciplineVsOutcome = withPnl.length
    ? withPnl.reduce(
      (acc, s) => {
        const net = s.trades.reduce((a, t) => a + (t.pnlCents ?? 0), 0);
        const disciplined = s.status === 'disciplined';
        const win = net >= 0;
        if (disciplined && win) acc.disciplinedWin++;
        else if (disciplined) acc.disciplinedLoss++;
        else if (win) acc.undisciplinedWin++;
        else acc.undisciplinedLoss++;
        return acc;
      },
      { disciplinedWin: 0, disciplinedLoss: 0, undisciplinedWin: 0, undisciplinedLoss: 0 },
    )
    : null;

  // The calendar: three weeks, Monday first.
  const calendar: DisciplineDashboard['calendar'] = [];
  const settledByDay = new Map(all.map((s) => [s.day, s]));
  const dayRows = await db.selectFrom('days').select(['day', 'day_type', 'is_rest'])
    .where('user_id', '=', userId).where('day', '>=', calFrom).execute();
  const dayInfo = new Map(dayRows.map((d) => [d.day, d]));

  for (let i = 0; i < 21; i++) {
    const day = addDays(calFrom, i);
    const info = dayInfo.get(day);
    const wd = isoWeekday(day);
    let cell: DisciplineDashboard['calendar'][number]['cell'];
    if (day > today) cell = 'future';
    else if (incidentDays.has(day) && (wd >= 6 || info?.day_type !== 'trading')) cell = 'weekend_incident';
    else if (info?.is_rest) cell = 'rest';
    else if (wd >= 6) cell = 'weekend';
    else if (info && info.day_type !== 'trading') cell = 'holiday';
    else {
      const s = settledByDay.get(day);
      cell = !s ? 'weekend'
        : s.outcome === 'clean' ? 'clean'
          : s.outcome === 'abstention' ? 'no_trade'
            : s.outcome === 'minor' ? 'minor'
              : s.outcome === 'violation' ? 'violation' : 'unverified';
    }
    calendar.push({ day, cell });
  }

  const todaySession = await db.selectFrom('days').select('day_type')
    .where('user_id', '=', userId).where('day', '=', today).executeTakeFirst();
  const todayView = todaySession?.day_type === 'trading'
    ? await buildSessionView(db, userId, today, nowMs)
    : null;

  const weeklyFocus = await db
    .selectFrom('weekly_reviews').select(['week_start', 'focus', 'focus_grade'])
    .where('user_id', '=', userId).where('focus', 'is not', null)
    .orderBy('week_start', 'desc').limit(1).executeTakeFirst();

  return {
    rank: {
      rank: snapshot.ranks.DIS,
      stat: statOf(snapshot.axp.DIS),
      axp: snapshot.axp.DIS,
      axpToNext: snapshot.ranks.DIS === 'S' ? null : Math.max(0, 600 - snapshot.axp.DIS) || null,
    },
    sessionStreak: snapshot.streaks.discipline,
    daysWithoutRevenge: lastRevenge
      ? Math.max(0, Math.round((Date.parse(`${today}T00:00:00Z`) - Date.parse(`${lastRevenge}T00:00:00Z`)) / 86_400_000))
      : settled.length,
    today: todayView,
    weeklyFocus: weeklyFocus?.focus
      ? { text: weeklyFocus.focus, setOn: weeklyFocus.week_start, gradedOn: weeklyFocus.focus_grade ? weeklyFocus.week_start : null }
      : null,
    adherence: {
      last7: adherenceOf(verified.slice(-7)),
      allTime: adherenceOf(verified),
      series: verified.slice(-12).map((s) => ({
        day: s.day,
        percent: s.applicable === 0 ? 100 : Math.floor((s.followed * 100) / s.applicable + 0.5),
        outcome: s.outcome,
      })),
    },
    violationsByRule: rules
      .map((r) => ({ id: r.id, severity: r.severity, count: counts.get(r.id) ?? 0 }))
      .filter((r) => r.count > 0)
      .sort((a, b) => b.count - a.count),
    offScheduleIncidents: incidents.length,
    unverifiedSessions: settled.filter((s) => s.status === 'unverified').length,
    risk: {
      approvedDollarSlCents: risk.approvedDollarSlCents,
      maxDailyLossCents: risk.maxDailyLossCents,
      weekDollarSlCents: weekTrades.map((t) => t.plannedDollarSlCents),
      stopsWidened: settled.filter((s) => s.stopWidened).length,
      slippageCents: slippage,
      slippageTrades,
      overruns: overruns.length,
      riskReviewOutstanding,
    },
    calendar,
    disciplineVsOutcome,
  };
}
