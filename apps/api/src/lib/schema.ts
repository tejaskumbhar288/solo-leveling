// Kysely types for the tables in supabase/migrations. Hand-written rather than generated,
// so the compiler catches a drift against the migration during review.
import type { ColumnType, Generated } from 'kysely';

type Json = unknown;
type Ts = ColumnType<Date, Date | string, Date | string>;
/** A timestamp the database defaults, so it is optional on insert but a Date on select.
 *  Wrapping Ts in Generated<> loses the select type, which hides it behind the raw
 *  ColumnType and makes `.toISOString()` fail to compile. */
type GenTs = ColumnType<Date, Date | string | undefined, Date | string>;
/** A local calendar day, 'YYYY-MM-DD'. Read as a string so no timezone can shift it. */
type Day = ColumnType<string, string, string>;

export interface UsersTable {
  id: string;
  display_name: Generated<string>;
  /** Cosmetic only, and a DB trigger refuses a title whose achievement is not unlocked. */
  equipped_title: string | null;
  onboarded_at: Ts | null;
  created_at: GenTs;
}

export interface SettingsVersionsTable {
  user_id: string;
  version: number;
  effective_from_day: Day;
  tz: Generated<string>;
  reset_time: Generated<string>;
  reminders: Generated<Json>;
  rest_days_per_week: Generated<number>;
  created_at: GenTs;
}

export interface TradingScheduleVersionsTable {
  user_id: string;
  version: number;
  effective_from_day: Day;
  weekdays: Generated<number[]>;
  window_start: Generated<string>;
  window_end: Generated<string>;
  created_at: GenTs;
}

export interface MarketHolidaysTable { user_id: string; day: Day; note: string | null }

export interface QuestTargetVersionsTable {
  user_id: string; version: number; effective_from_day: Day; targets: Json; created_at: GenTs;
}

export interface RuleSetVersionsTable {
  user_id: string; version: number; effective_from_day: Day; rules: Json; created_at: GenTs;
}

export interface DollarSlTiersTable {
  user_id: string; version: number; tier_no: number;
  dollar_sl_cents: string | null; max_daily_loss_cents: string | null;
  required_rank: string; consistency_sessions: number;
}

export interface RiskProfileVersionsTable {
  id: Generated<string>;
  user_id: string;
  approved_dollar_sl_cents: string;
  max_daily_loss_cents: string | null;
  tier_no: number;
  effective_at: Ts;
  source: string;
  source_id: string | null;
  created_at: GenTs;
}

export interface LimitChangeRequestsTable {
  id: Generated<string>; user_id: string; requested_cents: string; review_answers: Json;
  requested_at: Ts; cooling_ends_at: Ts; confirmed_at: Ts | null; status: Generated<string>;
}

export interface DaysTable {
  user_id: string;
  day: Day;
  day_type: string;
  is_rest: Generated<boolean>;
  tz: string;
  settings_version: number;
  schedule_version: number;
  targets_version: number;
  rule_set_version: number;
  status: Generated<string>;
  grace_ends_at: Ts;
  finalized_at: Ts | null;
}

export interface ActivityLogsTable {
  id: string; user_id: string; day: Day; category: string; kind: string; data: Json;
  occurred_at: Ts; client_updated_at: Ts; deleted_at: Ts | null; created_at: GenTs;
}

export interface ActivityLogRevisionsTable {
  id: Generated<number>; log_id: string; user_id: string; before: Json;
  command_id: string | null; changed_at: GenTs;
}

export interface VocabWordsTable {
  id: string; user_id: string; word: string; meaning: string; usage: string;
  added_day: Day; leitner_box: Generated<number>; next_review_day: Day;
}

export interface StrengthBaselinesTable {
  user_id: string; pushups: number; plank_seconds: number; squats: number;
  run_2km_seconds: number; recorded_at: GenTs;
}

export interface TradingSessionsTable {
  id: Generated<string>; user_id: string; day: Day;
  plan: Json | null; plan_saved_at: Ts | null; check_in_at: Ts | null;
  report_submitted_at: Ts | null; answers: Json | null; journal: string | null;
  no_trade: Json | null; risk_control_bypass: Generated<boolean>;
}

export interface TradeEntriesTable {
  id: string; user_id: string; session_id: string; entry_at: Ts;
  planned_dollar_sl_cents: string; actual_loss_cents: string | null;
  exit_type: string; pnl_cents: string | null; entered_after_overrun: Generated<boolean>;
}

export interface TradingIncidentsTable {
  id: Generated<string>; user_id: string; day: Day; occurred_at: Ts;
  reported_at: GenTs; kind: string; rules_broken: Generated<string[]>; note: string | null;
}

export interface RiskOverrunsTable {
  id: Generated<string>; user_id: string; session_id: string; day: Day;
  amount_over_cents: string; slippage_contributed: boolean; reason: string | null;
  detected_at: GenTs; acknowledged_at: Ts | null;
  review_completed_at: Ts | null; review_answers: Json | null;
}

export interface WeeklyReviewsTable {
  id: Generated<string>; user_id: string; week_start: Day; auto_snapshot: Json;
  mistake_tags: Generated<string[]>; learnings: string | null; focus: string | null;
  focus_grade: string | null; rule_change: string | null; submitted_at: Ts | null;
}

