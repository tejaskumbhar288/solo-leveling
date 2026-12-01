// Achievements (PRD 7.3) with status history (D29, D34). Rewards are paid once per code, ever.
// None of them uses P&L, position size, a tier change or a Scaling Assessment (5.7, FR-46).
import { rankIndex } from './types';
import type { Attr, Rank } from './types';

export type AchievementTier = 'Common' | 'Rare' | 'Epic';
export const ACHIEVEMENT_XP: Record<AchievementTier, number> = { Common: 25, Rare: 50, Epic: 100 };

export interface Counters {
  questsCompleted: number;
  cleanSessions: number;
  patientCredits: number;
  plansBeforeWindow: number;
  unbrokenWeeks: number;
  standardWorkouts: number;
  problemsSolved: number;
  independentMediums: number;
  arises: number;
  doubleDungeons: number;
  bestHunterStreak: number;
  bestDisciplineStreak: number;
  currentDisciplineStreak: number;
  onboardingComplete: boolean;
  /** Emotionless Hunter: a clean 30-day span needs both of these. */
  daysWithoutRevenge: number;
  sessionsInLast30Days: number;
  /** Wordsmith: words learned that are holding at 75% retention or better. */
  wordsAtRetention: number;
  /** Sharp Mind: the best score on a TIMED aptitude test. */
  bestTimedAptitudePct: number;
  /** Balanced Hunter and Monarch's Domain read the live attribute ranks. */
  ranks: Record<Attr, Rank>;
}

export const initialCounters = (): Counters => ({
  questsCompleted: 0, cleanSessions: 0, patientCredits: 0, plansBeforeWindow: 0, unbrokenWeeks: 0,
  standardWorkouts: 0, problemsSolved: 0, independentMediums: 0, arises: 0, doubleDungeons: 0,
  bestHunterStreak: 0, bestDisciplineStreak: 0, currentDisciplineStreak: 0, onboardingComplete: false,
  daysWithoutRevenge: 0, sessionsInLast30Days: 0, wordsAtRetention: 0, bestTimedAptitudePct: 0,
  ranks: { STR: 'E', COM: 'E', INT: 'E', ANA: 'E', DIS: 'E' },
});

/** True when every attribute is at `rank` or above (Balanced Hunter, Monarch's Domain). */
const allAtLeast = (ranks: Record<Attr, Rank>, rank: Rank): boolean =>
  (Object.values(ranks) as Rank[]).every((r) => rankIndex(r) >= rankIndex(rank));

export interface AchievementDef {
  code: string; name: string; tier: AchievementTier; title?: string;
  /** Unlock check. `holds` = criteria currently valid (used after a recalculation; defaults to unlock). */
  unlock: (c: Counters) => boolean;
  holds?: (c: Counters) => boolean;
}

const n = (code: string, name: string, tier: AchievementTier, unlock: (c: Counters) => boolean, title?: string, holds?: (c: Counters) => boolean): AchievementDef =>
  ({ code, name, tier, unlock, ...(title ? { title } : {}), ...(holds ? { holds } : {}) });

export const ACHIEVEMENTS: AchievementDef[] = [
  n('MASTER_OF_DISCIPLINE', 'Master of Discipline', 'Epic', (c) => c.bestDisciplineStreak >= 30, 'Master of Discipline'),
  n('RULE_KEEPER', 'Rule Keeper', 'Rare', (c) => c.cleanSessions >= 20),
  n('PATIENT_HUNTER_I', 'Patient Hunter I', 'Common', (c) => c.patientCredits >= 1),
  n('PATIENT_HUNTER_II', 'Patient Hunter II', 'Rare', (c) => c.patientCredits >= 10),
  n('PATIENT_HUNTER_III', 'Patient Hunter III', 'Epic', (c) => c.patientCredits >= 25, 'Patient Hunter'),
  n('UNBROKEN_WEEKS_I', 'Unbroken Weeks I', 'Common', (c) => c.unbrokenWeeks >= 1),
  n('UNBROKEN_WEEKS_II', 'Unbroken Weeks II', 'Rare', (c) => c.unbrokenWeeks >= 4),
  n('UNBROKEN_WEEKS_III', 'Unbroken Weeks III', 'Epic', (c) => c.unbrokenWeeks >= 12, 'Unbroken'),
  n('PLANNED_HUNTER', 'Planned Hunter', 'Rare', (c) => c.plansBeforeWindow >= 20),
  n('FIRST_BLOOD', 'First Blood', 'Common', (c) => c.questsCompleted >= 1),
  n('THE_WEAKEST_HUNTER', 'The Weakest Hunter', 'Common', (c) => c.onboardingComplete, 'Awakened'),
  n('UNSTOPPABLE', 'Unstoppable', 'Common', (c) => c.bestHunterStreak >= 7),
  n('RELENTLESS', 'Relentless', 'Epic', (c) => c.bestHunterStreak >= 30, 'Relentless'),
  n('ARISE', 'Arise', 'Common', (c) => c.arises >= 1),
  n('DOUBLE_DUNGEON', 'Double Dungeon', 'Rare', (c) => c.doubleDungeons >= 1),
  n('IRON_BODY_I', 'Iron Body I', 'Common', (c) => c.standardWorkouts >= 20),
  n('IRON_BODY_II', 'Iron Body II', 'Rare', (c) => c.standardWorkouts >= 100),
  n('IRON_BODY_III', 'Iron Body III', 'Epic', (c) => c.standardWorkouts >= 300, 'Iron Body'),
  n('PROBLEM_SOLVER_I', 'Problem Solver I', 'Common', (c) => c.problemsSolved >= 100),
  n('PROBLEM_SOLVER_II', 'Problem Solver II', 'Rare', (c) => c.problemsSolved >= 300),
  n('PROBLEM_SOLVER_III', 'Problem Solver III', 'Epic', (c) => c.problemsSolved >= 500),
  n('LONE_SOLVER', 'Lone Solver', 'Rare', (c) => c.independentMediums >= 50, 'Solo Player'),

  // 30 calendar days with no revenge trade AND at least 15 logged sessions in that span,
  // so a quiet month with no trading cannot earn it.
  n('EMOTIONLESS_HUNTER', 'Emotionless Hunter', 'Rare',
    (c) => c.daysWithoutRevenge >= 30 && c.sessionsInLast30Days >= 15, 'Emotionless'),

  n('WORDSMITH_I', 'Wordsmith I', 'Common', (c) => c.wordsAtRetention >= 100),
  n('WORDSMITH_II', 'Wordsmith II', 'Rare', (c) => c.wordsAtRetention >= 500),
  n('WORDSMITH_III', 'Wordsmith III', 'Epic', (c) => c.wordsAtRetention >= 1000, 'Silver Tongue'),

  n('SHARP_MIND', 'Sharp Mind', 'Rare', (c) => c.bestTimedAptitudePct >= 90),

  n('BALANCED_HUNTER', 'Balanced Hunter', 'Rare', (c) => allAtLeast(c.ranks, 'D')),
  n('MONARCHS_DOMAIN', "Monarch's Domain", 'Epic', (c) => allAtLeast(c.ranks, 'B'), 'Monarch'),
];

