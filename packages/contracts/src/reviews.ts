// Weekly Hunter Review (PRD 5.6), weekly challenges (7.1), Reassessment Trials (4.3),
// reports and System Analysis (section 9).
import { z } from 'zod';
import {
  Attr, Cents, Instant, LocalDay, LongText, Month, Rank,
  ShortText, Tier, Uuid, WeekStart,
} from './primitives';

export const MistakeTag = z.enum([
  'fomo', 'early_entry', 'late_entry', 'moved_stop', 'overtrading', 'revenge', 'ignored_plan', 'hesitation',
]);
/** Custom tags are allowed beside the eight defaults (PRD 5.6 item 6). */
export const MistakeTagInput = z.union([MistakeTag, z.string().trim().min(1).max(40)]);
export const FocusGrade = z.enum(['achieved', 'partly', 'missed']);

/**
 * POST /weekly-reviews/:week/submit — one review per trading week. Editing it later
 * never pays again, and it never changes the Discipline streak.
 */
export const SubmitWeeklyReview = z.object({
  /** Item 1–5 are filled by the System; the user acknowledges the summary. */
  acknowledged: z.boolean(),
  mistakeTags: z.array(MistakeTagInput).max(20).default([]),
  learnings: LongText.optional(),
  /** Item 8: one improvement, pinned to the dashboard all week and graded next Sunday. */
  focus: ShortText.optional(),
  /** Bonus: grade last week's focus and record one rule or process change. */
  lastFocusGrade: FocusGrade.optional(),
  ruleChange: ShortText.optional(),
});
export type SubmitWeeklyReview = z.infer<typeof SubmitWeeklyReview>;

export const PatternKind = z.enum([
  'recurring_mistake', 'most_broken_rule', 'day_of_week_cluster',
  'window_timing', 'after_stop_out', 'focus_follow_through',
]);

export const PatternView = z.object({
  kind: PatternKind,
  title: z.string(),
  detail: z.string(),
  /** A pattern is shown only when its evidence threshold is met (PRD 5.6). */
  sample: z.string(),
});

export const WeeklyReviewView = z.object({
  weekStart: WeekStart,
  weekEnd: LocalDay,
  /** Items 1–5, all auto. */
  auto: z.object({
    sessionsVerified: z.int().nonnegative(),
    sessionsEligible: z.int().nonnegative(),
    followedEveryRule: z.int().nonnegative(),
    revengeTrades: z.int().nonnegative(),
    outsideWindowOrSchedule: z.int().nonnegative(),
    risk: z.object({
      tradesWithinDollarSl: z.int().nonnegative(),
      tradesTotal: z.int().nonnegative(),
      stopsWidened: z.int().nonnegative(),
      dailyLossVsLimit: z.string().nullable(),
      slippageCents: Cents,
      overruns: z.int().nonnegative(),
    }),
    adherencePercent: z.int().min(0).max(100).nullable(),
  }),
  patterns: z.array(PatternView),
  lastFocus: z.object({ text: z.string(), grade: FocusGrade.nullable() }).nullable(),
  submitted: SubmitWeeklyReview.nullable(),
  submittedAt: Instant.nullable(),
  tier: Tier,
  /** An incident reported later reopens the review as amended: original time kept, no extra XP (D25, D31). */
  amendments: z.array(z.object({
    at: Instant, causeIncidentId: Uuid.nullable(), summary: z.string(),
  })),
  xp: z.object({ min: z.literal(15), std: z.literal(35), bonus: z.literal(45) }),
  axp: z.object({ min: z.literal(10), std: z.literal(20), bonus: z.literal(25) }),
});
export type WeeklyReviewView = z.infer<typeof WeeklyReviewView>;

// ---------- weekly challenges (7.1) ----------
export const ChallengeCode = z.enum([
  'unbroken_blade', 'iron_week', 'lexicon_hunt', 'dungeon_sweep', 'mind_gate',
]);
export const ChallengeView = z.object({
  code: ChallengeCode,
  attribute: Attr,
  name: z.string(),
  target: z.string(),
  progress: z.int().nonnegative(),
  goal: z.int().positive(),
  /** Quality bars rise by 5 percentage points per attribute rank above D. */
  /** `required` is the bar for this rank; `base` is the D-Rank bar it rose from (7.1). */
  qualityBar: z.object({
    label: z.string(),
    value: z.number().nullable(),
    required: z.number(),
    base: z.number(),
    met: z.boolean(),
  }).nullable(),
  complete: z.boolean(),
  xp: z.literal(75),
});
export const WeeklyChallengesView = z.object({
  weekStart: WeekStart,
  challenges: z.array(ChallengeView),
  raidClear: z.object({ complete: z.boolean(), xp: z.literal(100) }),
  /** Settled when Sunday finalizes; pending until then (D23). */
  settled: z.boolean(),
  maxXp: z.literal(475),
});
export type WeeklyChallengesView = z.infer<typeof WeeklyChallengesView>;

// ---------- Reassessment Trials (4.3) ----------
/** POST /trials/:id/attempts — a failed trial costs nothing and can be retried after 7 days. */
export const RecordTrialAttempt = z.object({
  attribute: Attr,
  targetRank: Rank,
  passed: z.boolean(),
  details: z.record(z.string(), z.union([z.string(), z.number(), z.boolean()])).optional(),
});
export type RecordTrialAttempt = z.infer<typeof RecordTrialAttempt>;

export const TrialView = z.object({
  attribute: Attr,
  targetRank: Rank,
  description: z.string(),
  available: z.boolean(),
  /** Set while the 7-day retry cooldown is running. */
  retryAfter: LocalDay.nullable(),
  attempts: z.array(z.object({ at: Instant, passed: z.boolean() })),
  passed: z.boolean(),
  /** The Reassessment Gate quest is worth 100 Hunter XP on a pass. */
  xpOnPass: z.literal(100),
});

