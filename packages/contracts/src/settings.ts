// Profile and settings. Every change becomes a new version effective from the next day (FR-02),
// so history is never rewritten. Raising the approved Dollar SL is a scaling request (AC-30).
import { z } from 'zod';
import {
  IsoWeekday, LocalDay, Rank, RuleGroup, RuleId, Severity, ShortText, Timezone, WallTime, Cents,
} from './primitives';
import { TierConfigInput } from './scaling';

export const Reminders = z.object({
  plan: WallTime.nullable(),      // 16:30 plan nudge
  window: WallTime.nullable(),    // 17:00 window opens
  checklist: WallTime.nullable(), // 20:15 session report
  nudge: WallTime.nullable(),     // 21:30 unfinished quests
});

export const SetGeneralSettings = z.object({
  displayName: z.string().trim().min(1).max(40).optional(),
  tz: Timezone.optional(),
  resetTime: WallTime.optional(),
  reminders: Reminders.partial().optional(),
  /** Carried here as well so the General panel can save in one request (PRD 6.3). */
  restDaysPerWeek: z.int().min(0).max(2).optional(),
});

export const SetSchedule = z.object({
  weekdays: z.array(IsoWeekday).min(0).max(7),
  windowStart: WallTime,
  windowEnd: WallTime,
}).refine((d) => d.windowStart < d.windowEnd, {
  message: 'the window must close after it opens', path: ['windowEnd'],
});
export type SetSchedule = z.infer<typeof SetSchedule>;

export const SetHolidays = z.object({
  holidays: z.array(z.object({ day: LocalDay, note: ShortText.optional() })).max(60),
});

/** Quest tier thresholds are rows, so a new category needs no schema change (FR-03, NFR-11). */
export const QuestTargets = z.object({
  STR: z.object({
    minMinutes: z.int().min(1).max(600),
    bonusSessions: z.int().min(1).max(10),
    dailyMinuteCap: z.int().min(15).max(600),
    sundayMinMinutes: z.int().min(1).max(600),
    sundayStdMinutes: z.int().min(1).max(600),
    sundayBonusLongMinutes: z.int().min(1).max(600),
  }),
  COM: z.object({
    minReviewedWords: z.int().min(1).max(100),
    stdNewWords: z.int().min(1).max(100),
    stdGrammarExercises: z.int().min(0).max(20),
    stdRewrites: z.int().min(0).max(20),
    bonusNewWords: z.int().min(1).max(100),
    saturdayMinReviewedWords: z.int().min(1).max(200),
    saturdayBonusSentences: z.int().min(1).max(50),
  }),
  INT: z.object({
    minProblems: z.int().min(1).max(50),
    stdProblems: z.int().min(1).max(50),
    bonusProblems: z.int().min(1).max(50),
    bonusRevisions: z.int().min(0).max(50),
    saturdayMinRevisions: z.int().min(1).max(50),
    saturdayStdRevisions: z.int().min(1).max(50),
    saturdayBonusRevisions: z.int().min(1).max(50),
    sundayMinWeakTopic: z.int().min(1).max(50),
    sundayStdWeakTopic: z.int().min(1).max(50),
    sundayBonusWeakTopic: z.int().min(1).max(50),
  }),
  ANA: z.object({
    minMinutes: z.int().min(1).max(600),
    stdQuestions: z.int().min(1).max(500),
    bonusQuestions: z.int().min(1).max(500),
  }),
  DIS: z.object({
    studyMinMinutes: z.int().min(1).max(600),
    studyStdMinutes: z.int().min(1).max(600),
    studyStdTakeaways: z.int().min(1).max(20),
  }),
});
export type QuestTargets = z.infer<typeof QuestTargets>;
export const SetQuestTargets = z.object({ targets: QuestTargets });

/** Rules can be added, edited or retired; past sessions keep the set that applied (PRD 5.3). */
export const RuleInput = z.object({
  id: RuleId,
  severity: Severity,
  group: RuleGroup,
  text: ShortText,
  active: z.boolean().default(true),
  autoChecked: z.boolean().default(false),
  requiresMaxDailyLoss: z.boolean().default(false),
});
export const SetRules = z.object({ rules: z.array(RuleInput).min(1).max(40) });

/** The floating rest day's weekly allowance (PRD 6.3). */
export const SetRestPolicy = z.object({ restDaysPerWeek: z.int().min(0).max(2) });

export const EquipTitle = z.object({ code: z.string().trim().min(1).max(60).nullable() });

export const SetStrengthBaselines = z.object({
  pushups: z.int().min(0).max(1000),
  plankSeconds: z.int().min(0).max(7200),
  squats: z.int().min(0).max(2000),
  run2kmSeconds: z.int().min(1).max(14400),
});
export type SetStrengthBaselines = z.infer<typeof SetStrengthBaselines>;

export const SettingsView = z.object({
  displayName: z.string(),
  equippedTitle: z.object({ code: z.string(), name: z.string() }).nullable(),
  /** Only titles already unlocked can be equipped, so the picker needs the list. */
  availableTitles: z.array(z.object({ code: z.string(), name: z.string() })),
  general: z.object({ version: z.int(), effectiveFromDay: LocalDay, tz: Timezone, resetTime: WallTime, reminders: Reminders }),
  schedule: z.object({ version: z.int(), effectiveFromDay: LocalDay, weekdays: z.array(IsoWeekday), windowStart: WallTime, windowEnd: WallTime }),
  holidays: z.array(z.object({ day: LocalDay, note: z.string().nullable() })),
  targets: z.object({ version: z.int(), effectiveFromDay: LocalDay, targets: QuestTargets }),
  rules: z.object({ version: z.int(), effectiveFromDay: LocalDay, rules: z.array(RuleInput) }),
  risk: z.object({
    tierNo: z.int(),
    approvedDollarSlCents: z.int(),
    maxDailyLossCents: Cents.nullable(),
    tiers: z.array(TierConfigInput),
    /** Raising the approved Dollar SL here returns SCALING_REQUIRED (AC-30). */
    dollarSlEditable: z.literal(false),
  }),
  restDaysPerWeek: z.int(),
  strengthBaselines: SetStrengthBaselines.nullable(),
  /** A pending version takes effect at the next 03:00 and is shown as such. */
  pendingFrom: LocalDay.nullable(),
  disciplineRank: Rank,
});
export type SettingsView = z.infer<typeof SettingsView>;

// Inferred types for every schema the API and the app bind to.
export type Reminders = z.infer<typeof Reminders>;
export type SetGeneralSettings = z.infer<typeof SetGeneralSettings>;
export type SetHolidays = z.infer<typeof SetHolidays>;
export type SetQuestTargets = z.infer<typeof SetQuestTargets>;
export type RuleInput = z.infer<typeof RuleInput>;
export type SetRules = z.infer<typeof SetRules>;
export type SetRestPolicy = z.infer<typeof SetRestPolicy>;
export type EquipTitle = z.infer<typeof EquipTitle>;
