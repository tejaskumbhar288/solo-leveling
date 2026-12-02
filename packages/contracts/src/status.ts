// Status and Quest Board read models (Stage 4 boards 2, 4, 7a, 7b).
// Credited values come from the server only; previews are always labelled pending (D23).
import { z } from 'zod';
import { Attr, DayType, Instant, LocalDay, Rank, Tier, Uuid, WallTime } from './primitives';

export const HunterCap = z.enum(['LEVEL', 'MEDIAN', 'WEAKEST', 'DIS']);

export const StatusView = z.object({
  displayName: z.string(),
  /** Cosmetic only; never earned progression. */
  title: z.string().nullable(),
  level: z.int().positive(),
  xpIntoLevel: z.int().nonnegative(),
  xpForLevel: z.int().positive(),
  totalHunterXp: z.int().nonnegative(),
  hunterRank: Rank,
  /** The Status screen always names the binding cap, e.g. "capped by DIS (D)". */
  cappedBy: HunterCap,
  nextHunterRank: z.object({
    rank: Rank,
    needs: z.array(z.object({ label: z.string(), met: z.boolean() })),
  }).nullable(),
  attributes: z.array(z.object({
    attribute: Attr,
    rank: Rank,
    stat: z.int(),
    axp: z.int(),
    axpToNextRank: z.int().nullable(),
    dormant: z.boolean(),
    note: z.string(),
  })),
  /** Finalized streaks only; today is reported separately as in progress (D23). */
  streaks: z.object({
    hunter: z.int().nonnegative(),
    hunterMultiplierBp: z.int().min(100).max(120),
    discipline: z.int().nonnegative(),
    bestHunter: z.int().nonnegative(),
  }),
  today: z.object({
    day: LocalDay,
    dayType: DayType,
    questsAtMinOrBetter: z.int().min(0).max(5),
    questCount: z.int().min(0).max(5),
    inProgress: z.literal(true),
  }),
  trading: z.object({
    isTradingDay: z.boolean(),
    windowStart: WallTime,
    windowEnd: WallTime,
    opensInSeconds: z.int().nullable(),
    closesInSeconds: z.int().nullable(),
    planSaved: z.boolean(),
    reportSubmitted: z.boolean(),
    approvedDollarSlCents: z.int().positive(),
  }),
  analysis: z.object({ findings: z.int(), awaitingData: z.int(), headline: z.string().nullable() }),
  serverTime: Instant,
});
export type StatusView = z.infer<typeof StatusView>;

export const TierRowView = z.object({
  tier: z.union([z.literal(1), z.literal(2), z.literal(3)]),
  label: z.enum(['MIN', 'STD', 'BONUS']),
  baseXp: z.int().positive(),
  requirement: z.string(),
  /** e.g. "2/5", "48m", "✓" — exactly what the Quest Board shows. */
  progress: z.string(),
  met: z.boolean(),
});

export const QuestView = z.object({
  attribute: Attr,
  title: z.string(),
  subtitle: z.string(),
  /** 0–3, computed from the logs; never ticked by hand. */
  tier: Tier,
  badge: z.string(),
  tiers: z.array(TierRowView).length(3),
  action: z.object({ label: z.string(), sheet: z.string() }),
});
export type QuestView = z.infer<typeof QuestView>;

export const BoardView = z.object({
  day: LocalDay,
  dayType: DayType,
  heading: z.string(),
  /** Base Hunter XP so far, pending until the day finalizes. */
  pending: z.object({
    baseXp: z.int().nonnegative(),
    clearBonus: z.int().nonnegative(),
    /** The multiplier of the LAST FINALIZED streak, shown for information (D23). */
    multiplierBp: z.int().min(100).max(120),
    projectedTotal: z.int().nonnegative(),
    atMinOrBetter: z.int().min(0).max(5),
    questCount: z.int().min(0).max(5),
  }),
  quests: z.array(QuestView),
  /** The special Sunday quest, when the day carries one. */
  weeklyReviewAvailable: z.boolean(),
  rest: z.object({
    isRestDay: z.boolean(),
    remainingThisWeek: z.int().min(0),
    /** Declarable only before any log that day (PRD 6.3). */
    declarable: z.boolean(),
  }),
  banners: z.array(z.object({
    kind: z.enum(['arise', 'return', 'dormant', 'non_trading', 'risk_review', 'finalized']),
    title: z.string(),
    body: z.string(),
  })),
  editableUntil: Instant,
  finalized: z.boolean(),
});
export type BoardView = z.infer<typeof BoardView>;

export const DayHistoryView = z.object({
  day: LocalDay,
  dayType: DayType,
  finalized: z.boolean(),
  tiers: z.partialRecord(Attr, Tier),
  creditedHunterXp: z.int().nonnegative(),
  creditedAxp: z.partialRecord(Attr, z.int()),
  breakdown: z.object({ base: z.int(), clear: z.int(), multiplierBp: z.int(), total: z.int() }).nullable(),
  sessionOutcome: z.string().nullable(),
  /** The current status after any recalculation, beside the status as first recorded (D29). */
  originalSessionOutcome: z.string().nullable(),
});

/**
 * Every kind the server can store. `revived` and `step_down_recommended` are engine
 * SystemEvents that finalization writes straight to the feed, so leaving them out
 * made the whole feed fail to parse the first time an attribute came back.
 */
export const NotificationKind = z.enum([
  'quest_complete', 'day_finalized', 'level_up', 'rank_up', 'achievement',
  'raid_clear', 'violation', 'risk_overrun', 'tier_reverted', 'tier_activated',
  'eligibility', 'arise_available', 'dormant', 'revived', 'step_down_recommended',
  'trial_available', 'review_amended',
]);

export const NotificationView = z.object({
  id: Uuid,
  kind: NotificationKind,
  payload: z.record(z.string(), z.unknown()),
  /** The risk-overrun window needs "Acknowledge · close trading today" before it closes. */
  requiresAck: z.boolean(),
  createdAt: Instant,
  seenAt: Instant.nullable(),
});
export const NotificationsView = z.object({ notifications: z.array(NotificationView) });
export type NotificationView = z.infer<typeof NotificationView>;

export const MarkSeen = z.object({});
export const SubscribePush = z.object({
  endpoint: z.url(),
  keys: z.object({ p256dh: z.string().min(1), auth: z.string().min(1) }),
});

// Inferred types for every schema the API and the app bind to.
export type TierRowView = z.infer<typeof TierRowView>;
export type MarkSeen = z.infer<typeof MarkSeen>;
export type SubscribePush = z.infer<typeof SubscribePush>;
export type DayHistoryView = z.infer<typeof DayHistoryView>;
