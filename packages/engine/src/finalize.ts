// finalizeDay: the single authoritative reward path (Stage 5 section 6, D23, ADR-005).
// Pure and deterministic: same input → same output (NFR-06).
import { ATTRS, NON_DIS } from './types';
import type { Attr, DayType, LocalDay, Rank, SessionOutcome, Tier } from './types';
import type { DayLogs } from './quests';
import { evaluateTiers, disQuestFor, reviewTier, studyTier } from './quests';
import { anaAxp, attributeRank, comAxp, dailyHunterXp, disAxp, hunterRank, intAxp, levelFromTotal, statOf, strAxp } from './scoring';
import type { HunterCap } from './scoring';
import type { StreakState } from './streaks';
import { initialStreaks, updateStreaks } from './streaks';
import type { Classification, SessionReport } from './trading';
import { classifySession } from './trading';
import type { ScalingState } from './scaling';
import { initialScaling, onSession } from './scaling';
import type { Counters, UnlockRecord } from './achievements';
import { ACHIEVEMENT_XP, initialCounters, newUnlocks } from './achievements';
import type { DormantState } from './dormant';
import { REVIVAL_XP, initialDormant, updateDormant } from './dormant';

export const ENGINE_VERSION = '0.1.0';

export interface ProgressSnapshot {
  totalHxp: number;
  axp: Record<Attr, number>;
  ranks: Record<Attr, Rank>;
  streaks: StreakState;
  counters: Counters;
  unlocked: Record<string, UnlockRecord>;
  scaling: ScalingState;
  revengeCount: number;
  dormant: DormantState;
}

export const initialSnapshot = (): ProgressSnapshot => ({
  totalHxp: 0,
  axp: { STR: 0, COM: 0, INT: 0, ANA: 0, DIS: 0 },
  ranks: { STR: 'E', COM: 'E', INT: 'E', ANA: 'E', DIS: 'E' },
  streaks: initialStreaks(),
  counters: initialCounters(),
  unlocked: {},
  scaling: initialScaling(),
  revengeCount: 0,
  dormant: initialDormant(),
});

export type SourceType = 'daily_quests' | 'weekly_challenge' | 'raid_clear' | 'achievement' | 'trial' | 'return' | 'revival' | 'correction';
export interface LedgerDraft {
  idempotencyKey: string;
  day: LocalDay;
  currency: 'HXP' | 'AXP';
  attribute: Attr | null;
  amount: number;
  sourceType: SourceType;
  ruleRef: string;
  meta?: Record<string, unknown>;
}

export type SystemEvent =
  | { kind: 'day_finalized'; day: LocalDay; hxp: number; base: number; clear: number; multBp: number }
  | { kind: 'level_up'; from: number; to: number }
  | { kind: 'rank_up'; attr: Attr | 'HUNTER'; from: Rank; to: Rank }
  | { kind: 'achievement'; code: string; xp: number }
  | { kind: 'violation'; rules: string[] }
  | { kind: 'step_down_recommended' }
  | { kind: 'dormant'; attrs: Attr[] }
  | { kind: 'revived'; attrs: Attr[]; xp: number };

export interface FinalizeInput {
  day: LocalDay;
  type: DayType;
  sundayIsRest: boolean;
  logs: DayLogs;
  /** Trading days only. `report` null = no report by finalization (Unverified). */
  session: { report: SessionReport | null; planBeforeWindow: boolean } | null;
  approvedDollarSlCents: number;
  maxDailyLossCents: number | null;
  /** Mastery gates and trials already evaluated by the gates module / trial records. */
  gatesPassed: (attr: Attr, rank: Rank) => boolean;
  trialPassed: (attr: Attr, rank: Rank) => boolean;
  prior: ProgressSnapshot;
}

export interface DayResult {
  day: LocalDay;
  type: DayType;
  tiers: Record<Attr, Tier> | null;
  classification: Classification | null;
  hxp: { base: number; clear: number; multBp: number; total: number } | null;
  axp: Record<Attr, number>;
  hunterRank: { rank: Rank; cap: HunterCap };
  level: number;
}

export interface FinalizeOutput { ledger: LedgerDraft[]; next: ProgressSnapshot; dayResult: DayResult; events: SystemEvent[] }

