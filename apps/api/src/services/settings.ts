// Profile and settings (Stage 4 board 10, FR-02, FR-03, PRD 6.3).
//
// Every setting that can change a day's result is versioned and takes effect from the NEXT
// day, so a change made today can never rewrite today's or yesterday's credited result.
// The settings a day pinned when it opened stay pinned (see `days.settings_version`).
//
// Nothing here is a rule: the amounts, thresholds and rule texts are inputs the engine
// reads. The one rule this file enforces is AC-30 — raising the approved Dollar SL is a
// scaling decision and cannot be done by editing a number on this screen.
import { ACHIEVEMENTS, DEFAULT_CONFIG, addDays } from '@slr/engine';
import type { LocalDay, ProgressSnapshot, Rank, TierConfig } from '@slr/engine';
import type {
  Reminders, RuleInput, SetGeneralSettings, SetSchedule, SetStrengthBaselines, SettingsView,
} from '@slr/contracts';
import { centsOf, type Db } from '../lib/db';
import { fail } from '../lib/idempotency';
import { riskProfileAt } from './config';

/** A new version applies from tomorrow (FR-02). The board says so in as many words. */
export const nextVersionDay = (today: LocalDay): LocalDay => addDays(today, 1);

const TITLES = new Map(ACHIEVEMENTS.filter((a) => a.title).map((a) => [a.code, a.title as string]));

const hhmm = (t: string | undefined, fallback: string) => (t ? t.slice(0, 5) : fallback);

const REMINDER_DEFAULTS: Reminders = {
  plan: '16:30', window: '17:00', checklist: '20:15', nudge: '21:30',
};

const remindersOf = (raw: unknown): Reminders => {
  const r = (raw ?? {}) as Record<string, unknown>;
  const pick = (k: keyof Reminders) => {
    const v = r[k];
    if (v === null) return null;
    return typeof v === 'string' ? v.slice(0, 5) : REMINDER_DEFAULTS[k];
  };
  return { plan: pick('plan'), window: pick('window'), checklist: pick('checklist'), nudge: pick('nudge') };
};

/** The newest version of each kind, whatever day it starts from, plus the day it starts. */
async function latest(db: Db, userId: string) {
  const one = <T extends 'settings_versions' | 'trading_schedule_versions' | 'quest_target_versions' | 'rule_set_versions'>(t: T) =>
    db.selectFrom(t as 'settings_versions').selectAll()
      .where('user_id', '=', userId)
      .orderBy('version', 'desc').limit(1).executeTakeFirst();

  const [settings, schedule, targets, rules] = await Promise.all([
    one('settings_versions'),
    one('trading_schedule_versions') as never as Promise<
      { version: number; effective_from_day: string; weekdays: number[]; window_start: string; window_end: string } | undefined>,
    one('quest_target_versions') as never as Promise<{ version: number; effective_from_day: string; targets: unknown } | undefined>,
    one('rule_set_versions') as never as Promise<{ version: number; effective_from_day: string; rules: unknown } | undefined>,
  ]);
  return { settings, schedule, targets, rules };
}

export async function buildSettings(
  db: Db, userId: string, snapshot: ProgressSnapshot, today: LocalDay, nowMs: number,
): Promise<SettingsView> {
  const [user, v, holidays, tiers, baselines, risk, titles] = await Promise.all([
    db.selectFrom('users').selectAll().where('id', '=', userId).executeTakeFirst(),
    latest(db, userId),
    db.selectFrom('market_holidays').select(['day', 'note'])
      .where('user_id', '=', userId).orderBy('day', 'asc').execute(),
    db.selectFrom('dollar_sl_tiers').selectAll().where('user_id', '=', userId)
      .orderBy('version', 'desc').orderBy('tier_no', 'asc').execute(),
    db.selectFrom('strength_baselines').selectAll().where('user_id', '=', userId).executeTakeFirst(),
    riskProfileAt(db, userId, new Date(nowMs)),
    availableTitles(db, userId),
  ]);
  if (!user) fail('NOT_FOUND', 'no such Hunter');

  // Only the newest tier version is the configuration; older rows are the history behind it.
  const topVersion = tiers[0]?.version;
  const currentTiers = tiers.filter((t) => t.version === topVersion);

  const code = user!.equipped_title;
  const pending = [
    v.settings?.effective_from_day, v.schedule?.effective_from_day,
    v.targets?.effective_from_day, v.rules?.effective_from_day,
  ].filter((d): d is string => !!d && d > today).sort();

  return {
    displayName: user!.display_name,
    equippedTitle: code ? { code, name: TITLES.get(code) ?? code } : null,
    availableTitles: titles,
    general: {
      version: v.settings?.version ?? 1,
      effectiveFromDay: v.settings?.effective_from_day ?? today,
      tz: v.settings?.tz ?? DEFAULT_CONFIG.tz,
      resetTime: hhmm(v.settings?.reset_time, DEFAULT_CONFIG.resetTime),
      reminders: remindersOf(v.settings?.reminders),
    },
    schedule: {
      version: v.schedule?.version ?? 1,
      effectiveFromDay: v.schedule?.effective_from_day ?? today,
      weekdays: v.schedule?.weekdays ?? DEFAULT_CONFIG.tradingWeekdays,
      windowStart: hhmm(v.schedule?.window_start, DEFAULT_CONFIG.windowStart),
      windowEnd: hhmm(v.schedule?.window_end, DEFAULT_CONFIG.windowEnd),
    },
    holidays: holidays.map((h) => ({ day: h.day, note: h.note })),
    targets: {
      version: v.targets?.version ?? 1,
      effectiveFromDay: v.targets?.effective_from_day ?? today,
      targets: v.targets?.targets as SettingsView['targets']['targets'],
    },
    rules: {
      version: v.rules?.version ?? 1,
      effectiveFromDay: v.rules?.effective_from_day ?? today,
      rules: (Array.isArray(v.rules?.rules) ? v.rules.rules : []) as RuleInput[],
    },
    risk: {
      tierNo: risk.tierNo,
      approvedDollarSlCents: risk.approvedDollarSlCents,
      maxDailyLossCents: risk.maxDailyLossCents,
      tiers: currentTiers.map((t) => ({
        tierNo: t.tier_no,
        dollarSlCents: centsOf(t.dollar_sl_cents),
        maxDailyLossCents: centsOf(t.max_daily_loss_cents),
        requiredRank: t.required_rank as Rank,
        consistencySessions: t.consistency_sessions,
      })),
      dollarSlEditable: false,
    },
    restDaysPerWeek: v.settings?.rest_days_per_week ?? 1,
    strengthBaselines: baselines
      ? {
        pushups: baselines.pushups, plankSeconds: baselines.plank_seconds,
        squats: baselines.squats, run2kmSeconds: baselines.run_2km_seconds,
      }
      : null,
    pendingFrom: pending[0] ?? null,
    disciplineRank: snapshot.ranks.DIS,
  };
}

