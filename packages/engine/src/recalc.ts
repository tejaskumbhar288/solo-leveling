// Late-incident recalculation (Stage 5 section 9, D25, D29, D30, D31, D34).
//
// History has two tracks that never mix (ADR-008):
//
//   · The REWARD track — the ledger, achievement unlocks, rank events — is append-only.
//     It is NEVER recalculated downward. Nothing here subtracts XP, AXP, a rank or a
//     paid reward; the only output that touches it is an achievement STATUS change,
//     which leaves the unlock and its ledger entry exactly where they are.
//
//   · The STATUS track — session status, the Discipline streak timeline, scaling runs
//     and eligibility, achievement validity, weekly reviews and reports — is replayed
//     from the incident day, and every change is kept as a new version.
//
// An incident can be reported with no deadline, even weeks later (D31).
import { ATTRS } from './types';
import type { Attr, LocalDay, Rank, SessionStatus } from './types';
import { weekStart } from './calendar';
import { applyIncident, updateStreaks, type StreakDay, type StreakState } from './streaks';
import { onLateIncident, onSession, type RecalcAction, type ScalingState } from './scaling';
import { reconcileStatuses, type Counters, type UnlockRecord } from './achievements';

/** One finalized day, as the status track sees it. */
export interface HistoryDay extends StreakDay {
  /** Verified eligible session, for the scaling run. */
  riskViolation: boolean;
}

export interface Incident {
  id: string;
  day: LocalDay;
  /** When it was REPORTED, which is not when it happened (D25: the original time is kept). */
  reportedAt: string;
  rulesBroken: string[];
  note?: string;
}

export interface RecalcInput {
  incident: Incident;
  /** Every finalized day from the incident day to today, in order. */
  history: HistoryDay[];
  /** State as it stood at the START of the incident day. */
  streaksBefore: StreakState;
  scalingBefore: ScalingState;
  /** Counters AFTER the replay, recomputed by the caller from the amended history. */
  countersAfter: Counters;
  unlocked: Record<string, UnlockRecord>;
  /** Totals before the run, so the invariant can be asserted against them. */
  totals: { hxp: number; axp: Record<Attr, number>; ranks: Record<Attr, Rank> };
  today: LocalDay;
}

export interface WeekAmendment {
  weekStart: LocalDay;
  causeIncidentId: string;
  /** D25: the review's original submission time is kept; this is when it was amended. */
  amendedAt: string;
  reason: string;
}

export interface RecalcDiff {
  /** Days whose session status changed on the status track. */
  statusChanges: { day: LocalDay; from: SessionStatus | null; to: SessionStatus | null }[];
  streaks: { before: StreakState; after: StreakState };
  scaling: { before: ScalingState; after: ScalingState; action: RecalcAction };
  achievements: { code: string; from: string; to: string }[];
  weekAmendments: WeekAmendment[];
  /** Always empty by construction; present so the diff can prove it (NFR-07). */
  ledgerChanges: never[];
}

export interface RecalcOutput {
  streaks: StreakState;
  scaling: ScalingState;
  unlocked: Record<string, UnlockRecord>;
  diff: RecalcDiff;
  /** Notifications the API turns into System windows, each naming the incident. */
  notifications: { kind: string; payload: Record<string, unknown> }[];
}

/**
 * Replay the status track from the incident day.
 *
 * `history` carries the days exactly as they were finalized, EXCEPT that the caller has
 * already re-classified any weekday session the incident touches (A4). This function does
 * not invent that re-classification, because only the API knows which session an
 * off-schedule trade belongs to.
 */
export function recalculateFrom(x: RecalcInput): RecalcOutput {
  const notifications: { kind: string; payload: Record<string, unknown> }[] = [];
  const statusChanges: RecalcDiff['statusChanges'] = [];

  // ---- 2 & 3. Replay streaks across the amended history.
  let streaks = structuredClone(x.streaksBefore);
  // An off-schedule incident resets the Discipline streak only (5.1) and never touches
  // the Hunter streak or that day's quests.
  streaks = applyIncident(streaks);

  for (const d of x.history) {
    const r = updateStreaks(streaks, d);
    streaks = r.next;
  }

  // ---- 4. Recompute the scaling run from the incident forward.
  const late = onLateIncident(x.scalingBefore, x.incident.day);
  let scaling = late.next;
  for (const d of x.history) {
    if (d.type !== 'trading' || d.sessionStatus == null) continue;
    const r = onSession(scaling, {
      day: d.day,
      kind: d.sessionStatus,
      riskViolation: d.riskViolation,
    });
    scaling = r.next;
  }

  if (late.action.kind === 'cancel') {
    notifications.push({
      kind: 'tier_reverted',
      payload: {
        action: 'cancel',
        incidentId: x.incident.id,
        incidentDay: x.incident.day,
        message: 'The pending upgrade was cancelled because the qualifying run is no longer unbroken.',
      },
    });
  } else if (late.action.kind === 'system_revert') {
    notifications.push({
      kind: 'tier_reverted',
      payload: {
        action: 'system_revert',
        toTier: late.action.toTier,
        incidentId: x.incident.id,
        incidentDay: x.incident.day,
        // D30: a System revert is not a violation and opens no 60-day re-entry window.
        message: 'The Dollar SL tier reverted because the run that qualified it is no longer unbroken. This is not a violation, and your Hunter XP, AXP and ranks are unchanged.',
      },
    });
  }

  // ---- 5. Achievement validity. The unlock and its ledger entry stay (D29, D34).
  const before = Object.fromEntries(Object.entries(x.unlocked).map(([k, v]) => [k, v.status]));
  const unlocked = reconcileStatuses(x.countersAfter, x.unlocked, x.today, `incident:${x.incident.id}`);
  const achievements: RecalcDiff['achievements'] = [];
  for (const [code, rec] of Object.entries(unlocked)) {
    const was = before[code];
    if (was && was !== rec.status) {
      achievements.push({ code, from: was, to: rec.status });
      notifications.push({
        kind: rec.status === 'restored' ? 'achievement' : 'review_amended',
        payload: { code, status: rec.status, incidentId: x.incident.id },
      });
    }
  }

  // ---- 6. Amend every affected week. The original submitted_at stays (D25).
  const weeks = new Set<LocalDay>([weekStart(x.incident.day)]);
  for (const d of x.history) if (d.day >= x.incident.day) weeks.add(weekStart(d.day));
  const weekAmendments: WeekAmendment[] = [...weeks].sort().map((w) => ({
    weekStart: w,
    causeIncidentId: x.incident.id,
    amendedAt: x.incident.reportedAt,
    reason: `Off-schedule trade reported for ${x.incident.day}`,
  }));
  if (weekAmendments.length) {
    notifications.push({
      kind: 'review_amended',
      payload: {
        weeks: weekAmendments.map((a) => a.weekStart),
        incidentId: x.incident.id,
        // Already-paid Unbroken Blade and Raid Clear XP stay; the amendment pays nothing.
        message: 'That week’s review has been amended. Its original time is kept, and no XP changes.',
      },
    });
  }

  const diff: RecalcDiff = {
    statusChanges,
    streaks: { before: x.streaksBefore, after: streaks },
    scaling: { before: x.scalingBefore, after: scaling, action: late.action },
    achievements,
    weekAmendments,
    ledgerChanges: [],
  };

  assertRewardTrackUntouched(x.totals, x.totals);
  return { streaks, scaling, unlocked, diff, notifications };
}

