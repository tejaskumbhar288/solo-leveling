import { describe, expect, it } from 'vitest';
import {
  localDayOf, zonedInstant, finalizationInstant, dayTypeOf, DEFAULT_CONFIG, weekStart, inWindow,
  dailyHunterXp, divRoundHalfUp, levelFromTotal, hunterRank, statOf, strAxp, intAxp, comAxp, anaAxp, disAxp,
  classifySession, detectOverrun, slippageCents, attributeRank,
} from '../src';
import type { Attr, Tier } from '../src';
import { cleanReport, noTradeReport, withAnswer } from './helpers';

const IST = 'Asia/Kolkata';
const at = (day: string, hhmm: string) => zonedInstant(day, hhmm, IST);
const all = (t: Tier, dis: Tier = t): Record<Attr, Tier> => ({ STR: t, COM: t, INT: t, ANA: t, DIS: dis });

describe('calendar: 03:00 IST reset (6.1, NFR-05)', () => {
  it('AC-35: Monday journal submitted 01:30 Tuesday belongs to Monday', () => {
    expect(localDayOf(at('2026-12-01', '01:30'), IST)).toBe('2026-11-30');
  });
  it('02:59 is the previous day, 03:00 starts the new day', () => {
    expect(localDayOf(at('2026-12-01', '02:59'), IST)).toBe('2026-11-30');
    expect(localDayOf(at('2026-12-01', '03:00'), IST)).toBe('2026-12-01');
  });
  it('IST instant maps to UTC correctly (+05:30)', () => {
    expect(new Date(at('2026-12-01', '03:00')).toISOString()).toBe('2026-11-30T21:30:00.000Z');
  });
  it('day D finalizes at 03:00 on D+2; Friday finalizes at Sunday 03:00', () => {
    expect(new Date(finalizationInstant('2026-12-04', DEFAULT_CONFIG)).toISOString()).toBe('2026-12-05T21:30:00.000Z');
  });
  it('day templates: Mon–Fri trading, Sat, Sun, holiday, rest', () => {
    expect(dayTypeOf('2026-12-01', DEFAULT_CONFIG)).toBe('trading');
    expect(dayTypeOf('2026-12-05', DEFAULT_CONFIG)).toBe('saturday');
    expect(dayTypeOf('2026-12-06', DEFAULT_CONFIG)).toBe('sunday');
    expect(dayTypeOf('2026-12-25', { ...DEFAULT_CONFIG, holidays: ['2026-12-25'] })).toBe('holiday');
    expect(dayTypeOf('2026-12-01', DEFAULT_CONFIG, true)).toBe('rest');
    expect(weekStart('2026-12-06')).toBe('2026-11-30');
  });
  it('trading window 17:00–20:00 IST; 20:25 is outside (AC-07)', () => {
    expect(inWindow(at('2026-12-01', '18:10'), DEFAULT_CONFIG)).toBe(true);
    expect(inWindow(at('2026-12-01', '20:25'), DEFAULT_CONFIG)).toBe(false);
  });
});

describe('Hunter XP (3.3, OD-1)', () => {
  it('AC-32: all Standard with a 5-day streak = 173', () => expect(dailyHunterXp(all(2), 5).total).toBe(173));
  it('AC-33: all Bonus with a 30+ streak = 258 (ceiling)', () => expect(dailyHunterXp(all(3), 30).total).toBe(258));
  it('all Minimum with a 9-day streak = 77', () => expect(dailyHunterXp(all(1), 9).total).toBe(77));
  it('revenge day, others Standard, 16-day streak = 115', () => expect(dailyHunterXp(all(2, 0), 16).total).toBe(115));
  it('AC-49: 165 × 1.05 = 173.25 → 173', () => {
    const r = dailyHunterXp(all(2), 3);
    expect(r.base + r.clear).toBe(165);
    expect(r.total).toBe(173);
  });
  it('AC-50: exactly .5 rounds up', () => {
    expect(divRoundHalfUp(1050, 100)).toBe(11);
    expect(divRoundHalfUp(15250, 100)).toBe(153);
    expect(divRoundHalfUp(17325, 100)).toBe(173);
  });
  it('day-total example from the System window: 165 × 1.15 = 189.75 → 190', () => expect(dailyHunterXp(all(2), 26).total).toBe(190));
});

