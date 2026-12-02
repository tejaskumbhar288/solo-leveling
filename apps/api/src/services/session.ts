// Trading session commands and the session read model (PRD 5.1–5.4, D24, D32, D33).
//
// Nothing here classifies a session: classifySession lives in the engine and only runs at
// finalization. What this module does is store the report and enforce the process guards.
import {
  classifySession, detectOverrun, inWindow, slippageCents, zonedInstant,
} from '@slr/engine';
import type { LocalDay, RuleId } from '@slr/engine';
import type {
  CheckIn, ReportIncident, SavePlan, SessionView, SubmitNoTrade, SubmitSessionReport,
} from '@slr/contracts';
import { centsOf, type Db } from '../lib/db';
import { fail } from '../lib/idempotency';
import { resolveConfig, riskProfileAt } from './config';

interface RuleDefRow {
  id: RuleId; severity: 'major' | 'minor'; group: string; text: string;
  active?: boolean; autoChecked?: boolean; requiresMaxDailyLoss?: boolean;
}

/**
 * PRD 5.3. The rule ids a report may answer are exactly the day's own rule set — the
 * version the day pinned when it opened. An id that set does not contain is refused
 * rather than dropped: a typo must never read as "rule followed", and a rule retired
 * yesterday must not come back to life through a stale client.
 */
async function requireKnownRules(db: Db, userId: string, day: LocalDay, answers: Record<string, boolean>): Promise<void> {
  const ids = Object.keys(answers);
  if (!ids.length) return;
  const cfg = await resolveConfig(db, userId, day);
  const known = new Set((cfg.rules as RuleDefRow[]).map((r) => r.id as string));
  const unknown = ids.filter((id) => !known.has(id));
  if (unknown.length) {
    fail('VALIDATION_FAILED', `${day} has no rule ${unknown.join(', ')}`, {
      errors: unknown.map((id) => ({ path: `answers.${id}`, message: 'that rule is not in this day\'s rule set' })),
    });
  }
}

async function dayRow(db: Db, userId: string, day: LocalDay) {
  const row = await db
    .selectFrom('days').select(['day_type', 'is_rest', 'status'])
    .where('user_id', '=', userId).where('day', '=', day)
    .executeTakeFirst();
  if (!row) fail('NOT_FOUND', `day ${day} has not been opened`);
  if (row!.status === 'finalized') {
    fail('DAY_FINALIZED', `${day} has finalized. A trading incident can still be reported for it.`);
  }
  return row!;
}

/** A session only exists on an eligible trading day; a weekend trade is an incident (5.1). */
async function requireTradingDay(db: Db, userId: string, day: LocalDay) {
  const row = await dayRow(db, userId, day);
  if (row.is_rest || row.day_type !== 'trading') {
    fail('OUTSIDE_WINDOW', `${day} is not a trading day. A trade placed today is reported as an off-schedule incident.`);
  }
  return row;
}

async function ensureSession(db: Db, userId: string, day: LocalDay): Promise<string> {
  const existing = await db
    .selectFrom('trading_sessions').select('id')
    .where('user_id', '=', userId).where('day', '=', day)
    .executeTakeFirst();
  if (existing) return existing.id;
  const row = await db
    .insertInto('trading_sessions').values({ user_id: userId, day })
    .returning('id').executeTakeFirstOrThrow();
  return row.id;
}

/**
 * D33: after a risk overrun, the next session is blocked until the risk review is done.
 * Trading anyway is accepted and recorded as a risk-control bypass — a major
 * risk-management violation — because refusing the report would punish honesty.
 */
async function outstandingRiskReview(db: Db, userId: string, day: LocalDay): Promise<string | null> {
  const row = await db
    .selectFrom('risk_overruns').select(['id', 'day'])
    .where('user_id', '=', userId)
    .where('review_completed_at', 'is', null)
    .where('day', '<', day)
    .orderBy('day', 'desc')
    .limit(1)
    .executeTakeFirst();
  return row?.id ?? null;
}

export async function savePlan(db: Db, userId: string, day: LocalDay, cmd: SavePlan, nowMs: number): Promise<void> {
  await requireTradingDay(db, userId, day);
  const cfg = await resolveConfig(db, userId, day);
  const risk = await riskProfileAt(db, userId, new Date(nowMs));

  // AC-30: the plan cannot quietly raise the approved Dollar SL.
  if (cmd.plannedDollarSlCents > risk.approvedDollarSlCents) {
    fail('SCALING_REQUIRED',
      `your approved Dollar SL is $${risk.approvedDollarSlCents / 100}. Raising it goes through the scaling flow.`);
  }

  // The review the risk overrun requires must come before the next session is planned.
  const blocked = await outstandingRiskReview(db, userId, day);
  if (blocked) {
    fail('RISK_REVIEW_OUTSTANDING', 'complete the risk review before planning the next session');
  }

  const id = await ensureSession(db, userId, day);
  await db.updateTable('trading_sessions')
    .set({ plan: JSON.stringify(cmd) as never, plan_saved_at: new Date(nowMs) })
    .where('id', '=', id)
    .execute();
  await db.insertInto('audit_log').values({
    user_id: userId, actor: 'user', action: 'save_plan', entity: 'trading_sessions',
    entity_id: id, after: JSON.stringify(cmd) as never,
  }).execute();
}

