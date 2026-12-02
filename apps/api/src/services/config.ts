// Resolving the versioned configuration that applies to a day (FR-02).
//
// Every day pins the config versions in force when it opened, so changing a setting today
// can never rewrite yesterday's result.
import type { DayConfig, LocalDay } from '@slr/engine';
import { DEFAULT_CONFIG } from '@slr/engine';
import { centsOf, type Db } from '../lib/db';

export interface ResolvedConfig {
  settingsVersion: number;
  scheduleVersion: number;
  targetsVersion: number;
  ruleSetVersion: number;
  day: DayConfig;
  reminders: Record<string, string | null>;
  targets: unknown;
  rules: unknown[];
  /** The floating rest-day allowance in force for the day (PRD 6.3). */
  restDaysPerWeek: number;
}

/**
 * The newest version effective on or before `day`.
 *
 * When the day is EARLIER than every version — an account bootstrapped today being asked
 * about yesterday, or a day backfilled from an import — the earliest version applies.
 * Falling through to the hard-coded defaults instead would quietly answer with an empty
 * rule set and the stock schedule, which is worse than being a day early.
 */
async function versionFor<T extends 'settings_versions' | 'trading_schedule_versions' | 'quest_target_versions' | 'rule_set_versions'>(
  db: Db, table: T, userId: string, day: LocalDay,
) {
  const applicable = await db
    .selectFrom(table as 'settings_versions')
    .selectAll()
    .where('user_id', '=', userId)
    .where('effective_from_day', '<=', day)
    .orderBy('effective_from_day', 'desc')
    .orderBy('version', 'desc')
    .limit(1)
    .executeTakeFirst();
  if (applicable) return applicable;

  return db
    .selectFrom(table as 'settings_versions')
    .selectAll()
    .where('user_id', '=', userId)
    .orderBy('effective_from_day', 'asc')
    .orderBy('version', 'asc')
    .limit(1)
    .executeTakeFirst();
}

export async function resolveConfig(db: Db, userId: string, day: LocalDay): Promise<ResolvedConfig> {
  const [settings, schedule, targets, rules, holidays] = await Promise.all([
    versionFor(db, 'settings_versions', userId, day),
    versionFor(db, 'trading_schedule_versions', userId, day) as never as Promise<
      { version: number; weekdays: number[]; window_start: string; window_end: string } | undefined>,
    versionFor(db, 'quest_target_versions', userId, day) as never as Promise<{ version: number; targets: unknown } | undefined>,
    versionFor(db, 'rule_set_versions', userId, day) as never as Promise<{ version: number; rules: unknown } | undefined>,
    db.selectFrom('market_holidays').select('day').where('user_id', '=', userId).execute(),
  ]);

  const hhmm = (t: string | undefined, fallback: string) => (t ? t.slice(0, 5) : fallback);

  return {
    settingsVersion: settings?.version ?? 1,
    scheduleVersion: schedule?.version ?? 1,
    targetsVersion: targets?.version ?? 1,
    ruleSetVersion: rules?.version ?? 1,
    day: {
      tz: settings?.tz ?? DEFAULT_CONFIG.tz,
      resetTime: hhmm(settings?.reset_time, DEFAULT_CONFIG.resetTime),
      tradingWeekdays: schedule?.weekdays ?? DEFAULT_CONFIG.tradingWeekdays,
      windowStart: hhmm(schedule?.window_start, DEFAULT_CONFIG.windowStart),
      windowEnd: hhmm(schedule?.window_end, DEFAULT_CONFIG.windowEnd),
      holidays: holidays.map((h) => h.day),
    },
    reminders: (settings?.reminders as Record<string, string | null>) ?? {},
    targets: targets?.targets ?? {},
    rules: Array.isArray(rules?.rules) ? (rules.rules as unknown[]) : [],
    restDaysPerWeek: settings?.rest_days_per_week ?? 1,
  };
}

export interface RiskProfile {
  tierNo: number;
  approvedDollarSlCents: number;
  maxDailyLossCents: number | null;
}

/** The risk profile in force at an instant. Raising the Dollar SL only ever happens by
 *  adding a new row, so history keeps the amount that actually applied. */
export async function riskProfileAt(db: Db, userId: string, at: Date): Promise<RiskProfile> {
  const row = await db
    .selectFrom('risk_profile_versions')
    .selectAll()
    .where('user_id', '=', userId)
    .where('effective_at', '<=', at)
    .orderBy('effective_at', 'desc')
    .orderBy('created_at', 'desc')
    .limit(1)
    .executeTakeFirst();

  // PRD 5.2: Tier 1 is a maximum of $20 with max daily loss Not set.
  if (!row) return { tierNo: 1, approvedDollarSlCents: 2000, maxDailyLossCents: null };
  return {
    tierNo: row.tier_no,
    approvedDollarSlCents: centsOf(row.approved_dollar_sl_cents) ?? 2000,
    maxDailyLossCents: centsOf(row.max_daily_loss_cents),
  };
}