export function finalizeDay(x: FinalizeInput): FinalizeOutput {
  const prior = x.prior;
  const next: ProgressSnapshot = structuredClone(prior);
  const ledger: LedgerDraft[] = [];
  const events: SystemEvent[] = [];
  const zeroAxp: Record<Attr, number> = { STR: 0, COM: 0, INT: 0, ANA: 0, DIS: 0 };

  // 1–2. Session classification (trading days only).
  let classification: Classification | null = null;
  if (x.type === 'trading') {
    classification = classifySession(x.session?.report ?? null, x.approvedDollarSlCents, x.maxDailyLossCents != null);
  }
  const outcome: SessionOutcome | null = classification?.outcome ?? null;
  const planBeforeWindow = !!x.session?.planBeforeWindow;

  // 3. Tiers.
  const tiers = evaluateTiers({ type: x.type, logs: x.logs, sundayIsRest: x.sundayIsRest, sessionOutcome: outcome, planBeforeWindow });

  // 4. Streaks (updated first, D23).
  const sr = updateStreaks(prior.streaks, { day: x.day, type: x.type, tiers, sessionStatus: classification?.status ?? null });
  next.streaks = sr.next;

  // 5. Hunter XP with the updated Hunter streak.
  let hxp: DayResult['hxp'] = null;
  if (tiers) {
    hxp = dailyHunterXp(tiers, sr.next.hunter);
    if (hxp.total > 0) {
      ledger.push({ idempotencyKey: `day:${x.day}:daily_quests`, day: x.day, currency: 'HXP', attribute: null, amount: hxp.total, sourceType: 'daily_quests', ruleRef: 'PRD-3.3', meta: { ...hxp, tiers } });
    }
  }
  if (sr.returnBonus) {
    ledger.push({ idempotencyKey: `day:${x.day}:return`, day: x.day, currency: 'HXP', attribute: null, amount: 50, sourceType: 'return', ruleRef: 'PRD-6.6' });
  }

  // 6. AXP with the rank at the start of the day (A1).
  const axp = { ...zeroAxp };
  if (tiers) {
    axp.STR = strAxp(x.logs.workouts);
    axp.COM = comAxp({ newWords: x.logs.com.newWordsWithUsage, correctReviews: x.logs.com.correctReviews ?? 0, grammarAccuracyPct: x.logs.com.grammarAccuracyPct ?? null, rewrites: x.logs.com.rewrites });
    axp.INT = intAxp(x.logs.problems ?? [], prior.ranks.INT);
    axp.ANA = anaAxp(x.logs.aptitude ?? [], prior.ranks.ANA);
    const dq = disQuestFor(x.type, x.sundayIsRest);
    axp.DIS = disAxp({
      outcome, planBeforeWindow,
      studyTier: dq === 'study' ? studyTier(x.logs) : 0,
      reviewTier: dq === 'review' ? reviewTier(x.logs) : 0,
    });
    for (const a of ATTRS) {
      if (axp[a] > 0) {
        ledger.push({ idempotencyKey: `day:${x.day}:axp:${a}`, day: x.day, currency: 'AXP', attribute: a, amount: axp[a], sourceType: 'daily_quests', ruleRef: 'PRD-4.1' });
        next.axp[a] += axp[a];
      }
    }
  }

  // 6.7 Dormant attributes. No decay: this only dims a panel and makes the first quest
  // back worth +15 Hunter XP. A rest day is not an active day, so it freezes dormancy
  // exactly as it freezes streaks.
  const isActiveDay = x.type !== 'rest' && tiers !== null;
  const dorm = updateDormant(prior.dormant, x.day, axp, isActiveDay);
  next.dormant = dorm.next;
  if (dorm.becameDormant.length) events.push({ kind: 'dormant', attrs: dorm.becameDormant });
  if (dorm.revived.length) {
    const amount = REVIVAL_XP * dorm.revived.length;
    ledger.push({
      idempotencyKey: `day:${x.day}:revival`, day: x.day, currency: 'HXP', attribute: null,
      amount, sourceType: 'revival', ruleRef: 'PRD-6.7', meta: { attrs: dorm.revived },
    });
    events.push({ kind: 'revived', attrs: dorm.revived, xp: amount });
  }

  // Counters for achievements and gates.
  const c = next.counters;
  if (tiers) {
    c.questsCompleted += (Object.values(tiers) as Tier[]).filter((t) => t >= 1).length;
    if ((Object.values(tiers) as Tier[]).every((t) => t === 3)) c.doubleDungeons += 1;
    if (tiers.STR >= 2 && x.type !== 'sunday') c.standardWorkouts += 1;
  }
  c.problemsSolved += x.logs.problems?.filter((p) => !p.isRevision).length ?? 0;
  c.independentMediums += x.logs.problems?.filter((p) => !p.isRevision && p.difficulty === 'M' && p.independence === 'independent').length ?? 0;
  if (outcome === 'clean') c.cleanSessions += 1;
  if (classification?.patientCredit) c.patientCredits += 1;
  if (x.type === 'trading' && planBeforeWindow && outcome && outcome !== 'unverified') c.plansBeforeWindow += 1;
  if (sr.ariseSucceeded) c.arises += 1;
  c.bestHunterStreak = Math.max(c.bestHunterStreak, sr.next.best.hunter);
  c.bestDisciplineStreak = Math.max(c.bestDisciplineStreak, sr.next.best.discipline);
  c.currentDisciplineStreak = sr.next.discipline;
  if (classification?.revenge) next.revengeCount += 1;
  if (classification?.status === 'violation') events.push({ kind: 'violation', rules: classification.brokenMajor });

  // Scaling run and probation (never XP).
  if (classification) {
    const r = onSession(prior.scaling, { day: x.day, kind: classification.status, riskViolation: classification.riskViolation });
    next.scaling = r.next;
    if (r.stepDownRecommended) events.push({ kind: 'step_down_recommended' });
  }

  // 7a. Ranks must be settled BEFORE achievements are paid, because Balanced Hunter and
  // Monarch's Domain read them. Levels and totals follow in step 7.
  for (const a of ATTRS) {
    next.ranks[a] = attributeRank(prior.ranks[a], next.axp[a], (rk) => x.gatesPassed(a, rk), (rk) => x.trialPassed(a, rk));
  }
  c.ranks = { ...next.ranks };

  // 8. Achievements: pay each new unlock once.
  for (const a of newUnlocks(c, next.unlocked)) {
    const xp = ACHIEVEMENT_XP[a.tier];
    ledger.push({ idempotencyKey: `achievement:${a.code}`, day: x.day, currency: 'HXP', attribute: null, amount: xp, sourceType: 'achievement', ruleRef: 'PRD-7.3' });
    next.unlocked[a.code] = { code: a.code, unlockedOn: x.day, status: 'valid', history: [{ status: 'valid', on: x.day }] };
    events.push({ kind: 'achievement', code: a.code, xp });
  }

  // 7. Totals, level, ranks.
  const hxpGained = ledger.filter((l) => l.currency === 'HXP').reduce((s, l) => s + l.amount, 0);
  const before = levelFromTotal(prior.totalHxp).level;
  next.totalHxp = prior.totalHxp + hxpGained;
  const after = levelFromTotal(next.totalHxp).level;
  if (after > before) events.push({ kind: 'level_up', from: before, to: after });
  for (const a of ATTRS) {
    if (next.ranks[a] !== prior.ranks[a]) events.push({ kind: 'rank_up', attr: a, from: prior.ranks[a], to: next.ranks[a] });
  }
  const hrBefore = hunterRank(before, prior.ranks);
  const hr = hunterRank(after, next.ranks);
  if (hr.rank !== hrBefore.rank) events.push({ kind: 'rank_up', attr: 'HUNTER', from: hrBefore.rank, to: hr.rank });
  if (hxp) events.unshift({ kind: 'day_finalized', day: x.day, hxp: hxp.total, base: hxp.base, clear: hxp.clear, multBp: hxp.multBp });

  assertInvariants(prior, next, ledger);
  return { ledger, next, dayResult: { day: x.day, type: x.type, tiers, classification, hxp, axp, hunterRank: hr, level: after }, events };
}