// ---------- writers. Each adds a version; none ever edits one. ----------

/**
 * General settings and the rest-day allowance share one version row, because both are
 * things the day pins through `days.settings_version`.
 */
export async function setGeneral(
  db: Db, userId: string, body: SetGeneralSettings & { restDaysPerWeek?: number }, today: LocalDay,
): Promise<void> {
  const prev = (await latest(db, userId)).settings;
  if (body.displayName !== undefined) {
    await db.updateTable('users').set({ display_name: body.displayName }).where('id', '=', userId).execute();
  }
  const reminders = { ...remindersOf(prev?.reminders), ...(body.reminders ?? {}) };
  await addSettingsVersion(db, userId, today, {
    tz: body.tz ?? prev?.tz ?? DEFAULT_CONFIG.tz,
    reset_time: body.resetTime ?? hhmm(prev?.reset_time, DEFAULT_CONFIG.resetTime),
    reminders: JSON.stringify(reminders) as never,
    rest_days_per_week: body.restDaysPerWeek ?? prev?.rest_days_per_week ?? 1,
  });
}

export async function setRestPolicy(db: Db, userId: string, restDaysPerWeek: number, today: LocalDay): Promise<void> {
  const prev = (await latest(db, userId)).settings;
  await addSettingsVersion(db, userId, today, {
    tz: prev?.tz ?? DEFAULT_CONFIG.tz,
    reset_time: hhmm(prev?.reset_time, DEFAULT_CONFIG.resetTime),
    reminders: JSON.stringify(remindersOf(prev?.reminders)) as never,
    rest_days_per_week: restDaysPerWeek,
  });
}

/**
 * One row per (user, version). Re-running the same change on the same day replaces the
 * version that has not taken effect yet rather than stacking versions no day ever used —
 * a day only ever pins the newest version at or before it, so an unused row is noise.
 */
async function addSettingsVersion(
  db: Db, userId: string, today: LocalDay,
  values: { tz: string; reset_time: string; reminders: never; rest_days_per_week: number },
): Promise<void> {
  const from = nextVersionDay(today);
  const prev = (await latest(db, userId)).settings;
  if (prev && prev.effective_from_day > today) {
    await db.updateTable('settings_versions').set(values)
      .where('user_id', '=', userId).where('version', '=', prev.version).execute();
    return;
  }
  await db.insertInto('settings_versions')
    .values({ user_id: userId, version: (prev?.version ?? 0) + 1, effective_from_day: from, ...values })
    .execute();
}

export async function setSchedule(db: Db, userId: string, body: SetSchedule, today: LocalDay): Promise<void> {
  const prev = (await latest(db, userId)).schedule;
  const values = {
    weekdays: body.weekdays, window_start: body.windowStart, window_end: body.windowEnd,
  };
  if (prev && prev.effective_from_day > today) {
    await db.updateTable('trading_schedule_versions').set(values)
      .where('user_id', '=', userId).where('version', '=', prev.version).execute();
    return;
  }
  await db.insertInto('trading_schedule_versions').values({
    user_id: userId, version: (prev?.version ?? 0) + 1,
    effective_from_day: nextVersionDay(today), ...values,
  }).execute();
}