export const GateCheckView = z.object({
  id: z.string(),
  label: z.string(),
  current: z.number(),
  required: z.number(),
  unit: z.enum(['count', 'percent', 'weeks']),
  met: z.boolean(),
});

export const AttributeView = z.object({
  attribute: Attr,
  domain: z.string(),
  stat: z.int(),
  axp: z.int(),
  rank: Rank,
  nextRank: Rank.nullable(),
  locks: z.object({
    axp: z.object({ current: z.int(), required: z.int(), met: z.boolean() }),
    gates: z.array(GateCheckView),
    trial: TrialView.nullable(),
  }),
  /** A 30-day AXP trend for the Attributes board. */
  trend: z.array(z.object({ day: LocalDay, axp: z.int() })),
  /** 0 AXP for 4 consecutive active days (PRD 6.7); revival pays +15 Hunter XP. */
  dormant: z.boolean(),
  streak: z.int().nonnegative(),
});
export type AttributeView = z.infer<typeof AttributeView>;

// ---------- reports and System Analysis ----------
/**
 * The five the engine actually produces. The first three were all this declared, so a
 * trend that improved or declined — the two the whole section-9 trend machinery exists to
 * report — would have failed validation on its way to the screen.
 */
export const FindingStatus = z.enum([
  'improving', 'declining', 'needs_attention', 'record', 'insufficient_data',
]);
export const AnalysisFinding = z.object({
  id: z.string(),
  attribute: z.string(),
  title: z.string(),
  evidence: z.string(),
  status: FindingStatus,
  sample: z.string(),
  period: z.string(),
  minimum: z.string(),
  /** Suggested quests are optional and never change XP, AXP, streaks or ranks. */
  suggestion: z.string().nullable(),
});
export const AnalysisView = z.object({
  updatedAt: Instant,
  historySince: LocalDay,
  needsAttention: z.int().nonnegative(),
  insufficientData: z.int().nonnegative(),
  findings: z.array(AnalysisFinding),
});
export type AnalysisView = z.infer<typeof AnalysisView>;

export const MonthlyReportView = z.object({
  month: Month,
  version: z.int(),
  hunterXp: z.int(),
  levelFrom: z.int(),
  levelTo: z.int(),
  bestStreak: z.int(),
  raidClears: z.int(),
  axpByAttribute: z.record(Attr, z.int()),
  standardCompletion: z.array(z.object({
    attribute: Attr, standardOrBetter: z.int(), opportunities: z.int(),
  })),
  /** D26: callouts need the Standard completion rate over at least 8 opportunities. */
  mostImproved: z.object({ attribute: Attr, percentPoints: z.int() }).nullable(),
  mostNeglected: z.object({ attribute: Attr, percent: z.int(), of: z.int() }).nullable(),
  /** Each callout has its own note: one can be reportable while the other is not. */
  mostImprovedNote: z.string().nullable(),
  mostNeglectedNote: z.string().nullable(),
});
export type MonthlyReportView = z.infer<typeof MonthlyReportView>;

export const AchievementStatus = z.enum(['valid', 'historically_invalidated', 'restored']);
export const AchievementView = z.object({
  code: z.string(),
  name: z.string(),
  tier: z.enum(['Common', 'Rare', 'Epic']),
  condition: z.string(),
  title: z.string().nullable(),
  unlockedOn: LocalDay.nullable(),
  /** Hunter XP is never taken back, whatever the status becomes (D29, D34). */
  xp: z.int(),
  status: AchievementStatus.nullable(),
  statusHistory: z.array(z.object({ status: AchievementStatus, at: Instant, cause: z.string().nullable() })),
  progress: z.object({ current: z.int(), required: z.int() }).nullable(),
});
export const AchievementsView = z.object({
  unlocked: z.int().nonnegative(),
  total: z.int().positive(),
  equippedTitle: z.string().nullable(),
  achievements: z.array(AchievementView),
});
export type AchievementsView = z.infer<typeof AchievementsView>;

export const LedgerEntryView = z.object({
  id: Uuid,
  day: LocalDay,
  currency: z.enum(['HXP', 'AXP']),
  attribute: Attr.nullable(),
  amount: z.int().positive(),
  sourceType: z.enum(['daily_quests', 'weekly_challenge', 'raid_clear', 'achievement',
    'trial', 'return', 'revival', 'correction']),
  ruleRef: z.string(),
  meta: z.unknown().nullable(),
  createdAt: Instant,
});
/** AC-39: the breakdown behind any total. */
export const LedgerView = z.object({
  from: LocalDay, to: LocalDay,
  entries: z.array(LedgerEntryView),
  totals: z.object({ hxp: z.int(), axp: z.record(Attr, z.int()) }),
});
export type LedgerView = z.infer<typeof LedgerView>;

// Inferred types for every schema the API and the app bind to.
export type ChallengeView = z.infer<typeof ChallengeView>;
export type PatternView = z.infer<typeof PatternView>;
export type TrialView = z.infer<typeof TrialView>;
export type GateCheckView = z.infer<typeof GateCheckView>;
export type AnalysisFinding = z.infer<typeof AnalysisFinding>;
export type AchievementView = z.infer<typeof AchievementView>;
export type MistakeTag = z.infer<typeof MistakeTag>;
export type FocusGrade = z.infer<typeof FocusGrade>;
export type PatternKind = z.infer<typeof PatternKind>;
export type ChallengeCode = z.infer<typeof ChallengeCode>;
export type FindingStatus = z.infer<typeof FindingStatus>;
export type AchievementStatus = z.infer<typeof AchievementStatus>;
export type LedgerEntryView = z.infer<typeof LedgerEntryView>;
