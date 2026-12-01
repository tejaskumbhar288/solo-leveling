// Dollar SL scaling state machine (PRD 5.7, D15–D17, D27, D28, D30). Never touches XP (FR-46).
import { rankIndex } from './types';
import type { DayConfig, LocalDay, Rank } from './types';
import { addDays, daysBetween, localDayOf, zonedInstant } from './calendar';

export interface TierConfig { tierNo: number; dollarSlCents: number | null; maxDailyLossCents: number | null; requiredRank: Rank; consistencySessions: number }

export const DEFAULT_TIERS: TierConfig[] = [
  { tierNo: 1, dollarSlCents: 2000, maxDailyLossCents: null, requiredRank: 'E', consistencySessions: 0 },
  { tierNo: 2, dollarSlCents: null, maxDailyLossCents: null, requiredRank: 'C', consistencySessions: 30 },
  { tierNo: 3, dollarSlCents: null, maxDailyLossCents: null, requiredRank: 'B', consistencySessions: 40 },
  { tierNo: 4, dollarSlCents: null, maxDailyLossCents: null, requiredRank: 'A', consistencySessions: 60 },
  { tierNo: 5, dollarSlCents: null, maxDailyLossCents: null, requiredRank: 'S', consistencySessions: 80 },
];

/** Each tier's Dollar SL must be higher than the tier below (5.7). */
export function validateTiers(tiers: TierConfig[]): string[] {
  const errs: string[] = [];
  let prev = -1;
  for (const t of [...tiers].sort((a, b) => a.tierNo - b.tierNo)) {
    if (t.dollarSlCents == null) continue;
    if (t.dollarSlCents <= prev) errs.push(`Tier ${t.tierNo} Dollar SL must be higher than the tier below`);
    prev = t.dollarSlCents;
  }
  return errs;
}

export type ScalingPhase = 'stable' | 'cooling' | 'probation';
export interface ScalingState {
  currentTier: number;
  run: number;                          // consecutive disciplined verified eligible sessions at current tier
  runStartedOn: LocalDay | null;
  phase: ScalingPhase;
  pending: { toTier: number; approvedAt: number; coolingEndsAt: number; effectiveAt: number; qualifyingRunFrom: LocalDay | null } | null;
  probationCount: number;
  activeQualifyingRunFrom: LocalDay | null; // start of the run that qualified the active upgrade
  activatedOn: LocalDay | null;
  previousTier: number | null;
  reentry: { tierNo: number; until: LocalDay } | null; // voluntary step-down window (D28)
  eligibilityNoticeShownFor: number | null; // one notice per eligibility period (FR-40)
}

export const initialScaling = (): ScalingState => ({
  currentTier: 1, run: 0, runStartedOn: null, phase: 'stable', pending: null, probationCount: 0,
  activeQualifyingRunFrom: null, activatedOn: null, previousTier: null, reentry: null, eligibilityNoticeShownFor: null,
});

export type SessionEvent = { day: LocalDay; kind: 'disciplined' | 'violation' | 'unverified' | 'incident'; riskViolation: boolean };

/** Update run and probation after a finalized eligible session or an off-schedule incident. */
export function onSession(prev: ScalingState, e: SessionEvent): { next: ScalingState; stepDownRecommended: boolean } {
  const s = structuredClone(prev);
  let stepDownRecommended = false;
  if (e.kind === 'disciplined') {
    if (s.run === 0) s.runStartedOn = e.day;
    s.run += 1;
  } else {
    s.run = 0;
    s.runStartedOn = null;
    s.eligibilityNoticeShownFor = null;
    // A8: eligibility must still hold at activation; a violation during cooling-off cancels the upgrade.
    if (s.phase === 'cooling') { s.phase = 'stable'; s.pending = null; }
  }
  if (s.phase === 'probation') {
    if (e.kind === 'disciplined') s.probationCount += 1; // D27: incl. disciplined no-trade sessions
    if (e.riskViolation) stepDownRecommended = true;    // never automatic
    if (s.probationCount >= 10) s.phase = 'stable';
  }
  return { next: s, stepDownRecommended };
}

export interface EligibilityInput { state: ScalingState; disciplineRank: Rank; tiers: TierConfig[]; maxDailyLossSet: boolean; today: LocalDay }
export interface Eligibility { tierNo: number | null; eligible: boolean; requiredRun: number; failed: string[] }