export interface TrialAttemptsTable {
  id: Generated<string>; user_id: string; attribute: string; target_rank: string;
  passed: boolean; details: Json | null; attempted_at: GenTs;
}

export interface LedgerEntriesTable {
  id: Generated<string>; user_id: string; currency: string; attribute: string | null;
  amount: number; day: Day; source_type: string; source_id: string | null;
  rule_ref: string; engine_version: string; meta: Json | null;
  idempotency_key: string; created_at: GenTs;
}

export interface TierChangesTable {
  id: Generated<string>; user_id: string; from_tier: number; to_tier: number; type: string;
  approved_at: Ts | null; cooling_ends_at: Ts | null; effective_at: Ts | null;
  cause_incident_id: string | null; confirm_token_id: string | null; created_at: GenTs;
}

export interface ScalingAssessmentsTable {
  id: Generated<string>; user_id: string; tier_no: number; run_snapshot: Json; checks: Json;
  review_answers: Json | null; result: string; created_at: GenTs;
}

export interface AchievementUnlocksTable {
  user_id: string; code: string; unlocked_day: Day;
  ledger_entry_id: string | null; created_at: GenTs;
}

export interface AchievementStatusEventsTable {
  id: Generated<number>; user_id: string; code: string; status: string;
  at: GenTs; cause_id: string | null;
}

export interface RankEventsTable {
  id: Generated<number>; user_id: string; attribute: string;
  from_rank: string; to_rank: string; day: Day; at: GenTs;
}

export interface WeeklyReviewAmendmentsTable {
  id: Generated<number>; user_id: string; review_id: string; amended_at: GenTs;
  cause_incident_id: string | null; before: Json; after: Json;
}

export interface ReportSnapshotsTable {
  id: Generated<string>; user_id: string; kind: string; period: string; version: number;
  data: Json; supersedes_id: string | null; created_at: GenTs;
}

export interface RecalcRunsTable {
  id: Generated<string>; user_id: string; trigger: string; from_day: Day;
  diff: Json | null; started_at: GenTs; finished_at: Ts | null;
}

export interface AuditLogTable {
  id: Generated<number>; user_id: string; actor: string; action: string;
  entity: string; entity_id: string | null; before: Json | null; after: Json | null;
  command_id: string | null; at: GenTs;
}

export interface CommandLogTable {
  user_id: string; idempotency_key: string; endpoint: string;
  response: Json; processed_at: GenTs;
}

export interface ProgressStateTable {
  user_id: string; snapshot: Json; last_finalized_day: Day | null;
  engine_version: string; updated_at: GenTs;
}

export interface DayResultsTable {
  user_id: string; day: Day; result: Json; status_version: Generated<number>;
}

export interface NotificationsTable {
  id: Generated<string>; user_id: string; kind: string; payload: Json;
  requires_ack: Generated<boolean>; created_at: GenTs; seen_at: Ts | null;
}

export interface PushSubscriptionsTable {
  id: Generated<string>; user_id: string; endpoint: string; keys: Json; created_at: GenTs;
}

export interface JobRunsTable {
  job: string; key: string; user_id: string | null; status: string;
  started_at: GenTs; finished_at: Ts | null; error: string | null;
}

export interface AllowedEmailsTable { email: string; note: string | null; added_at: GenTs }

export interface Database {
  users: UsersTable;
  settings_versions: SettingsVersionsTable;
  trading_schedule_versions: TradingScheduleVersionsTable;
  market_holidays: MarketHolidaysTable;
  quest_target_versions: QuestTargetVersionsTable;
  rule_set_versions: RuleSetVersionsTable;
  dollar_sl_tiers: DollarSlTiersTable;
  risk_profile_versions: RiskProfileVersionsTable;
  limit_change_requests: LimitChangeRequestsTable;
  days: DaysTable;
  activity_logs: ActivityLogsTable;
  activity_log_revisions: ActivityLogRevisionsTable;
  vocab_words: VocabWordsTable;
  strength_baselines: StrengthBaselinesTable;
  trading_sessions: TradingSessionsTable;
  trade_entries: TradeEntriesTable;
  trading_incidents: TradingIncidentsTable;
  risk_overruns: RiskOverrunsTable;
  weekly_reviews: WeeklyReviewsTable;
  trial_attempts: TrialAttemptsTable;
  ledger_entries: LedgerEntriesTable;
  tier_changes: TierChangesTable;
  scaling_assessments: ScalingAssessmentsTable;
  achievement_unlocks: AchievementUnlocksTable;
  achievement_status_events: AchievementStatusEventsTable;
  rank_events: RankEventsTable;
  weekly_review_amendments: WeeklyReviewAmendmentsTable;
  report_snapshots: ReportSnapshotsTable;
  recalc_runs: RecalcRunsTable;
  audit_log: AuditLogTable;
  command_log: CommandLogTable;
  progress_state: ProgressStateTable;
  day_results: DayResultsTable;
  notifications: NotificationsTable;
  push_subscriptions: PushSubscriptionsTable;
  job_runs: JobRunsTable;
  allowed_emails: AllowedEmailsTable;
}