/** The conditions exactly as PRD 7.3 words them, for the Achievements board. */
export const ACHIEVEMENT_CONDITION: Record<string, string> = {
  MASTER_OF_DISCIPLINE: 'Discipline streak reaches 30 sessions',
  EMOTIONLESS_HUNTER: '30 calendar days with no revenge trade and at least 15 logged sessions',
  RULE_KEEPER: '20 Clean sessions, every rule Yes',
  PATIENT_HUNTER_I: 'A disciplined abstention that earned Patient Hunter credit',
  PATIENT_HUNTER_II: '10 abstentions with Patient Hunter credit',
  PATIENT_HUNTER_III: '25 abstentions with Patient Hunter credit',
  UNBROKEN_WEEKS_I: 'An Unbroken Blade week',
  UNBROKEN_WEEKS_II: '4 Unbroken Blade weeks',
  UNBROKEN_WEEKS_III: '12 Unbroken Blade weeks',
  PLANNED_HUNTER: '20 pre-session plans saved before the window',
  FIRST_BLOOD: 'First quest completed',
  THE_WEAKEST_HUNTER: 'Onboarding and baselines complete',
  UNSTOPPABLE: 'Hunter streak of 7 days',
  RELENTLESS: 'Hunter streak of 30 days',
  ARISE: 'Streak restored with a recovery quest',
  DOUBLE_DUNGEON: 'Every active quest at Bonus on one day',
  IRON_BODY_I: '20 Standard workouts',
  IRON_BODY_II: '100 Standard workouts',
  IRON_BODY_III: '300 Standard workouts',
  WORDSMITH_I: '100 words at 75% retention or better',
  WORDSMITH_II: '500 words at 75% retention or better',
  WORDSMITH_III: '1,000 words at 75% retention or better',
  PROBLEM_SOLVER_I: '100 problems',
  PROBLEM_SOLVER_II: '300 problems',
  PROBLEM_SOLVER_III: '500 problems',
  LONE_SOLVER: '50 Mediums solved independently',
  SHARP_MIND: 'A timed aptitude test at 90% or better',
  BALANCED_HUNTER: 'All five attributes at D-Rank or higher',
  MONARCHS_DOMAIN: 'All five attributes at B-Rank or higher',
};

export type AchievementStatus = 'valid' | 'historically_invalidated' | 'restored';
export interface UnlockRecord { code: string; unlockedOn: string; status: AchievementStatus; history: { status: AchievementStatus; on: string; cause?: string }[] }

/** New unlocks to pay (each code once ever, regardless of later status). */
export function newUnlocks(c: Counters, unlocked: Record<string, UnlockRecord>): AchievementDef[] {
  return ACHIEVEMENTS.filter((a) => !unlocked[a.code] && a.unlock(c));
}

/**
 * Status track after a recalculation (D29, D34): criteria that no longer hold → historically_invalidated;
 * met again later → restored. Never deletes, never pays again.
 */
export function reconcileStatuses(c: Counters, unlocked: Record<string, UnlockRecord>, on: string, cause?: string): Record<string, UnlockRecord> {
  const out = structuredClone(unlocked);
  for (const def of ACHIEVEMENTS) {
    const rec = out[def.code];
    if (!rec) continue;
    const holds = (def.holds ?? def.unlock)(c);
    if (!holds && rec.status !== 'historically_invalidated') {
      rec.status = 'historically_invalidated';
      rec.history.push({ status: rec.status, on, ...(cause ? { cause } : {}) });
    } else if (holds && rec.status === 'historically_invalidated') {
      rec.status = 'restored';
      rec.history.push({ status: rec.status, on, ...(cause ? { cause } : {}) });
    }
  }
  return out;
}
