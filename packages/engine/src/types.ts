// Shared domain types. Source of truth: PRD v1.2 rev 153.

export const ATTRS = ['STR', 'COM', 'INT', 'ANA', 'DIS'] as const;
export type Attr = (typeof ATTRS)[number];
export const NON_DIS = ['STR', 'COM', 'INT', 'ANA'] as const;
export type NonDisAttr = (typeof NON_DIS)[number];

export const RANKS = ['E', 'D', 'C', 'B', 'A', 'S'] as const;
export type Rank = (typeof RANKS)[number];
export const rankIndex = (r: Rank): number => RANKS.indexOf(r);
export const rankAt = (i: number): Rank => RANKS[Math.max(0, Math.min(5, i))] as Rank;

/** 0 = not reached, 1 = Minimum, 2 = Standard, 3 = Bonus */
export type Tier = 0 | 1 | 2 | 3;

/** Local calendar day after the 03:00 reset, 'YYYY-MM-DD'. */
export type LocalDay = string;

export type DayType = 'trading' | 'saturday' | 'sunday' | 'holiday' | 'rest';

export type SessionStatus = 'disciplined' | 'violation' | 'unverified';
export type SessionOutcome = 'clean' | 'abstention' | 'minor' | 'violation' | 'unverified';

export interface DayConfig {
  tz: string;            // IANA, default Asia/Kolkata
  resetTime: string;     // 'HH:MM', default '03:00'
  tradingWeekdays: number[]; // ISO weekday 1=Mon..7=Sun, default [1..5]
  windowStart: string;   // '17:00'
  windowEnd: string;     // '20:00'
  holidays: LocalDay[];
}

export const DEFAULT_CONFIG: DayConfig = {
  tz: 'Asia/Kolkata',
  resetTime: '03:00',
  tradingWeekdays: [1, 2, 3, 4, 5],
  windowStart: '17:00',
  windowEnd: '20:00',
  holidays: [],
};
