// The endpoint registry: every command and query from Stage 5 section 4, bound to its schema.
// The API router and the typed client are both generated from this, so they cannot drift.
import { z } from 'zod';
import { CreateLog, DeclareRest, UpdateLog } from './logs';
import {
  AcknowledgeOverrun, CompleteRiskReview, DisciplineDashboard, ReportIncident,
  ReportIncidentResult, SavePlan, SessionView, SubmitNoTrade, SubmitSessionReport, CheckIn,
} from './trading';
import {
  ApproveUpgrade, CancelUpgrade, ConfirmLimitRaise, NotNow, ProgressionView, ScalingState,
  SetMaxDailyLoss, SetMaxDailyLossResult, SetTiers, StartAssessment, StartAssessmentResult,
  StepDown, SubmitAssessmentReview,
} from './scaling';
import {
  EquipTitle, SetGeneralSettings, SetHolidays, SetQuestTargets, SetRestPolicy, SetRules,
  SetSchedule, SetStrengthBaselines, SettingsView,
} from './settings';
import {
  AchievementsView, AnalysisView, LedgerView, MonthlyReportView, RecordTrialAttempt,
  SubmitWeeklyReview, WeeklyChallengesView, WeeklyReviewView, AttributeView,
} from './reviews';
import {
  BoardView, DayHistoryView, MarkSeen, NotificationsView, StatusView, SubscribePush,
} from './status';
import { Attr, LocalDay, Month, Uuid, WeekStart } from './primitives';

export const BASE_PATH = '/api/v1';

/** A command: a POST/PUT/PATCH/DELETE that needs an Idempotency-Key header (ADR-004). */
export interface CommandDef<B extends z.ZodType = z.ZodType, R extends z.ZodType = z.ZodType> {
  method: 'POST' | 'PUT' | 'PATCH' | 'DELETE';
  path: string;
  body: B;
  /** The read model the screen needs back, so no second request is required. */
  returns: R;
}
export interface QueryDef<Q extends z.ZodType = z.ZodType, R extends z.ZodType = z.ZodType> {
  method: 'GET';
  path: string;
  query: Q;
  returns: R;
}

const none = z.object({});
const cmd = <B extends z.ZodType, R extends z.ZodType>(method: CommandDef['method'], path: string, body: B, returns: R): CommandDef<B, R> =>
  ({ method, path, body, returns });
const query = <Q extends z.ZodType, R extends z.ZodType>(path: string, q: Q, returns: R): QueryDef<Q, R> =>
  ({ method: 'GET', path, query: q, returns });

/** Returned by every write, so the screen can repaint without a second request. */
export const Ack = z.object({
  ok: z.literal(true),
  /** True when the command was a replay of an already-processed Idempotency-Key. */
  replayed: z.boolean().default(false),
});

export const QUERIES = {
  status: query('/status', none, StatusView),
  board: query('/days/:date/board', none, BoardView),
  day: query('/days/:date', none, DayHistoryView),
  history: query('/history', z.object({ month: Month }), z.object({ days: z.array(DayHistoryView) })),
  attribute: query('/attributes/:code', none, AttributeView),
  session: query('/trading/sessions/:date', none, SessionView),
  disciplineDashboard: query('/discipline/dashboard', none, DisciplineDashboard),
  scalingProgression: query('/scaling/progression', none, ProgressionView),
  scalingState: query('/scaling/state', none, ScalingState),
  weeklyReview: query('/weekly-reviews/:week', none, WeeklyReviewView),
  weeklyChallenges: query('/weekly-challenges/:week', none, WeeklyChallengesView),
  monthlyReport: query('/reports/monthly/:month', none, MonthlyReportView),
  analysis: query('/analysis', none, AnalysisView),
  achievements: query('/achievements', none, AchievementsView),
  ledger: query('/ledger', z.object({
    from: LocalDay, to: LocalDay,
    currency: z.enum(['HXP', 'AXP']).optional(),
    attribute: Attr.optional(),
  }), LedgerView),
  notifications: query('/notifications', z.object({ unseen: z.stringbool().optional() }), NotificationsView),
  settings: query('/settings', none, SettingsView),
  /** FR-30. The whole account, or one table as CSV with `?table=`. */
  export: query('/export', z.object({ table: z.string().optional() }), z.unknown()),
} as const;