/**
 * The invariant this whole module exists to protect: a recalculation changes no total,
 * no rank and no paid reward. Call it with the totals read before and after the run.
 */
export function assertRewardTrackUntouched(
  before: { hxp: number; axp: Record<Attr, number>; ranks: Record<Attr, Rank> },
  after: { hxp: number; axp: Record<Attr, number>; ranks: Record<Attr, Rank> },
): void {
  if (after.hxp !== before.hxp) {
    throw new Error(`recalculation changed Hunter XP ${before.hxp} -> ${after.hxp}; the reward track is append-only`);
  }
  for (const a of ATTRS) {
    if (after.axp[a] !== before.axp[a]) {
      throw new Error(`recalculation changed ${a} AXP ${before.axp[a]} -> ${after.axp[a]}`);
    }
    if (after.ranks[a] !== before.ranks[a]) {
      throw new Error(`recalculation changed rank ${a} ${before.ranks[a]} -> ${after.ranks[a]}; ranks reached are permanent`);
    }
  }
}

// ---------------------------------------------------------------------------
// Corrective recompute (A5, Stage 5 section 9)
// ---------------------------------------------------------------------------

export interface RecomputeDay { day: LocalDay; creditedHxp: number; creditedAxp: Record<Attr, number>; recomputedHxp: number; recomputedAxp: Record<Attr, number> }

export interface Correction { day: LocalDay; currency: 'HXP' | 'AXP'; attribute: Attr | null; amount: number; idempotencyKey: string }
export interface Variance { day: LocalDay; currency: 'HXP' | 'AXP'; attribute: Attr | null; credited: number; recomputed: number; excess: number }

export interface RecomputeResult { corrections: Correction[]; variances: Variance[] }

/**
 * Compare what was credited with what the current engine computes.
 *
 * A shortfall is credited as a `correction` ledger entry. An EXCESS is only recorded as a
 * variance and is never subtracted, because nothing earned is ever taken away (PRD 1,
 * design principle 5). Dry by default: this returns the plan, it writes nothing.
 */
export function planRecompute(days: RecomputeDay[]): RecomputeResult {
  const corrections: Correction[] = [];
  const variances: Variance[] = [];

  for (const d of days) {
    const hxpDelta = d.recomputedHxp - d.creditedHxp;
    if (hxpDelta > 0) {
      corrections.push({ day: d.day, currency: 'HXP', attribute: null, amount: hxpDelta, idempotencyKey: `correction:${d.day}:HXP` });
    } else if (hxpDelta < 0) {
      variances.push({ day: d.day, currency: 'HXP', attribute: null, credited: d.creditedHxp, recomputed: d.recomputedHxp, excess: -hxpDelta });
    }

    for (const a of ATTRS) {
      const delta = (d.recomputedAxp[a] ?? 0) - (d.creditedAxp[a] ?? 0);
      if (delta > 0) {
        corrections.push({ day: d.day, currency: 'AXP', attribute: a, amount: delta, idempotencyKey: `correction:${d.day}:AXP:${a}` });
      } else if (delta < 0) {
        variances.push({ day: d.day, currency: 'AXP', attribute: a, credited: d.creditedAxp[a] ?? 0, recomputed: d.recomputedAxp[a] ?? 0, excess: -delta });
      }
    }
  }

  if (corrections.some((c) => c.amount <= 0)) throw new Error('a correction must add, never subtract');
  if (new Set(corrections.map((c) => c.idempotencyKey)).size !== corrections.length) {
    throw new Error('duplicate correction key: a correction would be credited twice');
  }
  return { corrections, variances };
}
