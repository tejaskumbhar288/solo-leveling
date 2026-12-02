// Trading discipline commands and read models (PRD 5.1–5.6, D24, D32, D33).
// P&L and actual loss never influence classification, XP, ranks or eligibility.
import { z } from 'zod';
import {
  Instant, LocalDay, LongText, PositiveCents, RuleGroup, RuleId, Cents, Severity,
  SessionOutcome, SessionStatus, ShortText, SignedCents, Uuid, WallTime,
} from './primitives';

/** POST /trading/sessions/:date/plan — must be saved before the window opens for the Bonus tier. */
export const SavePlan = z.object({
  bias: z.enum(['long', 'short', 'neutral']),
  levels: z.array(ShortText).max(10).default([]),
  setups: z.array(ShortText).max(10).default([]),
  maxTrades: z.int().min(1).max(20),
  /** The Dollar SL the plan intends to risk per trade; must be within the approved maximum. */
  plannedDollarSlCents: PositiveCents,
  notes: ShortText.optional(),
});
export type SavePlan = z.infer<typeof SavePlan>;

/** POST /trading/sessions/:date/check-in — only counts inside the window (A9). */
export const CheckIn = z.object({ at: Instant });

/**
 * One trade. `plannedDollarSlCents` is the risk planned at entry: R3a checks it, and
 * slippage on a stop placed at entry is recorded but is never a violation (D24, OD-3).
 */
export const TradeEntry = z.object({
  id: Uuid,
  entryAt: Instant,
  plannedDollarSlCents: PositiveCents,
  /** Optional (OD-3). When absent, a stop exit counts at its planned Dollar SL (A3). */
  actualLossCents: Cents.nullish(),
  exitType: z.enum(['stop', 'target', 'manual']),
  /** Shown in reviews only. Never enters any check, gate or formula. */
  pnlCents: SignedCents.nullish(),
});
export type TradeEntry = z.infer<typeof TradeEntry>;

/** Yes = the rule was followed. R3a is overwritten by the server's auto-check. */
/** Keys are shape-checked here; the API checks them against the day's rule set. */
export const RuleAnswers = z.record(RuleId, z.boolean());
export type RuleAnswers = z.infer<typeof RuleAnswers>;

/** POST /trading/sessions/:date/report — the traded branch of the Session report board. */
export const SubmitSessionReport = z.object({
  trades: z.array(TradeEntry).min(1).max(20),
  answers: RuleAnswers,
  journal: LongText.optional(),
  pnlCents: SignedCents.nullish(),
});
export type SubmitSessionReport = z.infer<typeof SubmitSessionReport>;

export const NoTradeReason = z.enum([
  'no_valid_setup', 'criteria_not_met', 'conditions_unclear', 'daily_loss_limit', 'other',
]);
export type NoTradeReason = z.infer<typeof NoTradeReason>;

/**
 * POST /trading/sessions/:date/no-trade. A justified no-trade day earns exactly what a clean
 * session earns (PRD 5.4). 'other' needs the reason in one line and earns no Patient Hunter credit.
 */
export const SubmitNoTrade = z.object({
  reason: NoTradeReason,
  note: ShortText.optional(),
  /** "Did a valid playbook setup appear that you didn't take?" Yes = R8 broken = Minor slip. */
  hesitation: z.boolean(),
  /** The no-trade note counts as the journal for the J rule (A10). */
  observations: LongText.optional(),
}).refine((d) => d.reason !== 'other' || !!d.note, {
  message: 'write the reason in one line', path: ['note'],
});
export type SubmitNoTrade = z.infer<typeof SubmitNoTrade>;

/**
 * POST /trading/incidents — an off-schedule trade or a late session, for ANY past date,
 * with no deadline (D31). It never removes XP, AXP, ranks or paid rewards.
 */
export const ReportIncident = z.object({
  day: LocalDay,
  occurredAt: Instant,
  kind: z.enum(['off_schedule', 'late_session']),
  trades: z.array(TradeEntry.omit({ pnlCents: true })).min(1).max(20),
  /** Anything else broken beyond R1: revenge, impulsive, stop widened, off-strategy. */
  answers: RuleAnswers,
  note: LongText,
});
export type ReportIncident = z.infer<typeof ReportIncident>;

/** POST /trading/risk-overruns/:id/acknowledge — closes trading for that day (D32 step 1–2). */
export const AcknowledgeOverrun = z.object({ reason: ShortText, slippageContributed: z.boolean() });

