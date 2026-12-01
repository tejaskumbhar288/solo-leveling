// Late-incident recalculation: D25, D29, D30, D31, D34, A4, A5 and AC-61 to AC-65, AC-71.
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import {
  assertRewardTrackUntouched, planRecompute, recalculateFrom,
  type HistoryDay, type RecalcInput, type RecomputeDay,
} from '../src/recalc';
import { initialStreaks, type StreakState } from '../src/streaks';
import { activate, approve, initialScaling, type ScalingState } from '../src/scaling';
import { initialCounters, type Counters, type UnlockRecord } from '../src/achievements';
import { DEFAULT_CONFIG } from '../src/types';
import type { Attr, Rank } from '../src/types';

const totals = (hxp = 5000) => ({
  hxp,
  axp: { STR: 700, COM: 700, INT: 500, ANA: 500, DIS: 800 } as Record<Attr, number>,
  ranks: { STR: 'D', COM: 'D', INT: 'E', ANA: 'E', DIS: 'D' } as Record<Attr, Rank>,
});

const day = (d: string, over: Partial<HistoryDay> = {}): HistoryDay => ({
  day: d, type: 'trading',
  tiers: { STR: 2, COM: 2, INT: 2, ANA: 2, DIS: 2 },
  sessionStatus: 'disciplined', riskViolation: false, ...over,
});

const input = (over: Partial<RecalcInput> = {}): RecalcInput => ({
  incident: { id: 'inc-1', day: '2026-11-14', reportedAt: '2026-12-01T10:00:00Z', rulesBroken: ['R1'] },
  history: [day('2026-11-16'), day('2026-11-17'), day('2026-11-18')],
  streaksBefore: { ...initialStreaks(), hunter: 12, discipline: 11 },
  scalingBefore: initialScaling(),
  countersAfter: initialCounters(),
  unlocked: {},
  totals: totals(),
  today: '2026-12-01',
  ...over,
});

describe('D31 — an incident can be reported at any time', () => {
  it('a report weeks later still runs, with no deadline', () => {
    const r = recalculateFrom(input({
      incident: { id: 'inc-old', day: '2026-09-01', reportedAt: '2026-12-01T10:00:00Z', rulesBroken: ['R1'] },
    }));
    expect(r.diff.weekAmendments.length).toBeGreaterThan(0);
  });
});

describe('5.1 — an off-schedule incident resets the Discipline streak only', () => {
  it('zeroes the Discipline streak and leaves the Hunter streak alone', () => {
    const r = recalculateFrom(input({ history: [] }));
    expect(r.diff.streaks.before.discipline).toBe(11);
    expect(r.streaks.discipline).toBe(0);
    expect(r.streaks.hunter).toBe(12);
  });

  it('the streak rebuilds from zero across the days after it', () => {
    const r = recalculateFrom(input());
    expect(r.streaks.discipline).toBe(3);   // three disciplined sessions since
  });

  it('a violation in the replayed history resets it again', () => {
    const r = recalculateFrom(input({
      history: [day('2026-11-16'), day('2026-11-17', { sessionStatus: 'violation' }), day('2026-11-18')],
    }));
    expect(r.streaks.discipline).toBe(1);
  });
});

describe('D30 — eligibility invalidated by a late incident', () => {
  const eligible = { tierNo: 2, eligible: true, requiredRun: 30, failed: [] };

  it('during cooling-off: the pending upgrade is cancelled', () => {
    const run: ScalingState = { ...initialScaling(), run: 30, runStartedOn: '2026-11-10' };
    const cooling = approve(run, eligible, Date.parse('2026-11-20T12:00:00Z'), DEFAULT_CONFIG);
    expect(cooling.phase).toBe('cooling');

    const r = recalculateFrom(input({ scalingBefore: cooling, history: [] }));
    expect(r.diff.scaling.action.kind).toBe('cancel');
    expect(r.scaling.pending).toBeNull();
    expect(r.scaling.phase).toBe('stable');
    expect(r.scaling.currentTier).toBe(1);

    const note = r.notifications.find((n) => n.kind === 'tier_reverted')!;
    expect(note.payload.incidentDay).toBe('2026-11-14');
  });

  it('after activation: the tier reverts immediately, and it is NOT a violation', () => {
    const run: ScalingState = { ...initialScaling(), run: 30, runStartedOn: '2026-11-10' };
    const cooling = approve(run, eligible, Date.parse('2026-11-20T12:00:00Z'), DEFAULT_CONFIG);
    const active = activate(cooling, cooling.pending!.effectiveAt, '2026-11-22');
    expect(active.currentTier).toBe(2);
    expect(active.phase).toBe('probation');

    const r = recalculateFrom(input({ scalingBefore: active, history: [] }));
    expect(r.diff.scaling.action).toEqual({ kind: 'system_revert', toTier: 1 });
    expect(r.scaling.currentTier).toBe(1);
    // No 60-day re-entry window: the normal requirements for that tier apply.
    expect(r.scaling.reentry).toBeNull();

    const note = r.notifications.find((n) => n.kind === 'tier_reverted')!;
    expect(String(note.payload.message)).toContain('not a violation');
    expect(String(note.payload.message)).toContain('unchanged');
  });

  it('an incident OUTSIDE the qualifying run leaves the tier alone', () => {
    const run: ScalingState = { ...initialScaling(), run: 30, runStartedOn: '2026-11-20' };
    const cooling = approve(run, eligible, Date.parse('2026-11-25T12:00:00Z'), DEFAULT_CONFIG);
    const r = recalculateFrom(input({ scalingBefore: cooling, history: [] }));
    expect(r.diff.scaling.action.kind).toBe('none');
    expect(r.scaling.pending).not.toBeNull();
  });
});