export function eligibility(x: EligibilityInput): Eligibility {
  const next = x.tiers.find((t) => t.tierNo === x.state.currentTier + 1);
  if (!next) return { tierNo: null, eligible: false, requiredRun: 0, failed: ['No higher tier'] };
  const failed: string[] = [];
  if (next.dollarSlCents == null) failed.push('Next tier not configured');
  if (rankIndex(x.disciplineRank) < rankIndex(next.requiredRank)) failed.push(`Requires ${next.requiredRank}-Rank`);
  if (!x.maxDailyLossSet) failed.push('Set a max daily loss first');
  const inReentry = x.state.reentry && x.state.reentry.tierNo === next.tierNo && daysBetween(x.today, x.state.reentry.until) >= 0;
  const requiredRun = inReentry ? 10 : next.consistencySessions;
  if (x.state.run < requiredRun) failed.push(`Run ${x.state.run} of ${requiredRun} consecutive disciplined sessions`);
  if (x.state.phase !== 'stable') failed.push(x.state.phase === 'cooling' ? 'Upgrade already pending' : 'In probation');
  return { tierNo: next.tierNo, eligible: failed.length === 0, requiredRun, failed };
}

/** First reset instant at or after `afterMs`. */
export function nextResetAt(afterMs: number, c: Pick<DayConfig, 'tz' | 'resetTime'>): number {
  const day = localDayOf(afterMs, c.tz, '00:00');
  for (let i = 0; i < 3; i++) {
    const t = zonedInstant(addDays(day, i), c.resetTime, c.tz);
    if (t >= afterMs) return t;
  }
  throw new Error('unreachable');
}

/** Explicit approval: exactly 24 h cooling-off, then activation at the next 03:00 (FR-40). */
export function approve(prev: ScalingState, el: Eligibility, nowMs: number, c: Pick<DayConfig, 'tz' | 'resetTime'>): ScalingState {
  if (!el.eligible || el.tierNo == null) throw new Error('NOT_ELIGIBLE');
  const coolingEndsAt = nowMs + 24 * 3600_000;
  return { ...structuredClone(prev), phase: 'cooling', pending: { toTier: el.tierNo, approvedAt: nowMs, coolingEndsAt, effectiveAt: nextResetAt(coolingEndsAt, c), qualifyingRunFrom: prev.runStartedOn } };
}

export function cancelPending(prev: ScalingState): ScalingState {
  return { ...structuredClone(prev), phase: 'stable', pending: null };
}

/** Called by the scheduler at/after effectiveAt. Run restarts at the new tier. */
export function activate(prev: ScalingState, nowMs: number, today: LocalDay): ScalingState {
  if (!prev.pending || nowMs < prev.pending.effectiveAt) return prev;
  return {
    ...structuredClone(prev), previousTier: prev.currentTier, currentTier: prev.pending.toTier,
    activeQualifyingRunFrom: prev.pending.qualifyingRunFrom, activatedOn: today, pending: null, phase: 'probation',
    probationCount: 0, run: 0, runStartedOn: null, eligibilityNoticeShownFor: null,
  };
}

/** Voluntary step-down: immediate; re-entry within 60 calendar days needs a 10-session run (D28). */
export function stepDown(prev: ScalingState, today: LocalDay): ScalingState {
  if (prev.currentTier <= 1) return prev;
  return {
    ...structuredClone(prev), currentTier: prev.currentTier - 1, previousTier: prev.currentTier, phase: 'stable',
    probationCount: 0, run: 0, runStartedOn: null, activeQualifyingRunFrom: null, activatedOn: null,
    reentry: { tierNo: prev.currentTier, until: addDays(today, 60) },
  };
}

export type RecalcAction = { kind: 'none' } | { kind: 'cancel' } | { kind: 'system_revert'; toTier: number };
/**
 * D30: after a late incident on `incidentDay`, an upgrade whose qualifying run contained that day is invalid.
 * During cooling-off → cancel. After activation → immediate System revert (no re-entry window).
 */
export function onLateIncident(prev: ScalingState, incidentDay: LocalDay): { next: ScalingState; action: RecalcAction } {
  const s = structuredClone(prev);
  s.run = 0;
  s.runStartedOn = null;
  if (s.phase === 'cooling' && s.pending && (s.pending.qualifyingRunFrom == null || incidentDay >= s.pending.qualifyingRunFrom)) {
    return { next: { ...s, phase: 'stable', pending: null }, action: { kind: 'cancel' } };
  }
  if (s.previousTier != null && s.activeQualifyingRunFrom != null && s.activatedOn != null && incidentDay >= s.activeQualifyingRunFrom && incidentDay < s.activatedOn && s.currentTier > s.previousTier) {
    const toTier = s.previousTier;
    return {
      next: { ...s, currentTier: toTier, previousTier: null, phase: 'stable', probationCount: 0, activeQualifyingRunFrom: null, activatedOn: null },
      action: { kind: 'system_revert', toTier },
    };
  }
  return { next: s, action: { kind: 'none' } };
}