/** POST /trading/risk-reviews — clears the D33 block on the next session. */
export const CompleteRiskReview = z.object({
  overrunId: Uuid,
  whatHappened: LongText,
  whatChanges: LongText,
  limitStillRight: z.boolean(),
});
export type CompleteRiskReview = z.infer<typeof CompleteRiskReview>;

// ---------- read models ----------

export const RuleDefView = z.object({
  id: RuleId,
  severity: Severity,
  group: RuleGroup,
  text: z.string(),
  /** R3a is computed from the trades; the checklist shows it as auto-checked. */
  autoChecked: z.boolean().default(false),
  /** R3c is inactive until a max daily loss is set (PRD 5.2). */
  inactive: z.boolean().default(false),
});

export const SessionView = z.object({
  day: LocalDay,
  window: z.object({ start: WallTime, end: WallTime, open: z.boolean(), closesInSeconds: z.int().nullable() }),
  plan: SavePlan.nullable(),
  planSavedAt: Instant.nullable(),
  planBeforeWindow: z.boolean(),
  checkInAt: Instant.nullable(),
  checkInInWindow: z.boolean(),
  trades: z.array(TradeEntry),
  answers: RuleAnswers,
  journal: z.string().nullable(),
  noTrade: SubmitNoTrade.nullable(),
  rules: z.array(RuleDefView),
  approvedDollarSlCents: PositiveCents,
  maxDailyLossCents: Cents.nullable(),
  /** Pending until the day finalizes (D23); `final` once it is credited. */
  status: SessionStatus.nullable(),
  outcome: SessionOutcome.nullable(),
  pending: z.boolean(),
  editableUntil: Instant,
  blocks: z.array(z.object({ code: z.string(), message: z.string() })),
});
export type SessionView = z.infer<typeof SessionView>;

export const AdherencePoint = z.object({ day: LocalDay, percent: z.int().min(0).max(100), outcome: SessionOutcome });

export const DisciplineDashboard = z.object({
  rank: z.object({ rank: z.string(), stat: z.int(), axp: z.int(), axpToNext: z.int().nullable() }),
  /** The last finalized streak; today is shown separately as "in progress" (D23). */
  sessionStreak: z.int().nonnegative(),
  daysWithoutRevenge: z.int().nonnegative(),
  today: SessionView.nullable(),
  weeklyFocus: z.object({ text: z.string(), setOn: LocalDay, gradedOn: LocalDay.nullable() }).nullable(),
  adherence: z.object({
    last7: z.int().min(0).max(100).nullable(),
    allTime: z.int().min(0).max(100).nullable(),
    series: z.array(AdherencePoint),
  }),
  violationsByRule: z.array(z.object({ id: RuleId, severity: Severity, count: z.int().nonnegative() })),
  offScheduleIncidents: z.int().nonnegative(),
  unverifiedSessions: z.int().nonnegative(),
  risk: z.object({
    approvedDollarSlCents: PositiveCents,
    maxDailyLossCents: Cents.nullable(),
    weekDollarSlCents: z.array(PositiveCents),
    stopsWidened: z.int().nonnegative(),
    slippageCents: Cents,
    slippageTrades: z.int().nonnegative(),
    overruns: z.int().nonnegative(),
    riskReviewOutstanding: z.boolean(),
  }),
  calendar: z.array(z.object({
    day: LocalDay,
    cell: z.enum(['clean', 'no_trade', 'minor', 'violation', 'unverified', 'weekend', 'weekend_incident', 'rest', 'holiday', 'future']),
  })),
  /** Shown only when P&L is logged. P&L never affects XP, ranks or scaling. */
  disciplineVsOutcome: z.object({
    disciplinedWin: z.int(), disciplinedLoss: z.int(),
    undisciplinedWin: z.int(), undisciplinedLoss: z.int(),
  }).nullable(),
});
export type DisciplineDashboard = z.infer<typeof DisciplineDashboard>;

// Inferred types for every schema the API and the app bind to.
export type CheckIn = z.infer<typeof CheckIn>;
export type AcknowledgeOverrun = z.infer<typeof AcknowledgeOverrun>;
export type RuleDefView = z.infer<typeof RuleDefView>;

/** POST /trading/incidents answers with the dashboard plus the new incident's id. */
export const ReportIncidentResult = DisciplineDashboard.extend({ incidentId: Uuid });
export type ReportIncidentResult = z.infer<typeof ReportIncidentResult>;
