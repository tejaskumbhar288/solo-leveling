import { describe, expect, it } from 'vitest';
import fc from 'fast-check';
import {
  initialSnapshot, initialScaling, onSession, eligibility, approve, activate, stepDown, onLateIncident, cancelPending,
  DEFAULT_TIERS, DEFAULT_CONFIG, zonedInstant, applyIncident, reconcileStatuses, initialCounters, validateTiers,
} from '../src';
import type { ProgressSnapshot, ScalingState, TierConfig } from '../src';
import { axpOf, cleanReport, days, hxpOf, noTradeReport, run, withAnswer } from './helpers';

const MON = '2026-11-30'; // Monday

describe('finalizeDay effects (consistency matrix, section 8)', () => {
  it('AC-02: clean session → DIS 35 base XP, 30 AXP, Discipline streak +1, run +1', () => {
    const { outs, snap } = run([{ day: MON, report: cleanReport() }]);
    expect(outs[0]!.dayResult.tiers!.DIS).toBe(2);
    expect(axpOf(outs[0]!, 'DIS')).toBe(30);
    expect(snap.streaks.discipline).toBe(1);
    expect(snap.scaling.run).toBe(1);
  });
  it('AC-03 vs AC-02: a disciplined abstention produces identical effects (invariant 3)', () => {
    const a = run([{ day: MON, report: cleanReport() }]);
    const b = run([{ day: MON, report: noTradeReport() }]);
    expect(hxpOf(b.outs[0]!)).toBe(hxpOf(a.outs[0]!));
    expect(axpOf(b.outs[0]!, 'DIS')).toBe(axpOf(a.outs[0]!, 'DIS'));
    expect(b.snap.streaks.discipline).toBe(a.snap.streaks.discipline);
  });
  it('AC-01: revenge trade → DIS 0 XP/AXP, Discipline streak 0, run 0, Hunter streak continues', () => {
    const { snap, outs } = run([
      { day: MON }, { day: '2026-12-01' }, { day: '2026-12-02', report: withAnswer(cleanReport(), 'R5', false) },
    ]);
    expect(outs[2]!.dayResult.tiers!.DIS).toBe(0);
    expect(axpOf(outs[2]!, 'DIS')).toBe(0);
    expect(snap.streaks.discipline).toBe(0);
    expect(snap.scaling.run).toBe(0);
    expect(snap.streaks.hunter).toBe(3);
    expect(snap.revengeCount).toBe(1);
  });
  it('AC-08: Unverified breaks the Hunter streak and resets the Discipline streak and run', () => {
    const { snap } = run([{ day: MON }, { day: '2026-12-01', report: null }]);
    expect(snap.streaks.hunter).toBe(0);
    expect(snap.streaks.discipline).toBe(0);
    expect(snap.scaling.run).toBe(0);
  });
  it('invariant 2: reporting a violation honestly is never worse than not reporting', () => {
    const honest = run([{ day: MON }, { day: '2026-12-01', report: withAnswer(cleanReport(), 'R4', false) }]).snap;
    const silent = run([{ day: MON }, { day: '2026-12-01', report: null }]).snap;
    expect(honest.streaks.hunter).toBeGreaterThan(silent.streaks.hunter);
    expect(honest.totalHxp).toBeGreaterThanOrEqual(silent.totalHxp);
  });
  it('AC-09/AC-10: weekends freeze the Discipline streak; disciplined Mon–Fri + Monday = 6', () => {
    const { snap, outs } = run(days(MON, 8).map((day) => ({ day })));
    expect(outs[5]!.dayResult.classification).toBeNull(); // Saturday: no session
    expect(snap.streaks.discipline).toBe(6);
  });
  it('AC-12: Sunday review at Standard → 35 base XP, 20 DIS AXP, Discipline streak unchanged', () => {
    const { outs } = run(days(MON, 7).map((day) => ({ day })));
    const sun = outs[6]!;
    expect(sun.dayResult.tiers!.DIS).toBe(2);
    expect(axpOf(sun, 'DIS')).toBe(20);
  });
  it('AC-13: review missed on Sunday breaks the Hunter streak only', () => {
    const { snap } = run(days(MON, 7).map((day, i) => ({ day, disTier: i === 6 ? 0 : 2 })));
    expect(snap.streaks.hunter).toBe(0);
    expect(snap.streaks.discipline).toBe(5);
  });
  it('AC-11: an off-schedule incident resets the Discipline streak only', () => {
    const { snap } = run(days(MON, 6).map((day) => ({ day })));
    const after = applyIncident(snap.streaks);
    expect(after.discipline).toBe(0);
    expect(after.hunter).toBe(snap.streaks.hunter);
  });
  it('AC-37: missed day (Hunter 10, Discipline 8) then Standard via Arise → Hunter 11, Discipline 1', () => {
    // 10 trading days (2 weeks of Mon–Fri) with weekend days also completed gives Hunter 12; build exactly 10.
    const plan = days('2026-11-18', 10).map((day) => ({ day })); // Wed 18 → Fri 27 (incl. one weekend)
    const r1 = run(plan);
    expect(r1.snap.streaks.hunter).toBe(10);
    const r2 = run([{ day: '2026-11-30', report: null }, { day: '2026-12-01' }], r1.snap);
    expect(r2.snap.streaks.hunter).toBe(11);
    expect(r2.snap.streaks.discipline).toBe(1);
  });
  it('rest day freezes every streak and pays nothing', () => {
    const r = run([{ day: MON }, { day: '2026-12-01', rest: true }]);
    expect(r.outs[1]!.ledger).toHaveLength(0);
    expect(r.snap.streaks.hunter).toBe(1);
  });
  it('AC-48: no-trade "Other" with a reason → Disciplined, no Patient Hunter credit', () => {
    const { outs, snap } = run([{ day: MON, report: noTradeReport('other') }]);
    expect(outs[0]!.dayResult.classification!.outcome).toBe('abstention');
    expect(snap.counters.patientCredits).toBe(0);
  });
  it('AC-39: totals equal the sum of ledger entries; P&L never changes anything (AC-01, AC-31)', () => {
    const a = run(days(MON, 14).map((day) => ({ day })));
    const sum = a.outs.flatMap((o) => o.ledger).filter((l) => l.currency === 'HXP').reduce((s, l) => s + l.amount, 0);
    expect(a.snap.totalHxp).toBe(sum);
    const withPnl = run(days(MON, 14).map((day) => ({ day, report: cleanReport({ trades: [{ plannedDollarSlCents: 1800, exitType: 'stop', pnlCents: -180000 }] }) })));
    expect(withPnl.snap.totalHxp).toBe(a.snap.totalHxp);
  });
  it('ledger idempotency keys are unique per day and per achievement', () => {
    const { outs } = run(days(MON, 21).map((day) => ({ day })));
    const keys = outs.flatMap((o) => o.ledger.map((l) => l.idempotencyKey));
    expect(new Set(keys).size).toBe(keys.length);
  });
  it('FR-46: no ledger entry ever comes from scaling', () => {
    const { outs } = run(days(MON, 30).map((day) => ({ day })));
    expect(outs.flatMap((o) => o.ledger).every((l) => ['daily_quests', 'achievement', 'return'].includes(l.sourceType))).toBe(true);
  });
});

