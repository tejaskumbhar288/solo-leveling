// Day bucketing (PRD 6.1, NFR-05, ADR-007). Pure: no Date.now() anywhere.
import type { DayConfig, DayType, LocalDay } from './types';

const pad = (n: number, w = 2) => String(n).padStart(w, '0');
const minutesOf = (hhmm: string): number => {
  const [h, m] = hhmm.split(':').map(Number);
  return (h ?? 0) * 60 + (m ?? 0);
};

interface Wall { y: number; mo: number; d: number; h: number; mi: number; s: number }

/** Wall-clock parts of an instant in a time zone. */
export function wallClock(instantMs: number, tz: string): Wall {
  const f = new Intl.DateTimeFormat('en-GB', {
    timeZone: tz, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', second: '2-digit',
  });
  const p: Record<string, number> = {};
  for (const part of f.formatToParts(new Date(instantMs))) {
    if (part.type !== 'literal') p[part.type] = Number(part.value);
  }
  return { y: p.year!, mo: p.month!, d: p.day!, h: p.hour!, mi: p.minute!, s: p.second! };
}

export const dayFromParts = (y: number, mo: number, d: number): LocalDay => `${pad(y, 4)}-${pad(mo)}-${pad(d)}`;

/** Add n calendar days to a LocalDay. */
export function addDays(day: LocalDay, n: number): LocalDay {
  const t = Date.UTC(+day.slice(0, 4), +day.slice(5, 7) - 1, +day.slice(8, 10)) + n * 86_400_000;
  const dt = new Date(t);
  return dayFromParts(dt.getUTCFullYear(), dt.getUTCMonth() + 1, dt.getUTCDate());
}

export function daysBetween(a: LocalDay, b: LocalDay): number {
  const ta = Date.UTC(+a.slice(0, 4), +a.slice(5, 7) - 1, +a.slice(8, 10));
  const tb = Date.UTC(+b.slice(0, 4), +b.slice(5, 7) - 1, +b.slice(8, 10));
  return Math.round((tb - ta) / 86_400_000);
}

/** ISO weekday 1=Mon..7=Sun. */
export function isoWeekday(day: LocalDay): number {
  const wd = new Date(Date.UTC(+day.slice(0, 4), +day.slice(5, 7) - 1, +day.slice(8, 10))).getUTCDay();
  return wd === 0 ? 7 : wd;
}

/** Monday of the Mon–Sun week containing day. */
export const weekStart = (day: LocalDay): LocalDay => addDays(day, 1 - isoWeekday(day));

/**
 * The local day an instant belongs to: wall-clock date in tz, minus one day if the
 * wall-clock time is before the reset (03:00). AC-35: Tue 01:30 belongs to Monday.
 */
export function localDayOf(instantMs: number, tz: string, resetTime = '03:00'): LocalDay {
  const w = wallClock(instantMs, tz);
  const day = dayFromParts(w.y, w.mo, w.d);
  return w.h * 60 + w.mi < minutesOf(resetTime) ? addDays(day, -1) : day;
}

/** Instant (ms) of a wall-clock time on a calendar date in tz. */
export function zonedInstant(day: LocalDay, hhmm: string, tz: string): number {
  const m = minutesOf(hhmm);
  const guess = Date.UTC(+day.slice(0, 4), +day.slice(5, 7) - 1, +day.slice(8, 10), Math.floor(m / 60), m % 60);
  // two passes handle the offset (and DST, where it exists)
  let t = guess;
  for (let i = 0; i < 2; i++) {
    const w = wallClock(t, tz);
    const asUtc = Date.UTC(w.y, w.mo - 1, w.d, w.h, w.mi, w.s);
    t = t - (asUtc - guess);
  }
  return t;
}

/** Day D starts at reset on D; it is editable through D+1 and finalizes at reset on D+2 (6.1). */
export const dayStartInstant = (day: LocalDay, c: Pick<DayConfig, 'tz' | 'resetTime'>) => zonedInstant(day, c.resetTime, c.tz);
export const finalizationInstant = (day: LocalDay, c: Pick<DayConfig, 'tz' | 'resetTime'>) =>
  zonedInstant(addDays(day, 2), c.resetTime, c.tz);
export const isFinalizable = (day: LocalDay, nowMs: number, c: Pick<DayConfig, 'tz' | 'resetTime'>) =>
  nowMs >= finalizationInstant(day, c);

/** The day template for a calendar day (3.1). Rest overrides everything. */
export function dayTypeOf(day: LocalDay, c: Pick<DayConfig, 'tradingWeekdays' | 'holidays'>, isRest = false): DayType {
  if (isRest) return 'rest';
  const wd = isoWeekday(day);
  if (wd === 6) return 'saturday';
  if (wd === 7) return 'sunday';
  if (c.holidays.includes(day) || !c.tradingWeekdays.includes(wd)) return 'holiday';
  return 'trading';
}

/** Eligible trading session days: scheduled weekday, not a holiday, not a declared rest day. */
export const isTradingDay = (day: LocalDay, c: Pick<DayConfig, 'tradingWeekdays' | 'holidays'>, isRest = false) =>
  dayTypeOf(day, c, isRest) === 'trading';

/** Is an instant inside the trading window of its local day? */
export function inWindow(instantMs: number, c: DayConfig): boolean {
  const day = localDayOf(instantMs, c.tz, c.resetTime);
  return instantMs >= zonedInstant(day, c.windowStart, c.tz) && instantMs <= zonedInstant(day, c.windowEnd, c.tz);
}
