// Hunter XP (PRD 3.2–3.3), AXP (4.1), levels (4.2), stats, attribute + Hunter ranks (4.3–4.4).
// Integer arithmetic only (ADR-006).
import { NON_DIS, RANKS, rankAt, rankIndex } from './types';
import type { Attr, NonDisAttr, Rank, Tier, SessionOutcome } from './types';

/** Round half up of a/b for non-negative integers. */
export function divRoundHalfUp(a: number, b: number): number {
  if (a < 0 || b <= 0) throw new Error('divRoundHalfUp expects a >= 0, b > 0');
  return Math.floor((2 * a + b) / (2 * b));
}

export const BASE_XP = { nonDis: [0, 10, 25, 35], dis: [0, 15, 35, 45] } as const;
export const baseXp = (attr: Attr, tier: Tier): number => (attr === 'DIS' ? BASE_XP.dis[tier] : BASE_XP.nonDis[tier]);

/** Clear Bonus: +30 all at Std+, +15 all at Min+, else 0. (3.3) */
export function clearBonus(tiers: Record<Attr, Tier>): number {
  const ts = Object.values(tiers);
  if (ts.every((t) => t >= 2)) return 30;
  if (ts.every((t) => t >= 1)) return 15;
  return 0;
}

/** StreakMult in basis points: 1–2 ×1.00, 3–6 ×1.05, 7–13 ×1.10, 14–29 ×1.15, 30+ ×1.20. */
export function streakMultBp(hunterStreak: number): number {
  if (hunterStreak >= 30) return 120;
  if (hunterStreak >= 14) return 115;
  if (hunterStreak >= 7) return 110;
  if (hunterStreak >= 3) return 105;
  return 100;
}

export const DAILY_CEILING = 258;

export interface DailyXp { base: number; clear: number; multBp: number; total: number }

/** Day Hunter XP = round_half_up((Σbase + Clear) × StreakMult(updated streak)). OD-1, OD-2. */
export function dailyHunterXp(tiers: Record<Attr, Tier>, updatedHunterStreak: number): DailyXp {
  const base = (Object.keys(tiers) as Attr[]).reduce((s, a) => s + baseXp(a, tiers[a]), 0);
  const clear = clearBonus(tiers);
  const multBp = streakMultBp(updatedHunterStreak);
  const total = divRoundHalfUp((base + clear) * multBp, 100);
  if (total > DAILY_CEILING) throw new Error(`invariant: daily quest XP ${total} > ${DAILY_CEILING}`);
  return { base, clear, multBp, total };
}

// ---------- Levels (4.2) ----------
export const xpToNext = (level: number): number => 100 + 20 * (level - 1);

export function levelFromTotal(total: number): { level: number; into: number; need: number } {
  let level = 1;
  let rest = total;
  while (rest >= xpToNext(level)) {
    rest -= xpToNext(level);
    level++;
  }
  return { level, into: rest, need: xpToNext(level) };
}

export function levelRank(level: number): Rank {
  if (level >= 100) return 'S';
  if (level >= 70) return 'A';
  if (level >= 45) return 'B';
  if (level >= 25) return 'C';
  if (level >= 10) return 'D';
  return 'E';
}

// ---------- Stats ----------
export function isqrt(n: number): number {
  if (n < 0) throw new Error('isqrt of negative');
  let x = Math.floor(Math.sqrt(n));
  while (x * x > n) x--;
  while ((x + 1) * (x + 1) <= n) x++;
  return x;
}
export const statOf = (axp: number): number => 10 + isqrt(axp);

// ---------- AXP (4.1) ----------
export const AXP_CAP: Record<Attr, number> = { DIS: 35, STR: 90, COM: 60, INT: 80, ANA: 70 };

/** Rank adjustment in hundredths for [low, mid, high] difficulty. */
export function rankAdjust(rank: Rank): [number, number, number] {
  switch (rank) {
    case 'E': case 'D': return [100, 100, 100];
    case 'C': return [50, 100, 100];
    case 'B': return [25, 75, 100];
    default: return [10, 50, 100];
  }
}

export interface Workout { minutes: number; intensity: 'light' | 'moderate' | 'hard' }
const INTENSITY: Record<Workout['intensity'], number> = { light: 50, moderate: 100, hard: 150 };

/** STR: min(minutes, 90) ÷ 1.5 × intensity; minutes capped at 90 per day. */
export function strAxp(workouts: Workout[]): number {
  let left = 90;
  let x = 0; // minutes × intensity(hundredths)
  for (const w of workouts) {
    const m = Math.max(0, Math.min(w.minutes, left));
    left -= m;
    x += m * INTENSITY[w.intensity];
  }
  return Math.min(AXP_CAP.STR, divRoundHalfUp(x, 150));
}

export interface ComDay { newWords: number; correctReviews: number; grammarAccuracyPct: number | null; rewrites: number }
/** COM: 2/new word + 1/correct review + 10 × grammar accuracy + 2/rewrite (max 5). */
export function comAxp(d: ComDay): number {
  const tenths = 10 * (2 * d.newWords + d.correctReviews + 2 * Math.min(d.rewrites, 5)) + (d.grammarAccuracyPct ?? 0);
  return Math.min(AXP_CAP.COM, divRoundHalfUp(tenths, 10));
}

