// Achievements (PRD 7.3) with status history (D29, D34). Rewards are paid once per code, ever.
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
}

export const initialCounters = (): Counters => ({
  questsCompleted: 0, cleanSessions: 0, patientCredits: 0, plansBeforeWindow: 0, unbrokenWeeks: 0,
  standardWorkouts: 0, problemsSolved: 0, independentMediums: 0, arises: 0, doubleDungeons: 0,
  bestHunterStreak: 0, bestDisciplineStreak: 0, currentDisciplineStreak: 0, onboardingComplete: false,
});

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
];
// Not yet wired (need data from later slices): Emotionless Hunter, Wordsmith I–III, Sharp Mind,
// Balanced Hunter, Monarch's Domain. Tracked in CHECKLIST.md.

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