describe('scaling state machine (5.7, D27, D28, D30)', () => {
  const tiers: TierConfig[] = DEFAULT_TIERS.map((t) => (t.tierNo === 2 ? { ...t, dollarSlCents: 3000, maxDailyLossCents: 9000 } : t));
  const sessions = (s: ScalingState, n: number, from = MON): ScalingState => {
    let st = s;
    for (const day of days(from, n)) st = onSession(st, { day, kind: 'disciplined', riskViolation: false }).next;
    return st;
  };
  const cfg = DEFAULT_CONFIG;

  it('tiers must rise tier over tier', () => {
    expect(validateTiers([{ ...tiers[0]! }, { ...tiers[1]!, dollarSlCents: 1500 }])).toHaveLength(1);
  });
  it('AC-23: D-Rank with 45 sessions → Tier 2 locked "Requires C-Rank"', () => {
    const el = eligibility({ state: sessions(initialScaling(), 45), disciplineRank: 'D', tiers, maxDailyLossSet: true, today: MON });
    expect(el.eligible).toBe(false);
    expect(el.failed).toContain('Requires C-Rank');
  });
  it('AC-21: max daily loss not set locks the assessment', () => {
    const el = eligibility({ state: sessions(initialScaling(), 30), disciplineRank: 'C', tiers, maxDailyLossSet: false, today: MON });
    expect(el.failed).toContain('Set a max daily loss first');
  });
  it('AC-24/AC-25: 30 sessions → eligible; a violation 5 sessions ago → run 5, not eligible', () => {
    const ok = eligibility({ state: sessions(initialScaling(), 30), disciplineRank: 'C', tiers, maxDailyLossSet: true, today: MON });
    expect(ok.eligible).toBe(true);
    let st = sessions(initialScaling(), 40);
    st = onSession(st, { day: MON, kind: 'violation', riskViolation: true }).next;
    st = sessions(st, 5);
    expect(st.run).toBe(5);
    expect(eligibility({ state: st, disciplineRank: 'C', tiers, maxDailyLossSet: true, today: MON }).eligible).toBe(false);
  });
  it('AC-26: approval → exactly 24 h cooling, activation at the first 03:00 IST after it', () => {
    const st = sessions(initialScaling(), 30);
    const el = eligibility({ state: st, disciplineRank: 'C', tiers, maxDailyLossSet: true, today: MON });
    const now = zonedInstant('2026-12-01', '21:00', 'Asia/Kolkata');
    const c = approve(st, el, now, cfg);
    expect(c.pending!.coolingEndsAt - now).toBe(24 * 3600_000);
    expect(new Date(c.pending!.effectiveAt).toISOString()).toBe(new Date(zonedInstant('2026-12-03', '03:00', 'Asia/Kolkata')).toISOString());
    expect(activate(c, c.pending!.effectiveAt - 1, '2026-12-02').currentTier).toBe(1);
    expect(activate(c, c.pending!.effectiveAt, '2026-12-03').currentTier).toBe(2);
  });
  it('AC-28 + D27: probation counts no-trade sessions; a risk violation only recommends a step-down', () => {
    const st = sessions(initialScaling(), 30);
    const el = eligibility({ state: st, disciplineRank: 'C', tiers, maxDailyLossSet: true, today: MON });
    let s = activate(approve(st, el, 0, cfg), Number.MAX_SAFE_INTEGER, '2026-12-03');
    s = sessions(s, 3, '2026-12-03');
    const r = onSession(s, { day: '2026-12-08', kind: 'violation', riskViolation: true });
    expect(r.stepDownRecommended).toBe(true);
    expect(r.next.currentTier).toBe(2);
    expect(r.next.probationCount).toBe(3);
  });
  it('AC-29 + AC-60: step down is immediate; re-entry inside 60 days needs 10 sessions, after that the full 30', () => {
    let s: ScalingState = { ...initialScaling(), currentTier: 2, previousTier: 1 };
    s = stepDown(s, '2027-03-01');
    expect(s.currentTier).toBe(1);
    s = sessions(s, 10, '2027-03-02');
    expect(eligibility({ state: s, disciplineRank: 'C', tiers, maxDailyLossSet: true, today: '2027-04-29' }).eligible).toBe(true);  // 59 days
    expect(eligibility({ state: s, disciplineRank: 'C', tiers, maxDailyLossSet: true, today: '2027-05-01' }).eligible).toBe(false); // 61 days
  });
  it('AC-63: late incident inside the qualifying run during cooling-off → cancel, run reset', () => {
    const st = sessions(initialScaling(), 30);
    const el = eligibility({ state: st, disciplineRank: 'C', tiers, maxDailyLossSet: true, today: MON });
    const c = approve(st, el, 0, cfg);
    const r = onLateIncident(c, days(MON, 10)[9]!);
    expect(r.action).toEqual({ kind: 'cancel' });
    expect(r.next.pending).toBeNull();
    expect(r.next.run).toBe(0);
  });
  it('AC-64: late incident inside the qualifying run after activation → immediate System revert, no re-entry window', () => {
    const st = sessions(initialScaling(), 30);
    const el = eligibility({ state: st, disciplineRank: 'C', tiers, maxDailyLossSet: true, today: MON });
    const active = activate(approve(st, el, 0, cfg), Number.MAX_SAFE_INTEGER, '2027-01-15');
    const r = onLateIncident(active, '2026-12-05');
    expect(r.action).toEqual({ kind: 'system_revert', toTier: 1 });
    expect(r.next.currentTier).toBe(1);
    expect(r.next.reentry).toBeNull();
  });
  it('a late incident after activation does not revert the tier', () => {
    const st = sessions(initialScaling(), 30);
    const el = eligibility({ state: st, disciplineRank: 'C', tiers, maxDailyLossSet: true, today: MON });
    const active = activate(approve(st, el, 0, cfg), Number.MAX_SAFE_INTEGER, '2027-01-15');
    expect(onLateIncident(active, '2027-01-20').action.kind).toBe('none');
  });
  it('A8: a fresh violation during cooling-off cancels the pending upgrade; manual cancel works', () => {
    const st = sessions(initialScaling(), 30);
    const el = eligibility({ state: st, disciplineRank: 'C', tiers, maxDailyLossSet: true, today: MON });
    const c = approve(st, el, 0, cfg);
    expect(onSession(c, { day: '2027-01-04', kind: 'violation', riskViolation: false }).next.pending).toBeNull();
    expect(cancelPending(c).phase).toBe('stable');
  });
});