describe('levels, stats, ranks (4.1–4.4)', () => {
  it('level thresholds match the PRD table', () => {
    expect(levelFromTotal(1620).level).toBe(10);
    expect(levelFromTotal(1619).level).toBe(9);
    expect(levelFromTotal(7920).level).toBe(25);
    expect(levelFromTotal(106920).level).toBe(100);
    expect(levelFromTotal(5376).level).toBe(20);
  });
  it('stat = 10 + floor(√AXP)', () => {
    expect(statOf(0)).toBe(10);
    expect(statOf(900)).toBe(40);
    expect(statOf(10000)).toBe(110);
  });
  it('AC-34: all others B, DIS C → Hunter Rank C capped by DIS', () => {
    expect(hunterRank(60, { STR: 'B', COM: 'B', INT: 'B', ANA: 'B', DIS: 'C' })).toEqual({ rank: 'C', cap: 'DIS' });
  });
  it('PRD example: Level 50, INT B, others C, DIS D → D', () => {
    expect(hunterRank(50, { STR: 'C', COM: 'C', INT: 'B', ANA: 'C', DIS: 'D' }).rank).toBe('D');
  });
  it('attribute rank needs AXP, gates and (from C) a trial; never drops', () => {
    expect(attributeRank('E', 650, () => true, () => false)).toBe('D');
    expect(attributeRank('D', 2500, () => true, () => false)).toBe('D');
    expect(attributeRank('D', 2500, () => true, () => true)).toBe('C');
    expect(attributeRank('C', 10, () => false, () => false)).toBe('C');
  });
});

describe('AXP formulas (4.1)', () => {
  it('STR: 60 min moderate = 40; capped at 90 minutes and 90 AXP', () => {
    expect(strAxp([{ minutes: 60, intensity: 'moderate' }])).toBe(40);
    expect(strAxp([{ minutes: 200, intensity: 'hard' }])).toBe(90);
  });
  it('INT: Medium independent 8, hint 4.8, solution 2; rank C halves Easy', () => {
    expect(intAxp([{ difficulty: 'M', independence: 'independent', isRevision: false }], 'E')).toBe(8);
    expect(intAxp([{ difficulty: 'E', independence: 'independent', isRevision: false }], 'C')).toBe(2);
    expect(intAxp([{ difficulty: 'M', independence: 'independent', isRevision: true }], 'E')).toBe(4);
  });
  it('COM and ANA', () => {
    expect(comAxp({ newWords: 5, correctReviews: 5, grammarAccuracyPct: 80, rewrites: 3 })).toBe(29);
    expect(anaAxp([{ correctByLevel: [10, 0, 0], attempted: 10 }], 'E')).toBe(36);
  });
  it('DIS: clean 30, plan +5, minor 15, violation 0, review Std 20; cap 35', () => {
    expect(disAxp({ outcome: 'clean', planBeforeWindow: true, studyTier: 0, reviewTier: 0 })).toBe(35);
    expect(disAxp({ outcome: 'minor', planBeforeWindow: false, studyTier: 0, reviewTier: 0 })).toBe(15);
    expect(disAxp({ outcome: 'violation', planBeforeWindow: true, studyTier: 0, reviewTier: 0 })).toBe(0);
    expect(disAxp({ outcome: null, planBeforeWindow: false, studyTier: 0, reviewTier: 2 })).toBe(20);
  });
});