export async function checkIn(db: Db, userId: string, day: LocalDay, cmd: CheckIn): Promise<void> {
  await requireTradingDay(db, userId, day);
  const cfg = await resolveConfig(db, userId, day);
  const at = new Date(cmd.at);
  // A check-in outside the window earns no Patient Hunter credit (A9), so recording one
  // would be misleading. The screen is told plainly.
  if (!inWindow(at.getTime(), cfg.day)) {
    fail('OUTSIDE_WINDOW', `check in between ${cfg.day.windowStart} and ${cfg.day.windowEnd}`);
  }
  const id = await ensureSession(db, userId, day);
  await db.updateTable('trading_sessions').set({ check_in_at: at }).where('id', '=', id).execute();
}

export async function submitReport(
  db: Db, userId: string, day: LocalDay, cmd: SubmitSessionReport, nowMs: number,
): Promise<void> {
  await requireTradingDay(db, userId, day);
  await requireKnownRules(db, userId, day, cmd.answers);
  const risk = await riskProfileAt(db, userId, new Date(nowMs));
  const id = await ensureSession(db, userId, day);

  // D33: the report is ACCEPTED even with a review outstanding, and recorded as a bypass.
  const blocked = await outstandingRiskReview(db, userId, day);

  // The day's overrun, if any, decides which trades count as "entered after overrun" (R6).
  const maxDailyLoss = risk.maxDailyLossCents;
  const trades = cmd.trades.map((t) => ({
    plannedDollarSlCents: t.plannedDollarSlCents,
    actualLossCents: t.actualLossCents ?? null,
    exitType: t.exitType,
    pnlCents: t.pnlCents ?? null,
  }));

  let overrunAfterIndex: number | null = null;
  if (maxDailyLoss != null) {
    let running = 0;
    for (let i = 0; i < trades.length; i++) {
      const t = trades[i]!;
      running += t.actualLossCents ?? (t.exitType === 'stop' ? t.plannedDollarSlCents : 0);
      if (running > maxDailyLoss) { overrunAfterIndex = i; break; }
    }
  }

  await db.deleteFrom('trade_entries').where('session_id', '=', id).execute();
  for (const [i, t] of cmd.trades.entries()) {
    await db.insertInto('trade_entries').values({
      id: t.id, user_id: userId, session_id: id, entry_at: new Date(t.entryAt),
      planned_dollar_sl_cents: String(t.plannedDollarSlCents),
      actual_loss_cents: t.actualLossCents == null ? null : String(t.actualLossCents),
      exit_type: t.exitType,
      pnl_cents: t.pnlCents == null ? null : String(t.pnlCents),
      entered_after_overrun: overrunAfterIndex !== null && i > overrunAfterIndex,
    }).execute();
  }

  await db.updateTable('trading_sessions').set({
    answers: JSON.stringify(cmd.answers) as never,
    journal: cmd.journal ?? null,
    no_trade: null,
    report_submitted_at: new Date(nowMs),
    risk_control_bypass: blocked !== null,
  }).where('id', '=', id).execute();

  // D32: a risk overrun is RECORDED, not a violation, and it closes trading for the day.
  const overrun = detectOverrun(trades, maxDailyLoss);
  if (overrun) {
    const already = await db.selectFrom('risk_overruns').select('id')
      .where('session_id', '=', id).executeTakeFirst();
    if (!already) {
      const row = await db.insertInto('risk_overruns').values({
        user_id: userId, session_id: id, day,
        amount_over_cents: String(overrun.amountOverCents),
        slippage_contributed: overrun.slippageContributed,
      }).returning('id').executeTakeFirstOrThrow();
      await db.insertInto('notifications').values({
        user_id: userId, kind: 'risk_overrun', requires_ack: true,
        payload: JSON.stringify({
          overrunId: row.id, day,
          amountOverCents: overrun.amountOverCents,
          slippageContributed: overrun.slippageContributed,
          message: 'Your actual loss went past your max daily loss. This is recorded, not a violation. Acknowledge it, stop for today, and complete a short risk review before your next session.',
        }) as never,
      }).execute();
    }
  }

  if (blocked) {
    await db.insertInto('notifications').values({
      user_id: userId, kind: 'violation', requires_ack: false,
      payload: JSON.stringify({
        rules: ['risk_control_bypass'],
        message: 'This session was traded while a risk review was outstanding. It is recorded as a risk-control bypass, a major risk-management violation. Reporting it honestly keeps your Hunter streak.',
      }) as never,
    }).execute();
  }

  await db.insertInto('audit_log').values({
    user_id: userId, actor: 'user', action: 'submit_report', entity: 'trading_sessions',
    entity_id: id, after: JSON.stringify({ trades: cmd.trades.length, bypass: blocked !== null }) as never,
  }).execute();
}

