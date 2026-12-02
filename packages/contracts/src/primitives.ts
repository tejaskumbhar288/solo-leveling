// Shared primitives. One schema for the app and the API, so they cannot drift (Stage 5 section 4).
import { z } from 'zod';

/**
 * A local calendar day after the 03:00 reset: 'YYYY-MM-DD'.
 * Deliberately NOT branded: the engine works in plain 'YYYY-MM-DD' strings, and a brand
 * here would mean a cast at every engine boundary, which is where mistakes hide.
 */
export const LocalDay = z.iso.date();
export type LocalDay = z.infer<typeof LocalDay>;

/** An absolute instant, ISO 8601 UTC. */
export const Instant = z.iso.datetime({ offset: true });
export type Instant = z.infer<typeof Instant>;

export const Uuid = z.uuid();
export const IdempotencyKey = z.uuid();

/** Money is always integer cents (ADR-006). */
export const Cents = z.int().nonnegative();
export const PositiveCents = z.int().positive();
/** P&L alone may be negative; it never enters a check (PRD 1, design principle 1). */
export const SignedCents = z.int();

export const Attr = z.enum(['STR', 'COM', 'INT', 'ANA', 'DIS']);
export type Attr = z.infer<typeof Attr>;
export const NonDisAttr = z.enum(['STR', 'COM', 'INT', 'ANA']);
export const Rank = z.enum(['E', 'D', 'C', 'B', 'A', 'S']);
export type Rank = z.infer<typeof Rank>;

/** 0 = not reached, 1 = Minimum, 2 = Standard, 3 = Bonus. */
export const Tier = z.union([z.literal(0), z.literal(1), z.literal(2), z.literal(3)]);
export type Tier = z.infer<typeof Tier>;

export const DayType = z.enum(['trading', 'saturday', 'sunday', 'holiday', 'rest']);
export const SessionStatus = z.enum(['disciplined', 'violation', 'unverified']);
export const SessionOutcome = z.enum(['clean', 'abstention', 'minor', 'violation', 'unverified']);

/** The eleven rules PRD 5.3 ships with. The set is not closed: rules can be added. */
export const DEFAULT_RULE_IDS = ['R1', 'R2', 'R3a', 'R3b', 'R3c', 'R4', 'R5', 'R6', 'R7', 'R8', 'J'] as const;
/**
 * A rule id. PRD 5.3 lets rules be added, edited or retired, so this cannot be a closed
 * enum — it is a shape check. Which ids actually exist is the day's rule-set version, and
 * the API refuses an answer naming a rule that set does not contain: that is what keeps a
 * typo from reading as "rule followed", and it is a stronger check than an enum, because
 * it is the set the Hunter actually answered.
 */
export const RuleId = z.string().trim().regex(/^[A-Z][A-Za-z0-9_]{0,11}$/,
  'a rule id starts with a capital letter, e.g. R1, R3a or J');
export type RuleId = z.infer<typeof RuleId>;
export const Severity = z.enum(['major', 'minor']);
export const RuleGroup = z.enum(['schedule', 'strategy', 'risk', 'behaviour', 'journal']);

export const Intensity = z.enum(['light', 'moderate', 'hard']);
export const Difficulty = z.enum(['E', 'M', 'H']);
export const Independence = z.enum(['independent', 'hint', 'solution']);
export const AptitudeArea = z.enum(['quant', 'logical', 'patterns', 'verbal', 'puzzles', 'critical']);
export const AptitudeLevel = z.union([z.literal(1), z.literal(2), z.literal(3)]);

/** 'HH:MM' on a 24-hour clock. */
export const WallTime = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'expected HH:MM');
/** An IANA time zone name. */
export const Timezone = z.string().min(3).max(64).refine(
  (tz) => { try { new Intl.DateTimeFormat('en', { timeZone: tz }); return true; } catch { return false; } },
  'unknown IANA time zone',
);
/** ISO weekday, 1 = Monday .. 7 = Sunday. */
export const IsoWeekday = z.int().min(1).max(7);

/** Monday of a Mon–Sun week, used as the key of weekly reports and reviews. */
export const WeekStart = LocalDay;
/** 'YYYY-MM' for monthly reports. */
export const Month = z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/, 'expected YYYY-MM');

export const ShortText = z.string().trim().min(1).max(280);
export const LongText = z.string().trim().min(1).max(4000);

/** Every command carries one, so a replayed write never credits twice (ADR-004). */
export const CommandEnvelope = z.object({
  idempotencyKey: IdempotencyKey,
  /** Set by the client when the command was created, so an offline write keeps its own time. */
  clientUpdatedAt: Instant,
});
export type CommandEnvelope = z.infer<typeof CommandEnvelope>;