/** Invariant guards (PRD section 8). Throw loudly; never silently correct. */
export function assertInvariants(prior: ProgressSnapshot, next: ProgressSnapshot, ledger: LedgerDraft[]): void {
  if (ledger.some((l) => l.amount < 0 || !Number.isInteger(l.amount))) throw new Error('invariant 1: ledger amounts must be non-negative integers');
  if (next.totalHxp < prior.totalHxp) throw new Error('invariant 1: Hunter XP decreased');
  for (const a of ATTRS) {
    if (next.axp[a] < prior.axp[a]) throw new Error(`invariant 1: AXP ${a} decreased`);
    if ('EDCBAS'.indexOf(next.ranks[a]) < 'EDCBAS'.indexOf(prior.ranks[a])) throw new Error(`invariant 1: rank ${a} decreased`);
  }
  const keys = new Set<string>();
  for (const l of ledger) {
    if (keys.has(l.idempotencyKey)) throw new Error(`duplicate ledger key ${l.idempotencyKey}`);
    keys.add(l.idempotencyKey);
  }
  void NON_DIS;
}

export const statsOf = (s: ProgressSnapshot): Record<Attr, number> =>
  ({ STR: statOf(s.axp.STR), COM: statOf(s.axp.COM), INT: statOf(s.axp.INT), ANA: statOf(s.axp.ANA), DIS: statOf(s.axp.DIS) });