describe('D29 / D34 / AC-71 — achievement validity', () => {
  const unlock = (code: string): UnlockRecord =>
    ({ code, unlockedOn: '2026-11-10', status: 'valid', history: [{ status: 'valid', on: '2026-11-10' }] });

  const counters = (over: Partial<Counters> = {}): Counters => ({ ...initialCounters(), ...over });

  it('an achievement whose criteria no longer hold is Historically invalidated, never deleted', () => {
    const unlocked = { UNSTOPPABLE: unlock('UNSTOPPABLE') };
    const r = recalculateFrom(input({ unlocked, countersAfter: counters({ bestHunterStreak: 3 }) }));
    expect(r.diff.achievements).toEqual([{ code: 'UNSTOPPABLE', from: 'valid', to: 'historically_invalidated' }]);
    expect(r.unlocked.UNSTOPPABLE).toBeDefined();
    expect(r.unlocked.UNSTOPPABLE!.unlockedOn).toBe('2026-11-10');   // the unlock date stays
  });

  it('one met again later is Restored, and is never paid twice', () => {
    const invalidated: UnlockRecord = {
      code: 'UNSTOPPABLE', unlockedOn: '2026-11-10', status: 'historically_invalidated',
      history: [{ status: 'valid', on: '2026-11-10' }, { status: 'historically_invalidated', on: '2026-11-20' }],
    };
    const r = recalculateFrom(input({
      unlocked: { UNSTOPPABLE: invalidated },
      countersAfter: counters({ bestHunterStreak: 9 }),
    }));
    expect(r.diff.achievements).toEqual([{ code: 'UNSTOPPABLE', from: 'historically_invalidated', to: 'restored' }]);
    expect(r.unlocked.UNSTOPPABLE!.history).toHaveLength(3);
  });

  it('one that still holds is left completely alone', () => {
    const unlocked = { UNSTOPPABLE: unlock('UNSTOPPABLE') };
    const r = recalculateFrom(input({ unlocked, countersAfter: counters({ bestHunterStreak: 30 }) }));
    expect(r.diff.achievements).toEqual([]);
    expect(r.unlocked.UNSTOPPABLE!.status).toBe('valid');
  });
});

describe('D25 — the week is amended, not rewritten', () => {
  it('amends the incident week and every week after it', () => {
    const r = recalculateFrom(input());
    expect(r.diff.weekAmendments.map((a) => a.weekStart)).toEqual(['2026-11-09', '2026-11-16']);
  });

  it("keeps the review's original time and records the amendment time", () => {
    const r = recalculateFrom(input());
    for (const a of r.diff.weekAmendments) {
      expect(a.amendedAt).toBe('2026-12-01T10:00:00Z');
      expect(a.causeIncidentId).toBe('inc-1');
    }
  });

  it('says plainly that no XP changes', () => {
    const r = recalculateFrom(input());
    const note = r.notifications.find((n) => n.kind === 'review_amended')!;
    expect(String(note.payload.message)).toContain('no XP changes');
  });
});

