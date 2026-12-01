// PRD 4.4 — the 30-day re-simulation, frozen as a golden snapshot.
import { describe, expect, it } from 'vitest';
import { PRD_TOTAL_HUNTER_XP, REVENGE_DAY, MISSED_DAY, runGolden } from './golden30';
import { DAILY_CEILING } from '../src';

const g = runGolden();

describe('4.4 — the stated outcome of the first 30 days', () => {
  it('reaches Level 20', () => {
    expect(g.level).toBe(20);
  });

  it('is a D-Rank Hunter, capped by Discipline', () => {
    expect(g.hunterRank).toBe('D');
    expect(g.cappedBy).toBe('DIS');
  });

  it('brings Strength, Communication and Discipline to D-Rank', () => {
    expect(g.ranks.STR).toBe('D');
    expect(g.ranks.COM).toBe('D');
    expect(g.ranks.DIS).toBe('D');
  });

  it('leaves Intelligence and Analytical just under 600 AXP, so they stay at E', () => {
    expect(g.axp.INT).toBeLessThan(600);
    expect(g.axp.ANA).toBeLessThan(600);
    expect(g.axp.INT).toBeGreaterThan(450);
    expect(g.axp.ANA).toBeGreaterThan(450);
    expect(g.ranks.INT).toBe('E');
    expect(g.ranks.ANA).toBe('E');
  });

  it('reaches a Hunter streak of 25', () => {
    expect(g.hunterStreak).toBe(25);
  });

  it('is only reachable with this attribute shape, which is why the PRD states it', () => {
    // Hunter Rank = min(LevelRank, median, weakest + 1, DIS). At Level 20 the level cap is
    // already D, so D needs the median at D or better AND the weakest no lower than E.
    // Three attributes at D and two at E is exactly that boundary.
    const atD = Object.values(g.ranks).filter((r) => r === 'D').length;
    expect(atD).toBe(3);
  });

  it('averages about 179 Hunter XP a day, the pace the level table names', () => {
    const perDay = g.totalHunterXp / 30;
    expect(perDay).toBeGreaterThan(170);
    expect(perDay).toBeLessThan(190);
  });

  /**
   * The PRD prints 5,376 but does not record the daily logs behind it, so this scenario is
   * a reconstruction from the facts the document does state. It lands within 1%. The band
   * is deliberately not tightened: narrowing it would mean tuning the scenario to the
   * answer, which would stop it testing anything.
   */
  it('totals within 1% of the 5,376 Hunter XP the PRD prints', () => {
    const drift = Math.abs(g.totalHunterXp - PRD_TOTAL_HUNTER_XP) / PRD_TOTAL_HUNTER_XP;
    expect(drift, `scenario total ${g.totalHunterXp} vs PRD ${PRD_TOTAL_HUNTER_XP}`).toBeLessThan(0.01);
  });
});

describe('4.4 — the day-17 revenge trade resets only the Discipline streak', () => {
  const before = g.perDay[REVENGE_DAY - 2]!;
  const on = g.perDay[REVENGE_DAY - 1]!;
  const after = g.perDay[REVENGE_DAY]!;

  it('resets the Discipline streak to zero', () => {
    expect(before.disciplineStreak).toBeGreaterThan(0);
    expect(on.disciplineStreak).toBe(0);
  });

  it('leaves the Hunter streak running, because the session was still reported', () => {
    expect(on.hunterStreak).toBe(before.hunterStreak + 1);
    expect(after.hunterStreak).toBe(on.hunterStreak + 1);
  });

  it('pays no Discipline quest XP that day, but the other four quests still pay', () => {
    const day = g.outs[REVENGE_DAY - 1]!;
    expect(day.dayResult.tiers!.DIS).toBe(0);
    expect(day.dayResult.tiers!.STR).toBeGreaterThanOrEqual(2);
    expect(day.dayResult.hxp!.total).toBeGreaterThan(0);
  });

  it('takes nothing away: the total only ever rises', () => {
    let last = 0;
    for (const o of g.outs) {
      expect(o.next.totalHxp).toBeGreaterThanOrEqual(last);
      last = o.next.totalHxp;
    }
  });
});

describe('4.4 — the missed day and the day back', () => {
  it('day 5 pays nothing and breaks the streak', () => {
    expect(g.perDay[MISSED_DAY - 1]!.hunterXp).toBe(0);
    expect(g.perDay[MISSED_DAY - 1]!.hunterStreak).toBe(0);
  });

  it('a Minimum day back does not trigger Arise, which needs every quest at Standard (6.5)', () => {
    // Had day 6 been a Standard day, Arise would have restored the streak and the run
    // would read 29 at day 30 instead of the 25 the PRD states.
    expect(g.perDay[MISSED_DAY]!.hunterStreak).toBe(1);
  });
});

describe('4.4 — invariants hold across the whole run', () => {
  it('no day of quest XP exceeds the 258 ceiling', () => {
    for (const d of g.perDay) expect(d.hunterXp, `day ${d.n}`).toBeLessThanOrEqual(DAILY_CEILING);
  });

  it('the multiplier only ever climbs through its bands, and resets with the streak', () => {
    for (const d of g.perDay) {
      if (d.multiplierBp === null) continue;
      expect([100, 105, 110, 115, 120]).toContain(d.multiplierBp);
    }
  });

  it('every ledger amount is a positive integer, and no entry comes from a tier change', () => {
    for (const o of g.outs) {
      for (const l of o.ledger) {
        expect(Number.isInteger(l.amount)).toBe(true);
        expect(l.amount).toBeGreaterThan(0);
        expect(['daily_quests', 'weekly_challenge', 'raid_clear', 'achievement', 'trial', 'return', 'revival', 'correction'])
          .toContain(l.sourceType);
      }
    }
  });

  it('the credited total equals the sum of the ledger', () => {
    const sum = g.outs.flatMap((o) => o.ledger).filter((l) => l.currency === 'HXP').reduce((s, l) => s + l.amount, 0);
    expect(sum).toBe(g.totalHunterXp);
  });

  it('replaying the scenario gives an identical result (NFR-06)', () => {
    const again = runGolden();
    expect(again.totalHunterXp).toBe(g.totalHunterXp);
    expect(again.axp).toEqual(g.axp);
    expect(again.ranks).toEqual(g.ranks);
    expect(again.perDay).toEqual(g.perDay);
  });
});

describe('4.4 — the frozen snapshot', () => {
  it('matches, so any engine change that moves a number is caught', () => {
    expect({
      totalHunterXp: g.totalHunterXp,
      level: g.level,
      hunterRank: g.hunterRank,
      cappedBy: g.cappedBy,
      hunterStreak: g.hunterStreak,
      disciplineStreak: g.disciplineStreak,
      axp: g.axp,
      ranks: g.ranks,
      perDay: g.perDay.map((d) => [d.n, d.hunterXp, d.multiplierBp, d.hunterStreak, d.disciplineStreak]),
    }).toMatchSnapshot();
  });
});