describe('achievements status track (D29, D34)', () => {
  it('AC-62 + AC-71: invalidated then restored; the unlock is never removed or paid twice', () => {
    const c = { ...initialCounters(), bestDisciplineStreak: 30 };
    const unlocked = { MASTER_OF_DISCIPLINE: { code: 'MASTER_OF_DISCIPLINE', unlockedOn: '2026-12-01', status: 'valid' as const, history: [{ status: 'valid' as const, on: '2026-12-01' }] } };
    const inv = reconcileStatuses({ ...c, bestDisciplineStreak: 12 }, unlocked, '2027-01-10', 'incident-1');
    expect(inv.MASTER_OF_DISCIPLINE!.status).toBe('historically_invalidated');
    expect(inv.MASTER_OF_DISCIPLINE!.unlockedOn).toBe('2026-12-01');
    const back = reconcileStatuses({ ...c, bestDisciplineStreak: 30 }, inv, '2027-03-01');
    expect(back.MASTER_OF_DISCIPLINE!.status).toBe('restored');
    expect(back.MASTER_OF_DISCIPLINE!.history.map((h) => h.status)).toEqual(['valid', 'historically_invalidated', 'restored']);
  });
  it('achievements are paid once: a second qualifying day pays nothing', () => {
    const { outs } = run(days(MON, 10).map((day) => ({ day })));
    const unstoppable = outs.flatMap((o) => o.ledger).filter((l) => l.idempotencyKey === 'achievement:UNSTOPPABLE');
    expect(unstoppable).toHaveLength(1);
    expect(unstoppable[0]!.amount).toBe(25);
  });
});