export interface Problem { difficulty: 'E' | 'M' | 'H'; independence: 'independent' | 'hint' | 'solution'; isRevision: boolean }
const INT_BASE = { E: 4, M: 8, H: 14 } as const;
const INDEP = { independent: 100, hint: 60, solution: 25 } as const;
/** INT: base × independence × rank adjustment; a revision solved independently pays 0.5 × base. */
export function intAxp(problems: Problem[], rank: Rank): number {
  const adj = rankAdjust(rank);
  let x = 0; // in 1/1,000,000
  for (const p of problems) {
    const di = p.difficulty === 'E' ? 0 : p.difficulty === 'M' ? 1 : 2;
    if (p.isRevision) {
      if (p.independence !== 'independent') continue;
      x += INT_BASE[p.difficulty] * 50 * adj[di] * 100;
    } else {
      x += INT_BASE[p.difficulty] * INDEP[p.independence] * adj[di] * 100;
    }
  }
  return Math.min(AXP_CAP.INT, divRoundHalfUp(x, 1_000_000));
}

export interface AptitudeSession { correctByLevel: [number, number, number]; attempted: number }
/** ANA: L1 3 / L2 5 / L3 8 per correct, × rank adjustment; session accuracy ≥ 80% gives ×1.2. */
export function anaAxp(sessions: AptitudeSession[], rank: Rank): number {
  const adj = rankAdjust(rank);
  const per = [3, 5, 8];
  let x = 0; // in 1/10,000
  for (const s of sessions) {
    let v = 0;
    s.correctByLevel.forEach((c, i) => { v += c * per[i]! * adj[i]!; });
    const correct = s.correctByLevel.reduce((a, b) => a + b, 0);
    const bonus = s.attempted > 0 && correct * 100 >= 80 * s.attempted ? 120 : 100;
    x += v * bonus;
  }
  return Math.min(AXP_CAP.ANA, divRoundHalfUp(x, 10_000));
}

export interface DisDay {
  outcome: SessionOutcome | null; // trading-day session outcome, null on non-trading days
  planBeforeWindow: boolean;
  studyTier: Tier;  // Saturday / holiday Discipline Study
  reviewTier: Tier; // Weekly Hunter Review
}
/** DIS: clean/abstention 30, minor 15, major 0, plan +5; study 5/10/15; review 10/20/25; cap 35. */
export function disAxp(d: DisDay): number {
  let v = 0;
  if (d.outcome === 'clean' || d.outcome === 'abstention') v += 30;
  else if (d.outcome === 'minor') v += 15;
  if (d.outcome && d.outcome !== 'violation' && d.outcome !== 'unverified' && d.planBeforeWindow) v += 5;
  v += [0, 5, 10, 15][d.studyTier]!;
  v += [0, 10, 20, 25][d.reviewTier]!;
  return Math.min(AXP_CAP.DIS, v);
}

// ---------- Ranks ----------
export const AXP_THRESHOLD: Record<Exclude<Rank, 'E'>, number> = { D: 600, C: 2000, B: 5000, A: 10000, S: 20000 };

/**
 * Attribute rank: climbs one step at a time while all three locks are open
 * (AXP, gates, and a trial from C upward). Never decreases (invariant 1).
 */
export function attributeRank(current: Rank, axp: number, gatesPassed: (r: Rank) => boolean, trialPassed: (r: Rank) => boolean): Rank {
  let i = rankIndex(current);
  while (i < 5) {
    const next = rankAt(i + 1) as Exclude<Rank, 'E'>;
    const ok = axp >= AXP_THRESHOLD[next] && gatesPassed(next) && (next === 'D' || trialPassed(next));
    if (!ok) break;
    i++;
  }
  return rankAt(i);
}

/** Locks 1 and 2 open but no trial yet → a Reassessment Gate quest should spawn (C-Rank and up). */
export function trialDue(current: Rank, axp: number, gatesPassed: (r: Rank) => boolean): Rank | null {
  const i = rankIndex(current);
  if (i >= 5) return null;
  const next = rankAt(i + 1) as Exclude<Rank, 'E'>;
  if (next === 'D') return null;
  return axp >= AXP_THRESHOLD[next] && gatesPassed(next) ? next : null;
}

export type HunterCap = 'LEVEL' | 'MEDIAN' | 'WEAKEST' | 'DIS';
/** Hunter Rank = min(LevelRank, Median, Weakest+1, DisciplineRank) and the binding cap (4.4). */
export function hunterRank(level: number, ranks: Record<Attr, Rank>): { rank: Rank; cap: HunterCap } {
  const idx = (Object.values(ranks) as Rank[]).map(rankIndex).sort((a, b) => a - b);
  const candidates: [HunterCap, number][] = [
    ['DIS', rankIndex(ranks.DIS)],
    ['WEAKEST', Math.min(5, idx[0]! + 1)],
    ['MEDIAN', idx[2]!],
    ['LEVEL', rankIndex(levelRank(level))],
  ];
  const min = Math.min(...candidates.map((c) => c[1]));
  const cap = candidates.find((c) => c[1] === min)![0];
  return { rank: rankAt(min), cap };
}

export { NON_DIS, RANKS };
export type { NonDisAttr };
