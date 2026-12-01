// Streaks, rest day, Arise, Return of the Hunter (PRD 6.2–6.6).
import { NON_DIS } from './types';
import type { Attr, DayType, LocalDay, NonDisAttr, SessionStatus, Tier } from './types';
import { daysBetween } from './calendar';

export interface StreakState {
  hunter: number;
  discipline: number;
  attr: Record<NonDisAttr, number>;
  best: { hunter: number; discipline: number } & Record<NonDisAttr, number>;
  /** Set when the Hunter streak breaks: values to restore if Arise succeeds next active day. */
  pendingArise: { hunter: number; attr: Record<NonDisAttr, number> } | null;
  lastAriseDay: LocalDay | null;
  consecutiveMissed: number;
  lastReturnDay: LocalDay | null;
}

export const initialStreaks = (): StreakState => ({
  hunter: 0,
  discipline: 0,
  attr: { STR: 0, COM: 0, INT: 0, ANA: 0 },
  best: { hunter: 0, discipline: 0, STR: 0, COM: 0, INT: 0, ANA: 0 },
  pendingArise: null,
  lastAriseDay: null,
  consecutiveMissed: 0,
  lastReturnDay: null,
});

export interface StreakDay {
  day: LocalDay;
  type: DayType;
  tiers: Record<Attr, Tier> | null; // null on a rest day
  /** Trading days only: session status, or null when the day has no session. */
  sessionStatus: SessionStatus | null;
}

export interface StreakResult {
  next: StreakState;
  hunterCounted: boolean;
  ariseSucceeded: boolean;
  returnBonus: boolean; // +50 Hunter XP (6.6)
}

export function updateStreaks(prev: StreakState, d: StreakDay): StreakResult {
  const s: StreakState = structuredClone(prev);
  // Rest day: all streaks freeze (6.3); no Arise or Return is consumed.
  if (d.type === 'rest' || !d.tiers) return { next: s, hunterCounted: false, ariseSucceeded: false, returnBonus: false };
  const tiers = d.tiers;

  // Discipline streak counts trading sessions only (D13).
  if (d.type === 'trading') {
    if (d.sessionStatus === 'disciplined') s.discipline += 1;
    else s.discipline = 0; // Violation or Unverified: reset, unrecoverable
  }

  // Hunter streak: every non-DIS quest at Min+ and the DIS quest logged (any outcome on trading days).
  const nonDisOk = NON_DIS.every((a) => tiers[a] >= 1);
  const disLogged = d.type === 'trading' ? d.sessionStatus != null && d.sessionStatus !== 'unverified' : tiers.DIS >= 1;
  const counted = nonDisOk && disLogged;

  let ariseSucceeded = false;
  let returnBonus = false;
  if (counted) {
    // Return of the Hunter: after 3+ consecutive missed days, +50 once per 30 days.
    if (s.consecutiveMissed >= 3 && (s.lastReturnDay == null || daysBetween(s.lastReturnDay, d.day) >= 30)) {
      returnBonus = true;
      s.lastReturnDay = d.day;
    }
    // Arise: first active day after a break, every quest at Standard+, once per 14 days.
    const allStd = (Object.values(tiers) as Tier[]).every((t) => t >= 2);
    const ariseAvailable = s.pendingArise && (s.lastAriseDay == null || daysBetween(s.lastAriseDay, d.day) >= 14);
    if (ariseAvailable && allStd) {
      s.hunter = s.pendingArise!.hunter + 1;
      for (const a of NON_DIS) s.attr[a] = Math.max(s.attr[a], s.pendingArise!.attr[a]);
      s.lastAriseDay = d.day;
      ariseSucceeded = true;
    } else {
      s.hunter += 1;
    }
    s.pendingArise = null;
    s.consecutiveMissed = 0;
  } else {
    // The offer lasts only for the first active day after the break.
    const firstBreak = s.hunter > 0;
    s.pendingArise = firstBreak ? { hunter: s.hunter, attr: { ...s.attr } } : null;
    s.hunter = 0;
    s.consecutiveMissed += 1;
  }

  for (const a of NON_DIS) s.attr[a] = tiers[a] >= 1 ? s.attr[a] + 1 : 0;
  if (ariseSucceeded && prev.pendingArise) {
    for (const a of NON_DIS) if (tiers[a] >= 1) s.attr[a] = Math.max(s.attr[a], prev.pendingArise.attr[a] + 1);
  }

  s.best.hunter = Math.max(s.best.hunter, s.hunter);
  s.best.discipline = Math.max(s.best.discipline, s.discipline);
  for (const a of NON_DIS) s.best[a] = Math.max(s.best[a], s.attr[a]);
  return { next: s, hunterCounted: counted, ariseSucceeded, returnBonus };
}

/** Off-schedule incident (5.1): resets the Discipline streak only. */
export function applyIncident(prev: StreakState): StreakState {
  return { ...structuredClone(prev), discipline: 0 };
}