export const COMMANDS = {
  // logging
  createLog: cmd('POST', '/logs', CreateLog, BoardView),
  updateLog: cmd('PATCH', '/logs/:id', UpdateLog, BoardView),
  deleteLog: cmd('DELETE', '/logs/:id', none, BoardView),
  declareRest: cmd('POST', '/days/:date/rest', DeclareRest, BoardView),

  // trading
  savePlan: cmd('POST', '/trading/sessions/:date/plan', SavePlan, SessionView),
  checkIn: cmd('POST', '/trading/sessions/:date/check-in', CheckIn, SessionView),
  submitReport: cmd('POST', '/trading/sessions/:date/report', SubmitSessionReport, SessionView),
  submitNoTrade: cmd('POST', '/trading/sessions/:date/no-trade', SubmitNoTrade, SessionView),
  reportIncident: cmd('POST', '/trading/incidents', ReportIncident, ReportIncidentResult),
  acknowledgeOverrun: cmd('POST', '/trading/risk-overruns/:id/acknowledge', AcknowledgeOverrun, DisciplineDashboard),
  completeRiskReview: cmd('POST', '/trading/risk-reviews', CompleteRiskReview, DisciplineDashboard),

  // scaling and limits
  startAssessment: cmd('POST', '/scaling/assessments', StartAssessment, StartAssessmentResult),
  submitAssessmentReview: cmd('POST', '/scaling/assessments/:id/review', SubmitAssessmentReview, ScalingState),
  approveUpgrade: cmd('POST', '/scaling/approvals', ApproveUpgrade, ScalingState),
  cancelUpgrade: cmd('POST', '/scaling/approvals/:id/cancel', CancelUpgrade, ScalingState),
  stepDown: cmd('POST', '/scaling/step-down', StepDown, ScalingState),
  notNow: cmd('POST', '/scaling/not-now', NotNow, ScalingState),
  setMaxDailyLoss: cmd('PUT', '/limits/max-daily-loss', SetMaxDailyLoss, SetMaxDailyLossResult),
  confirmLimitRaise: cmd('POST', '/limits/max-daily-loss/confirm', ConfirmLimitRaise, ScalingState),

  // reviews and trials
  submitWeeklyReview: cmd('POST', '/weekly-reviews/:week/submit', SubmitWeeklyReview, WeeklyReviewView),
  recordTrialAttempt: cmd('POST', '/trials/attempts', RecordTrialAttempt, AttributeView),

  // settings
  setGeneralSettings: cmd('PUT', '/settings/general', SetGeneralSettings, SettingsView),
  setSchedule: cmd('PUT', '/settings/schedule', SetSchedule, SettingsView),
  setHolidays: cmd('PUT', '/settings/holidays', SetHolidays, SettingsView),
  setQuestTargets: cmd('PUT', '/settings/targets', SetQuestTargets, SettingsView),
  setRules: cmd('PUT', '/settings/rules', SetRules, SettingsView),
  setTiers: cmd('PUT', '/settings/tiers', SetTiers, SettingsView),
  setRestPolicy: cmd('PUT', '/settings/rest', SetRestPolicy, SettingsView),
  setStrengthBaselines: cmd('PUT', '/settings/strength-baselines', SetStrengthBaselines, SettingsView),
  equipTitle: cmd('POST', '/titles/equip', EquipTitle, SettingsView),

  // delivery and data
  markNotificationSeen: cmd('POST', '/notifications/:id/seen', MarkSeen, Ack),
  subscribePush: cmd('POST', '/push-subscriptions', SubscribePush, Ack),
  /** FR-30. The body is a whole export bundle, so it is validated on the server. */
  importRestore: cmd('POST', '/import', z.unknown(), z.object({
    restored: z.record(z.string(), z.int()), total: z.int(),
  })),
} as const;

export type Queries = typeof QUERIES;
export type Commands = typeof COMMANDS;
export type QueryName = keyof Queries;
export type CommandName = keyof Commands;
export type CommandBody<N extends CommandName> = z.infer<Commands[N]['body']>;
export type CommandResult<N extends CommandName> = z.infer<Commands[N]['returns']>;
export type QueryParams<N extends QueryName> = z.infer<Queries[N]['query']>;
export type QueryResult<N extends QueryName> = z.infer<Queries[N]['returns']>;

/** Path parameters a route needs, read straight off its path. */
export const pathParams = (path: string): string[] =>
  [...path.matchAll(/:([A-Za-z]+)/g)].map((m) => m[1] as string);

export const buildPath = (path: string, params: Record<string, string> = {}): string =>
  path.replace(/:([A-Za-z]+)/g, (_, name: string) => {
    const v = params[name];
    if (v === undefined) throw new Error(`missing path parameter ${name} for ${path}`);
    return encodeURIComponent(v);
  });

/** Week keys are always the Monday of a Mon–Sun week. */
export const WeekParam = WeekStart;
export const IdParam = Uuid;