/**
 * Holidays are not versioned: a holiday is a fact about the market, not a preference, and
 * `days` keeps the day type it was finalized with. Adding one in the past therefore
 * changes nothing already credited.
 */
export async function setHolidays(
  db: Db, userId: string, holidays: { day: LocalDay; note?: string }[],
): Promise<void> {
  await db.deleteFrom('market_holidays').where('user_id', '=', userId).execute();
  if (!holidays.length) return;
  await db.insertInto('market_holidays')
    .values(holidays.map((h) => ({ user_id: userId, day: h.day, note: h.note ?? null })))
    .onConflict((o) => o.doNothing())
    .execute();
}

export async function setQuestTargets(db: Db, userId: string, targets: unknown, today: LocalDay): Promise<void> {
  const prev = (await latest(db, userId)).targets;
  const values = { targets: JSON.stringify(targets) as never };
  if (prev && prev.effective_from_day > today) {
    await db.updateTable('quest_target_versions').set(values)
      .where('user_id', '=', userId).where('version', '=', prev.version).execute();
    return;
  }
  await db.insertInto('quest_target_versions').values({
    user_id: userId, version: (prev?.version ?? 0) + 1,
    effective_from_day: nextVersionDay(today), ...values,
  }).execute();
}

/** Rules can be added, edited or retired; past sessions keep the set that applied (PRD 5.3). */
export async function setRules(db: Db, userId: string, rules: RuleInput[], today: LocalDay): Promise<void> {
  const ids = new Set(rules.map((r) => r.id));
  if (ids.size !== rules.length) fail('VALIDATION_FAILED', 'two rules share an id');
  if (!rules.some((r) => r.active)) fail('VALIDATION_FAILED', 'at least one rule must stay active');

  const prev = (await latest(db, userId)).rules;
  const values = { rules: JSON.stringify(rules) as never };
  if (prev && prev.effective_from_day > today) {
    await db.updateTable('rule_set_versions').set(values)
      .where('user_id', '=', userId).where('version', '=', prev.version).execute();
    return;
  }
  await db.insertInto('rule_set_versions').values({
    user_id: userId, version: (prev?.version ?? 0) + 1,
    effective_from_day: nextVersionDay(today), ...values,
  }).execute();
}

/** The Strength baselines behind the Improvement Index (PRD 4.3). One current row. */
export async function setStrengthBaselines(
  db: Db, userId: string, b: SetStrengthBaselines, nowMs: number,
): Promise<void> {
  await db.insertInto('strength_baselines').values({
    user_id: userId, pushups: b.pushups, plank_seconds: b.plankSeconds,
    squats: b.squats, run_2km_seconds: b.run2kmSeconds, recorded_at: new Date(nowMs),
  }).onConflict((o) => o.column('user_id').doUpdateSet({
    pushups: b.pushups, plank_seconds: b.plankSeconds,
    squats: b.squats, run_2km_seconds: b.run2kmSeconds, recorded_at: new Date(nowMs),
  })).execute();

  // The onboarding achievement's own condition (PRD 7.3): the baselines exist.
  await db.updateTable('users').set({ onboarded_at: new Date(nowMs) })
    .where('id', '=', userId).where('onboarded_at', 'is', null).execute();
}

/** A title is cosmetic and must already be unlocked. Clearing it is always allowed. */
export async function equipTitle(db: Db, userId: string, code: string | null): Promise<void> {
  if (code !== null) {
    if (!TITLES.has(code)) fail('VALIDATION_FAILED', `no title ${code}`);
    const unlocked = await db.selectFrom('achievement_unlocks').select('code')
      .where('user_id', '=', userId).where('code', '=', code).executeTakeFirst();
    if (!unlocked) fail('VALIDATION_FAILED', 'that title is not unlocked yet');
  }
  await db.updateTable('users').set({ equipped_title: code }).where('id', '=', userId).execute();
}

/**
 * AC-30. The approved Dollar SL is raised only by the scaling flow. Re-configuring the
 * tier the Hunter is on, upward, would otherwise be a way around the assessment, the
 * 24-hour cooling-off and the explicit approval.
 */
export async function guardApprovedDollarSl(
  db: Db, userId: string, tiers: TierConfig[], nowMs: number,
): Promise<void> {
  const risk = await riskProfileAt(db, userId, new Date(nowMs));
  const current = tiers.find((t) => t.tierNo === risk.tierNo);
  if (current?.dollarSlCents != null && current.dollarSlCents > risk.approvedDollarSlCents) {
    fail('SCALING_REQUIRED',
      `Tier ${risk.tierNo} is the tier you are on. Raising its Dollar SL goes through the scaling flow.`);
  }
}

/** The titles the Hunter has unlocked, for the picker on the Profile screen. */
export async function availableTitles(db: Db, userId: string): Promise<{ code: string; name: string }[]> {
  const rows = await db.selectFrom('achievement_unlocks').select('code')
    .where('user_id', '=', userId).execute();
  return rows
    .filter((r) => TITLES.has(r.code))
    .map((r) => ({ code: r.code, name: TITLES.get(r.code) as string }));
}
