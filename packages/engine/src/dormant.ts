// Dormant attributes and the revival bonus (PRD 6.7). There is NO decay: stats and ranks
// never decrease. Dormancy only dims a panel and makes the first quest back worth +15.
import { ATTRS } from './types';
import type { Attr, LocalDay } from './types';

/** An attribute with 0 AXP for this many consecutive ACTIVE days becomes Dormant. */
export const DORMANT_AFTER_ACTIVE_DAYS = 4;
/** The first quest completed in a dormant attribute pays this, outside the daily ceiling (7.2). */
export const REVIVAL_XP = 15;

export interface DormantState {
  /** Consecutive active days with 0 AXP, per attribute. */
  idleDays: Record<Attr, number>;
  dormant: Record<Attr, boolean>;
  dormantSince: Record<Attr, LocalDay | null>;
}

export const initialDormant = (): DormantState => ({
  idleDays: { STR: 0, COM: 0, INT: 0, ANA: 0, DIS: 0 },
  dormant: { STR: false, COM: false, INT: false, ANA: false, DIS: false },
  dormantSince: { STR: null, COM: null, INT: null, ANA: null, DIS: null },
});

export interface DormantUpdate {
  next: DormantState;
  /** Attributes revived today; each pays REVIVAL_XP once. */
  revived: Attr[];
  /** Attributes that became dormant today, for the System notice. */
  becameDormant: Attr[];
}

/**
 * Advance dormancy by one finalized day.
 *
 * A REST DAY is not an active day: it freezes dormancy exactly as it freezes streaks (6.3),
 * so a deliberate rest never pushes an attribute towards Dormant.
 */
export function updateDormant(prev: DormantState, day: LocalDay, axpToday: Record<Attr, number>, isActiveDay: boolean): DormantUpdate {
  const next: DormantState = {
    idleDays: { ...prev.idleDays },
    dormant: { ...prev.dormant },
    dormantSince: { ...prev.dormantSince },
  };
  if (!isActiveDay) return { next, revived: [], becameDormant: [] };

  const revived: Attr[] = [];
  const becameDormant: Attr[] = [];

  for (const a of ATTRS) {
    if ((axpToday[a] ?? 0) > 0) {
      if (next.dormant[a]) {
        revived.push(a);
        next.dormant[a] = false;
        next.dormantSince[a] = null;
      }
      next.idleDays[a] = 0;
    } else {
      next.idleDays[a] += 1;
      if (!next.dormant[a] && next.idleDays[a] >= DORMANT_AFTER_ACTIVE_DAYS) {
        next.dormant[a] = true;
        next.dormantSince[a] = day;
        becameDormant.push(a);
      }
    }
  }
  return { next, revived, becameDormant };
}