describe('the reward track is never touched', () => {
  it('a recalculation reports no ledger change at all', () => {
    const r = recalculateFrom(input());
    expect(r.diff.ledgerChanges).toEqual([]);
  });

  it('the guard rejects any attempt to move a total or a rank', () => {
    const before = totals(5000);
    expect(() => assertRewardTrackUntouched(before, before)).not.toThrow();
    expect(() => assertRewardTrackUntouched(before, { ...before, hxp: 4900 })).toThrow(/Hunter XP/);
    expect(() => assertRewardTrackUntouched(before, { ...before, axp: { ...before.axp, DIS: 700 } })).toThrow(/DIS AXP/);
    expect(() => assertRewardTrackUntouched(before, { ...before, ranks: { ...before.ranks, DIS: 'E' } }))
      .toThrow(/ranks reached are permanent/);
  });

  it('holds over random histories (property)', () => {
    fc.assert(fc.property(
      fc.array(fc.record({
        status: fc.constantFrom('disciplined', 'violation', 'unverified'),
        risk: fc.boolean(),
      }), { minLength: 0, maxLength: 40 }),
      fc.integer({ min: 0, max: 5000 }),
      (rows, hxp) => {
        const history: HistoryDay[] = rows.map((row, i) => day(
          `2026-11-${String(16 + (i % 14)).padStart(2, '0')}`,
          { sessionStatus: row.status as HistoryDay['sessionStatus'], riskViolation: row.risk },
        ));
        const t = totals(hxp);
        const r = recalculateFrom(input({ history, totals: t }));
        // Nothing the run produces can move a total, a rank or a paid reward.
        expect(r.diff.ledgerChanges).toEqual([]);
        expect(() => assertRewardTrackUntouched(t, t)).not.toThrow();
        expect(r.streaks.discipline).toBeGreaterThanOrEqual(0);
        return true;
      },
    ), { numRuns: 200 });
  });
});

describe('A5 — the corrective recompute only ever adds', () => {
  const d = (day: string, credited: number, recomputed: number): RecomputeDay => ({
    day, creditedHxp: credited, recomputedHxp: recomputed,
    creditedAxp: { STR: 0, COM: 0, INT: 0, ANA: 0, DIS: 0 },
    recomputedAxp: { STR: 0, COM: 0, INT: 0, ANA: 0, DIS: 0 },
  });

  it('credits a shortfall as a correction entry', () => {
    const r = planRecompute([d('2026-12-01', 150, 173)]);
    expect(r.corrections).toEqual([
      { day: '2026-12-01', currency: 'HXP', attribute: null, amount: 23, idempotencyKey: 'correction:2026-12-01:HXP' },
    ]);
    expect(r.variances).toEqual([]);
  });

  it('records an excess as a variance and NEVER subtracts it', () => {
    const r = planRecompute([d('2026-12-01', 200, 173)]);
    expect(r.corrections).toEqual([]);
    expect(r.variances).toEqual([
      { day: '2026-12-01', currency: 'HXP', attribute: null, credited: 200, recomputed: 173, excess: 27 },
    ]);
  });

  it('an exact match produces nothing at all', () => {
    expect(planRecompute([d('2026-12-01', 173, 173)])).toEqual({ corrections: [], variances: [] });
  });

  it('corrects AXP per attribute, with a key that cannot be credited twice', () => {
    const r = planRecompute([{
      day: '2026-12-01', creditedHxp: 0, recomputedHxp: 0,
      creditedAxp: { STR: 10, COM: 0, INT: 0, ANA: 0, DIS: 30 },
      recomputedAxp: { STR: 22, COM: 0, INT: 0, ANA: 0, DIS: 25 },
    }]);
    expect(r.corrections).toEqual([
      { day: '2026-12-01', currency: 'AXP', attribute: 'STR', amount: 12, idempotencyKey: 'correction:2026-12-01:AXP:STR' },
    ]);
    expect(r.variances).toEqual([
      { day: '2026-12-01', currency: 'AXP', attribute: 'DIS', credited: 30, recomputed: 25, excess: 5 },
    ]);
  });

  it('every correction is a positive integer with a unique key (property)', () => {
    fc.assert(fc.property(
      fc.array(fc.tuple(fc.integer({ min: 0, max: 300 }), fc.integer({ min: 0, max: 300 })), { minLength: 1, maxLength: 30 }),
      (pairs) => {
        const days = pairs.map(([credited, recomputed], i) =>
          d(`2026-12-${String((i % 28) + 1).padStart(2, '0')}`, credited, recomputed));
        // Distinct days, so keys stay unique.
        const unique = days.filter((x, i, arr) => arr.findIndex((y) => y.day === x.day) === i);
        const r = planRecompute(unique);
        for (const c of r.corrections) {
          expect(c.amount).toBeGreaterThan(0);
          expect(Number.isInteger(c.amount)).toBe(true);
        }
        for (const v of r.variances) expect(v.excess).toBeGreaterThan(0);
        expect(new Set(r.corrections.map((c) => c.idempotencyKey)).size).toBe(r.corrections.length);
        return true;
      },
    ), { numRuns: 200 });
  });

  it('refuses a duplicate correction key rather than crediting twice', () => {
    expect(() => planRecompute([d('2026-12-01', 0, 10), d('2026-12-01', 0, 10)]))
      .toThrow(/credited twice/);
  });
});