export async function submitNoTrade(db: Db, userId: string, day: LocalDay, cmd: SubmitNoTrade, nowMs: number): Promise<void> {
  await requireTradingDay(db, userId, day);
  const id = await ensureSession(db, userId, day);
  await db.deleteFrom('trade_entries').where('session_id', '=', id).execute();
  await db.updateTable('trading_sessions').set({
    answers: JSON.stringify({}) as never,
    // A10: the no-trade note counts as the journal for the J rule.
    journal: cmd.observations ?? cmd.note ?? null,
    no_trade: JSON.stringify({ reason: cmd.reason, note: cmd.note, hesitation: cmd.hesitation }) as never,
    report_submitted_at: new Date(nowMs),
  }).where('id', '=', id).execute();
  await db.insertInto('audit_log').values({
    user_id: userId, actor: 'user', action: 'submit_no_trade', entity: 'trading_sessions',
    entity_id: id, after: JSON.stringify(cmd) as never,
  }).execute();
}

/**
 * An off-schedule trade or a late session, for ANY past date and with no deadline (D31).
 * It creates an incident, never a session, so today's quests and the Hunter streak are
 * untouched; only the Discipline streak and the scaling run are affected.
 */
export async function reportIncident(db: Db, userId: string, cmd: ReportIncident): Promise<string> {
  await requireKnownRules(db, userId, cmd.day, cmd.answers);
  const broken = new Set<string>(['R1']);
  for (const [id, followed] of Object.entries(cmd.answers)) {
    if (followed === false) broken.add(id);
  }
  const row = await db.insertInto('trading_incidents').values({
    user_id: userId, day: cmd.day, occurred_at: new Date(cmd.occurredAt),
    kind: cmd.kind, rules_broken: [...broken], note: cmd.note,
  }).returning('id').executeTakeFirstOrThrow();

  await db.insertInto('audit_log').values({
    user_id: userId, actor: 'user', action: 'report_incident', entity: 'trading_incidents',
    entity_id: row.id, after: JSON.stringify({ day: cmd.day, rules: [...broken] }) as never,
  }).execute();
  return row.id;
}

export async function acknowledgeOverrun(
  db: Db, userId: string, overrunId: string, reason: string, slippageContributed: boolean, nowMs: number,
): Promise<void> {
  const row = await db.selectFrom('risk_overruns').select(['id', 'acknowledged_at'])
    .where('id', '=', overrunId).where('user_id', '=', userId).executeTakeFirst();
  if (!row) fail('NOT_FOUND', 'no such risk overrun');
  if (row!.acknowledged_at) return;
  await db.updateTable('risk_overruns')
    .set({ acknowledged_at: new Date(nowMs), reason, slippage_contributed: slippageContributed })
    .where('id', '=', overrunId).execute();
}

export async function completeRiskReview(
  db: Db, userId: string, overrunId: string, answers: unknown, nowMs: number,
): Promise<void> {
  const row = await db.selectFrom('risk_overruns').select(['id', 'review_completed_at'])
    .where('id', '=', overrunId).where('user_id', '=', userId).executeTakeFirst();
  if (!row) fail('NOT_FOUND', 'no such risk overrun');
  if (row!.review_completed_at) return;
  await db.updateTable('risk_overruns')
    .set({ review_completed_at: new Date(nowMs), review_answers: JSON.stringify(answers) as never })
    .where('id', '=', overrunId).execute();
}

// ---------------------------------------------------------------------------