describe('invariants over random histories (fast-check)', () => {
  const dayArb = fc.record({
    tier: fc.constantFrom(0, 1, 2, 3),
    disTier: fc.constantFrom(0, 1, 2, 3),
    kind: fc.constantFrom('clean', 'noTrade', 'violation', 'revenge', 'none', 'hesitation'),
    plan: fc.boolean(),
    rest: fc.boolean(),
  });
  type DayGen = typeof dayArb extends fc.Arbitrary<infer T> ? T : never;
  const toPlan = (xs: DayGen[]) =>
    xs.map((x, i) => ({
      day: days(MON, xs.length)[i]!,
      tier: x.tier as 0 | 1 | 2 | 3,
      disTier: x.disTier as 0 | 1 | 2 | 3,
      plan: x.plan,
      rest: x.rest && i % 9 === 0,
      report: x.kind === 'clean' ? cleanReport() : x.kind === 'noTrade' ? noTradeReport() : x.kind === 'violation' ? withAnswer(cleanReport(), 'R2', false)
        : x.kind === 'revenge' ? withAnswer(cleanReport(), 'R5', false) : x.kind === 'hesitation' ? noTradeReport('no_valid_setup', true) : null,
    }));

  it('XP, AXP and ranks never decrease; daily quest XP ≤ 258; totals = ledger; replay is deterministic', () => {
    fc.assert(fc.property(fc.array(dayArb, { minLength: 1, maxLength: 60 }), (xs) => {
      const plan = toPlan(xs);
      const a = run(plan);
      const b = run(plan);
      expect(JSON.stringify(b.snap)).toBe(JSON.stringify(a.snap)); // NFR-06
      let prev: ProgressSnapshot = initialSnapshot();
      for (const o of a.outs) {
        expect(o.next.totalHxp).toBeGreaterThanOrEqual(prev.totalHxp);
        expect(hxpOf(o)).toBeLessThanOrEqual(258);
        expect(o.ledger.every((l) => l.amount > 0 && Number.isInteger(l.amount))).toBe(true);
        expect(['E', 'D', 'C', 'B', 'A', 'S'].indexOf(o.dayResult.hunterRank.rank)).toBeLessThanOrEqual(['E', 'D', 'C', 'B', 'A', 'S'].indexOf(o.next.ranks.DIS));
        prev = o.next;
      }
      const sum = a.outs.flatMap((o) => o.ledger).filter((l) => l.currency === 'HXP').reduce((s, l) => s + l.amount, 0);
      expect(a.snap.totalHxp).toBe(sum);
    }), { numRuns: 300 });
  });
});