describe('session classification (5.3–5.4)', () => {
  const cls = (r: Parameters<typeof classifySession>[0], max = false) => classifySession(r, 2000, max);
  it('AC-01: profitable revenge trade is a Violation and counts revenge', () => {
    const c = cls(withAnswer(cleanReport({ trades: [{ plannedDollarSlCents: 1500, exitType: 'target', pnlCents: 4000 }] }), 'R5', false));
    expect(c.status).toBe('violation');
    expect(c.revenge).toBe(true);
  });
  it('AC-02: losing trade with every rule followed is Clean', () => expect(cls(cleanReport()).outcome).toBe('clean'));
  it('AC-03/04: patient abstentions earn Patient Hunter credit', () => {
    expect(cls(noTradeReport('no_valid_setup')).patientCredit).toBe(true);
    expect(cls(noTradeReport('conditions_unclear')).patientCredit).toBe(true);
  });
  it('AC-05: other reasons are disciplined without credit', () => {
    const c = cls(noTradeReport('other'));
    expect(c.outcome).toBe('abstention');
    expect(c.patientCredit).toBe(false);
  });
  it('AC-06: hesitation makes a Minor slip without credit', () => {
    const c = cls(noTradeReport('no_valid_setup', true));
    expect(c.outcome).toBe('minor');
    expect(c.patientCredit).toBe(false);
  });
  it('AC-07: R1 = No is a Violation', () => expect(cls(withAnswer(cleanReport(), 'R1', false)).status).toBe('violation'));
  it('AC-08: no report on an eligible day is Unverified', () => expect(cls(null).status).toBe('unverified'));
  it('AC-17/18/19: R3a on the planned Dollar SL', () => {
    expect(cls(cleanReport({ trades: [{ plannedDollarSlCents: 1800, exitType: 'stop' }] })).status).toBe('disciplined');
    expect(cls(cleanReport({ trades: [{ plannedDollarSlCents: 2400, exitType: 'stop' }] })).brokenMajor).toContain('R3a');
    expect(cls(cleanReport({ trades: [{ plannedDollarSlCents: 1200, exitType: 'stop' }] })).status).toBe('disciplined');
  });
  it('AC-20/AC-56: widened or removed stop (R3b = No) is a Violation', () => expect(cls(withAnswer(cleanReport(), 'R3b', false)).riskViolation).toBe(true));
  it('AC-53: slippage alone is not a violation; it is recorded', () => {
    const t = { plannedDollarSlCents: 1800, actualLossCents: 2100, exitType: 'stop' as const };
    expect(cls(cleanReport({ trades: [t] })).outcome).toBe('clean');
    expect(slippageCents(t)).toBe(300);
  });
  it('AC-54: slippage overrun is recorded, not a violation', () => {
    const trades = [{ plannedDollarSlCents: 2000, actualLossCents: 2200, exitType: 'stop' as const }, { plannedDollarSlCents: 2000, actualLossCents: 2200, exitType: 'stop' as const }];
    expect(detectOverrun(trades, 4000)).toEqual({ amountOverCents: 400, slippageContributed: true });
    expect(cls(cleanReport({ trades }), true).status).toBe('disciplined');
  });
  it('AC-55/AC-68: a trade after the overrun is an R6 Violation', () => {
    const c = cls(cleanReport({ trades: [{ plannedDollarSlCents: 1000, exitType: 'stop', enteredAfterOverrun: true }] }), true);
    expect(c.brokenMajor).toContain('R6');
  });
  it('AC-70 / D33: trading with an outstanding risk review is a risk-management violation, no new rule ID', () => {
    const c = cls(cleanReport({ riskControlBypass: true }));
    expect(c.status).toBe('violation');
    expect(c.riskViolation).toBe(true);
    expect(c.brokenMajor).toEqual([]);
  });
  it('AC-21: R3c is inactive while max daily loss is Not set', () => {
    expect(cls(withAnswer(cleanReport(), 'R3c', false), false).status).toBe('disciplined');
    expect(cls(withAnswer(cleanReport(), 'R3c', false), true).status).toBe('violation');
  });
  it('missing journal is a Minor slip', () => expect(cls(cleanReport({ journal: false })).outcome).toBe('minor'));
});