export async function buildSessionView(db: Db, userId: string, day: LocalDay, nowMs: number): Promise<SessionView> {
  const cfg = await resolveConfig(db, userId, day);
  const dayInfo = await db
    .selectFrom('days').select(['day_type', 'is_rest', 'status', 'grace_ends_at'])
    .where('user_id', '=', userId).where('day', '=', day)
    .executeTakeFirst();
  if (!dayInfo) fail('NOT_FOUND', `day ${day} has not been opened`);

  const risk = await riskProfileAt(db, userId, new Date(nowMs));
  const session = await db.selectFrom('trading_sessions').selectAll()
    .where('user_id', '=', userId).where('day', '=', day).executeTakeFirst();
  const trades = session
    ? await db.selectFrom('trade_entries').selectAll().where('session_id', '=', session.id).orderBy('entry_at').execute()
    : [];

  const rules = (cfg.rules as RuleDefRow[]).filter((r) => r.active !== false);
  const windowStart = zonedInstant(day, cfg.day.windowStart, cfg.day.tz);
  const windowEnd = zonedInstant(day, cfg.day.windowEnd, cfg.day.tz);
  const open = nowMs >= windowStart && nowMs < windowEnd;

  const mapped = trades.map((t) => ({
    id: t.id,
    entryAt: t.entry_at.toISOString(),
    plannedDollarSlCents: centsOf(t.planned_dollar_sl_cents) ?? 0,
    actualLossCents: centsOf(t.actual_loss_cents),
    exitType: t.exit_type as 'stop' | 'target' | 'manual',
    pnlCents: centsOf(t.pnl_cents),
  }));

  // The classification shown before finalization is a PREVIEW (D23). It is computed by the
  // same engine function the server will use, so the screen and the credit cannot disagree.
  const noTrade = session?.no_trade as { reason?: string; note?: string; hesitation?: boolean } | null;
  const preview = session?.report_submitted_at
    ? classifySession(
      {
        trades: mapped.map((t) => ({
          plannedDollarSlCents: t.plannedDollarSlCents,
          actualLossCents: t.actualLossCents,
          exitType: t.exitType,
          enteredAfterOverrun: trades.find((x) => x.id === t.id)?.entered_after_overrun ?? false,
        })),
        answers: (session.answers as Record<RuleId, boolean>) ?? {},
        journal: !!session.journal && session.journal.trim().length > 0,
        ...(noTrade?.reason
          ? {
            noTrade: {
              reason: noTrade.reason as 'no_valid_setup',
              note: noTrade.note,
              hesitation: noTrade.hesitation === true,
              checkInInWindow: session.check_in_at != null
                && session.check_in_at.getTime() >= windowStart && session.check_in_at.getTime() <= windowEnd,
            },
          }
          : {}),
        riskControlBypass: session.risk_control_bypass,
      },
      risk.approvedDollarSlCents,
      risk.maxDailyLossCents != null,
    )
    : null;

  const blocks: SessionView['blocks'] = [];
  if (dayInfo!.status === 'finalized') {
    blocks.push({ code: 'DAY_FINALIZED', message: 'This day has finalized. A trading incident can still be reported for it.' });
  }
  if (dayInfo!.is_rest || dayInfo!.day_type !== 'trading') {
    blocks.push({ code: 'OUTSIDE_WINDOW', message: 'This is not a trading day. A trade placed today is an off-schedule incident.' });
  }
  const outstanding = await outstandingRiskReview(db, userId, day);
  if (outstanding) {
    blocks.push({
      code: 'RISK_REVIEW_OUTSTANDING',
      message: 'A risk review is outstanding. Complete it before your next session; trading anyway is recorded as a risk-control bypass.',
    });
  }

  const slippage = mapped.reduce((s, t) => s + slippageCents({
    plannedDollarSlCents: t.plannedDollarSlCents,
    actualLossCents: t.actualLossCents,
    exitType: t.exitType,
  }), 0);
  void slippage;

  return {
    day,
    window: {
      start: cfg.day.windowStart, end: cfg.day.windowEnd, open,
      closesInSeconds: open ? Math.round((windowEnd - nowMs) / 1000) : null,
    },
    plan: (session?.plan as SavePlan) ?? null,
    planSavedAt: session?.plan_saved_at?.toISOString() ?? null,
    planBeforeWindow: session?.plan_saved_at != null && session.plan_saved_at.getTime() < windowStart,
    checkInAt: session?.check_in_at?.toISOString() ?? null,
    checkInInWindow: session?.check_in_at != null
      && session.check_in_at.getTime() >= windowStart && session.check_in_at.getTime() <= windowEnd,
    trades: mapped,
    answers: (session?.answers as Record<RuleId, boolean>) ?? {},
    journal: session?.journal ?? null,
    noTrade: noTrade?.reason
      ? {
        reason: noTrade.reason as 'no_valid_setup',
        note: noTrade.note,
        hesitation: noTrade.hesitation === true,
        observations: session?.journal ?? undefined,
      }
      : null,
    rules: rules.map((r) => ({
      id: r.id, severity: r.severity, group: r.group as 'risk', text: r.text,
      autoChecked: r.autoChecked === true,
      // R3c is inactive until a max daily loss is set (PRD 5.2).
      inactive: r.requiresMaxDailyLoss === true && risk.maxDailyLossCents == null,
    })),
    approvedDollarSlCents: risk.approvedDollarSlCents,
    maxDailyLossCents: risk.maxDailyLossCents,
    status: preview?.status ?? null,
    outcome: preview?.outcome ?? null,
    // Everything above is pending until the day finalizes (D23).
    pending: dayInfo!.status !== 'finalized',
    editableUntil: dayInfo!.grace_ends_at.toISOString(),
    blocks,
  };
}
