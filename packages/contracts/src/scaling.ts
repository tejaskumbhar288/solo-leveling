// Dollar SL scaling and risk limits (PRD 5.7, 5.9, D15–D17, D27, D28, D30).
// Scaling safety rule 1: a tier change earns 0 Hunter XP, 0 AXP and no achievement or title.
import { z } from 'zod';
import { Cents, Instant, LocalDay, LongText, PositiveCents, Rank, ShortText, Uuid } from './primitives';

export const TierNo = z.int().min(1).max(5);

/** PUT /settings/tiers — each tier's Dollar SL must be higher than the tier below. */
export const TierConfigInput = z.object({
  tierNo: TierNo,
  dollarSlCents: PositiveCents.nullable(),
  maxDailyLossCents: PositiveCents.nullable(),
  requiredRank: Rank,
  consistencySessions: z.int().min(0).max(500),
});
export const SetTiers = z.object({ tiers: z.array(TierConfigInput).min(1).max(5) })
  .refine((d) => {
    const sorted = [...d.tiers].sort((a, b) => a.tierNo - b.tierNo);
    let prev = -1;
    for (const t of sorted) {
      if (t.dollarSlCents == null) continue;
      if (t.dollarSlCents <= prev) return false;
      prev = t.dollarSlCents;
    }
    return true;
  }, { message: "each tier's Dollar SL must be higher than the tier below", path: ['tiers'] });
export type SetTiers = z.infer<typeof SetTiers>;

/** POST /scaling/assessments — allowed only when the rank and max daily loss checks pass. */
export const StartAssessment = z.object({ tierNo: TierNo });

/**
 * POST /scaling/assessments/:id/review — the three deliberate-review prompts (PRD 5.7).
 * Self-attested; P&L is shown for review only and is never a gate.
 */
export const SubmitAssessmentReview = z.object({
  canAcceptLosses: z.boolean(),
  executionChanges: LongText,
  stepDownTrigger: LongText,
}).refine((d) => d.canAcceptLosses, {
  message: 'the assessment cannot pass while the losses are unacceptable', path: ['canAcceptLosses'],
});
export type SubmitAssessmentReview = z.infer<typeof SubmitAssessmentReview>;

/**
 * POST /scaling/approvals — one explicit approval on the full-screen summary, then exactly
 * 24 h of cooling-off, then activation at the first 03:00 after it (FR-40).
 */
export const ApproveUpgrade = z.object({
  tierNo: TierNo,
  /** Issued with the full-screen summary, so an accidental POST cannot raise the Dollar SL. */
  confirmToken: Uuid,
  acknowledgedDollarSlCents: PositiveCents,
  acknowledgedMaxDailyLossCents: PositiveCents,
});
export type ApproveUpgrade = z.infer<typeof ApproveUpgrade>;

export const CancelUpgrade = z.object({ reason: ShortText.optional() });
/** POST /scaling/step-down — immediate, needs no assessment, is never penalised. */
export const StepDown = z.object({ reason: ShortText.optional() });
/** POST /scaling/not-now — dismisses the single eligibility notice; no nagging follows. */
export const NotNow = z.object({});

/**
 * PUT /limits/max-daily-loss. Setting it the first time or lowering it is immediate.
 * Raising it needs a review, 24 h of cooling-off and explicit confirmation (FR-47),
 * but not a full Scaling Assessment.
 */
export const SetMaxDailyLoss = z.object({
  cents: PositiveCents,
  review: z.object({
    whyRaising: LongText,
    whatChanges: LongText,
  }).optional(),
});
export type SetMaxDailyLoss = z.infer<typeof SetMaxDailyLoss>;

export const ConfirmLimitRaise = z.object({ requestId: Uuid, confirmToken: Uuid });

// ---------- read models ----------

export const ScalingPhase = z.enum(['stable', 'cooling', 'probation']);

export const EligibilityView = z.object({
  tierNo: TierNo.nullable(),
  eligible: z.boolean(),
  run: z.int().nonnegative(),
  requiredRun: z.int().nonnegative(),
  runStartedOn: LocalDay.nullable(),
  /** Each failed check in the calm wording of the Scaling board. */
  failed: z.array(z.string()),
  /** True while a shortened 10-session re-entry window is open (D28). */
  reentry: z.object({ tierNo: TierNo, until: LocalDay }).nullable(),
});
export type EligibilityView = z.infer<typeof EligibilityView>;

export const ScalingState = z.object({
  currentTier: TierNo,
  approvedDollarSlCents: PositiveCents,
  maxDailyLossCents: Cents.nullable(),
  disciplineRank: Rank,
  phase: ScalingPhase,
  eligibility: EligibilityView,
  pending: z.object({
    toTier: TierNo,
    approvedAt: Instant,
    coolingEndsAt: Instant,
    effectiveAt: Instant,
    cancellable: z.boolean(),
  }).nullable(),
  probation: z.object({ count: z.int().min(0), of: z.literal(10), stepDownRecommended: z.boolean() }).nullable(),
  /** One notice per eligibility period, then nothing (scaling safety rule 5). */
  noticeShown: z.boolean(),
  /** Plain-dollar consequences of the next tier, for the deliberate review. */
  preview: z.object({
    tierNo: TierNo,
    dollarSlCents: PositiveCents,
    maxDailyLossCents: PositiveCents,
    threeStopOutsCents: PositiveCents,
    oneMaxLossDayCents: PositiveCents,
  }).nullable(),
  tiers: z.array(TierConfigInput),
});
export type ScalingState = z.infer<typeof ScalingState>;

export const TierChangeView = z.object({
  id: Uuid,
  fromTier: TierNo,
  toTier: TierNo,
  type: z.enum(['approve', 'activate', 'cancel', 'step_down', 'system_revert',
    'limit_raise', 'limit_lower', 'limit_first_set']),
  at: Instant,
  /** A System revert names the incident that invalidated eligibility (D30). */
  causeIncidentId: Uuid.nullable(),
  /** A System revert is not a violation and opens no 60-day re-entry window. */
  note: z.string().nullable(),
});

export const ProgressionView = z.object({
  state: ScalingState,
  history: z.array(TierChangeView),
  /** The rank ladder with what each rank makes available, never what it expects. */
  ladder: z.array(z.object({
    rank: Rank,
    stage: z.string(),
    meaning: z.string(),
    reached: z.boolean(),
  })),
});
export type ProgressionView = z.infer<typeof ProgressionView>;

// Inferred types for every schema the API and the app bind to.
export type TierConfigInput = z.infer<typeof TierConfigInput>;
export type StartAssessment = z.infer<typeof StartAssessment>;
export type CancelUpgrade = z.infer<typeof CancelUpgrade>;
export type StepDown = z.infer<typeof StepDown>;
export type NotNow = z.infer<typeof NotNow>;
export type ConfirmLimitRaise = z.infer<typeof ConfirmLimitRaise>;

/**
 * Three endpoints answer with a read model PLUS the id of what they just created. The
 * client validates every response against its contract and STRIPS anything undeclared,
 * so a field the screen needs has to be declared here or it silently disappears.
 */
export const StartAssessmentResult = ScalingState.extend({ assessmentId: Uuid });
export type StartAssessmentResult = z.infer<typeof StartAssessmentResult>;

export const SetMaxDailyLossResult = ScalingState.extend({
  /** False when the raise went into its 24-hour cooling-off instead of applying. */
  immediate: z.boolean(),
  requestId: Uuid.optional(),
});
export type SetMaxDailyLossResult = z.infer<typeof SetMaxDailyLossResult>;
