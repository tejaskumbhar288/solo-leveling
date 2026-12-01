// PRD 7.1 weekly challenges and Raid Clear · 6.7 dormant attributes · 7.3 the last achievements.
import { describe, expect, it } from 'vitest';
import {
  CHALLENGES, CHALLENGE_XP, MAX_WEEKLY_XP, RAID_CLEAR_XP, emptyWeekTotals,
  qualityBarFor, settleWeek, type WeekTotals,
} from '../src/challenges';
import {
  DORMANT_AFTER_ACTIVE_DAYS, REVIVAL_XP, initialDormant, updateDormant,
} from '../src/dormant';
import { ACHIEVEMENTS, ACHIEVEMENT_CONDITION, initialCounters, newUnlocks } from '../src/achievements';
import { ATTRS } from '../src/types';
import type { Attr, Rank } from '../src/types';

const ranks = (r: Rank = 'D'): Record<Attr, Rank> => ({ STR: r, COM: r, INT: r, ANA: r, DIS: r });

/** A week that clears everything, as a starting point to break one thing at a time. */
const perfect = (): WeekTotals => ({
  ...emptyWeekTotals(),
  eligibleSessions: 5, verifiedSessions: 5, majorViolations: 0, offScheduleIncidents: 0,
  standardWorkouts: 5,
  newWords: 25, wordReviews: 100, correctWordReviews: 80,       // 80% >= 75
  problems: 25, independentProblems: 10,                         // 40% >= 30
  aptitudeSessions: 5, aptitudeAttempted: 50, aptitudeCorrect: 35, // 70% >= 65
});

const codes = (s: ReturnType<typeof settleWeek>) => s.challenges.filter((c) => c.complete).map((c) => c.code);

describe('7.1 — the five weekly challenges', () => {
  it('pays 75 each and 100 more for all five, so 475 is the maximum', () => {
    expect(CHALLENGE_XP).toBe(75);
    expect(RAID_CLEAR_XP).toBe(100);
    expect(MAX_WEEKLY_XP).toBe(475);
    expect(CHALLENGES).toHaveLength(5);
    expect(CHALLENGES.map((c) => c.attribute).sort()).toEqual([...ATTRS].sort());
  });

  it('a perfect week clears all five and the Raid', () => {
    const s = settleWeek('2026-11-30', perfect(), ranks());
    expect(codes(s)).toHaveLength(5);
    expect(s.raidClear).toBe(true);
    expect(s.totalXp).toBe(475);
  });

  it('an empty week clears nothing and pays nothing', () => {
    const s = settleWeek('2026-11-30', emptyWeekTotals(), ranks());
    expect(codes(s)).toEqual([]);
    expect(s.raidClear).toBe(false);
    expect(s.totalXp).toBe(0);
  });

  it('missing one challenge costs that 75 AND the 100 Raid Clear', () => {
    const s = settleWeek('2026-11-30', { ...perfect(), standardWorkouts: 4 }, ranks());
    expect(codes(s)).not.toContain('iron_week');
    expect(s.raidClear).toBe(false);
    expect(s.totalXp).toBe(4 * 75);
  });
});

describe('7.1 — Unbroken Blade uses the actual sessions of the week', () => {
  it('needs every eligible session verified', () => {
    const s = settleWeek('2026-11-30', { ...perfect(), verifiedSessions: 4 }, ranks());
    expect(codes(s)).not.toContain('unbroken_blade');
  });

  it('a market holiday or a weekday rest shrinks the goal rather than failing it', () => {
    // Four eligible sessions because one weekday was a holiday; all four verified.
    const s = settleWeek('2026-11-30', { ...perfect(), eligibleSessions: 4, verifiedSessions: 4 }, ranks());
    expect(codes(s)).toContain('unbroken_blade');
  });

  it('a major violation fails it even when every session was reported', () => {
    const s = settleWeek('2026-11-30', { ...perfect(), majorViolations: 1 }, ranks());
    expect(codes(s)).not.toContain('unbroken_blade');
  });

  it('an off-schedule weekend incident fails it too (5.1)', () => {
    const s = settleWeek('2026-11-30', { ...perfect(), offScheduleIncidents: 1 }, ranks());
    expect(codes(s)).not.toContain('unbroken_blade');
  });

  it('a week with no eligible session cannot clear it, and 0 of 0 never pays 75 XP', () => {
    const s = settleWeek('2026-11-30', { ...perfect(), eligibleSessions: 0, verifiedSessions: 0 }, ranks());
    expect(codes(s)).not.toContain('unbroken_blade');
    expect(s.raidClear).toBe(false);
  });
});

describe('7.1 — quality bars rise with attribute rank', () => {
  it('adds 5 percentage points per rank above D', () => {
    expect(qualityBarFor(75, 'E')).toBe(75);
    expect(qualityBarFor(75, 'D')).toBe(75);
    expect(qualityBarFor(75, 'C')).toBe(80);
    expect(qualityBarFor(75, 'B')).toBe(85);
    expect(qualityBarFor(75, 'A')).toBe(90);
    expect(qualityBarFor(75, 'S')).toBe(95);
    expect(qualityBarFor(98, 'S')).toBe(100); // never above 100
  });

  it('a week that clears at D can fail at C, because the bar moved', () => {
    const totals = { ...perfect(), wordReviews: 100, correctWordReviews: 78 }; // 78%
    expect(codes(settleWeek('2026-11-30', totals, ranks('D')))).toContain('lexicon_hunt');
    expect(codes(settleWeek('2026-11-30', totals, { ...ranks('D'), COM: 'C' }))).not.toContain('lexicon_hunt');
  });

  it('each bar uses its OWN attribute rank, not the Hunter Rank', () => {
    const totals = { ...perfect(), independentProblems: 8 }; // 32%: clears 30, fails 35
    expect(codes(settleWeek('2026-11-30', totals, { ...ranks('C'), INT: 'D' }))).toContain('dungeon_sweep');
    expect(codes(settleWeek('2026-11-30', totals, { ...ranks('D'), INT: 'C' }))).not.toContain('dungeon_sweep');
  });

  it('hitting the target with no sample behind the bar does not clear it', () => {
    const totals = { ...perfect(), wordReviews: 0, correctWordReviews: 0 };
    const s = settleWeek('2026-11-30', totals, ranks());
    expect(codes(s)).not.toContain('lexicon_hunt');
    expect(s.challenges.find((c) => c.code === 'lexicon_hunt')!.qualityBar!.value).toBeNull();
  });

  it('the target alone is never enough when a bar exists', () => {
    const s = settleWeek('2026-11-30', { ...perfect(), aptitudeCorrect: 20 }, ranks()); // 40% < 65
    const mind = s.challenges.find((c) => c.code === 'mind_gate')!;
    expect(mind.progress).toBeGreaterThanOrEqual(mind.goal);
    expect(mind.complete).toBe(false);
  });
});

describe('6.7 — dormant attributes (no decay)', () => {
  const zero: Record<Attr, number> = { STR: 0, COM: 0, INT: 0, ANA: 0, DIS: 0 };

  it('becomes dormant after 4 consecutive active days with no AXP', () => {
    expect(DORMANT_AFTER_ACTIVE_DAYS).toBe(4);
    let st = initialDormant();
    for (let i = 1; i <= 3; i++) {
      st = updateDormant(st, `2026-12-0${i}`, zero, true).next;
      expect(st.dormant.ANA, `day ${i}`).toBe(false);
    }
    const r = updateDormant(st, '2026-12-04', zero, true);
    expect(r.next.dormant.ANA).toBe(true);
    expect(r.becameDormant).toContain('ANA');
    expect(r.next.dormantSince.ANA).toBe('2026-12-04');
  });

  it('any AXP resets the count, so three idle days then one logged day is safe', () => {
    let st = initialDormant();
    for (let i = 1; i <= 3; i++) st = updateDormant(st, `2026-12-0${i}`, zero, true).next;
    st = updateDormant(st, '2026-12-04', { ...zero, ANA: 5 }, true).next;
    expect(st.idleDays.ANA).toBe(0);
    st = updateDormant(st, '2026-12-05', zero, true).next;
    expect(st.dormant.ANA).toBe(false);
  });

  it('a rest day freezes dormancy, exactly as it freezes streaks (6.3)', () => {
    let st = initialDormant();
    for (let i = 1; i <= 3; i++) st = updateDormant(st, `2026-12-0${i}`, zero, true).next;
    const rest = updateDormant(st, '2026-12-04', zero, false);
    expect(rest.next.idleDays.ANA).toBe(3);
    expect(rest.next.dormant.ANA).toBe(false);
  });

  it('the first quest back pays a +15 revival bonus, once', () => {
    expect(REVIVAL_XP).toBe(15);
    let st = initialDormant();
    for (let i = 1; i <= 4; i++) st = updateDormant(st, `2026-12-0${i}`, zero, true).next;
    expect(st.dormant.ANA).toBe(true);

    const back = updateDormant(st, '2026-12-05', { ...zero, ANA: 21 }, true);
    expect(back.revived).toEqual(['ANA']);
    expect(back.next.dormant.ANA).toBe(false);

    // Logging again the next day is not a second revival.
    const again = updateDormant(back.next, '2026-12-06', { ...zero, ANA: 21 }, true);
    expect(again.revived).toEqual([]);
  });

  it('several attributes can go dormant and revive independently', () => {
    let st = initialDormant();
    for (let i = 1; i <= 4; i++) st = updateDormant(st, `2026-12-0${i}`, { ...zero, STR: 10 }, true).next;
    expect(st.dormant.STR).toBe(false);
    expect(st.dormant.ANA).toBe(true);
    expect(st.dormant.INT).toBe(true);
  });
});

describe('7.3 — the full achievement set', () => {
  it('all 29 of the table are defined, with unique codes and a stated condition', () => {
    expect(ACHIEVEMENTS).toHaveLength(29);
    expect(new Set(ACHIEVEMENTS.map((a) => a.code)).size).toBe(29);
    for (const a of ACHIEVEMENTS) expect(ACHIEVEMENT_CONDITION[a.code], a.code).toBeTruthy();
  });

  it('no title names a rank, so a title cannot be mistaken for a Hunter Rank', () => {
    for (const a of ACHIEVEMENTS) {
      if (!a.title) continue;
      expect(a.title, a.code).not.toMatch(/\b([EDCBAS])[- ]?Rank\b/i);
    }
  });

  it('Emotionless Hunter needs BOTH 30 clean days and 15 sessions in that span', () => {
    const c = { ...initialCounters(), daysWithoutRevenge: 30, sessionsInLast30Days: 15 };
    expect(newUnlocks(c, {}).map((a) => a.code)).toContain('EMOTIONLESS_HUNTER');
    // A quiet month with almost no trading must not earn it.
    expect(newUnlocks({ ...c, sessionsInLast30Days: 14 }, {}).map((a) => a.code)).not.toContain('EMOTIONLESS_HUNTER');
    expect(newUnlocks({ ...c, daysWithoutRevenge: 29 }, {}).map((a) => a.code)).not.toContain('EMOTIONLESS_HUNTER');
  });

  it('Wordsmith counts words that are HOLDING at 75% retention', () => {
    const got = (wordsAtRetention: number) =>
      newUnlocks({ ...initialCounters(), wordsAtRetention }, {}).map((a) => a.code);
    expect(got(99)).not.toContain('WORDSMITH_I');
    expect(got(100)).toContain('WORDSMITH_I');
    expect(got(500)).toEqual(expect.arrayContaining(['WORDSMITH_I', 'WORDSMITH_II']));
    expect(got(1000)).toEqual(expect.arrayContaining(['WORDSMITH_I', 'WORDSMITH_II', 'WORDSMITH_III']));
  });

  it('Sharp Mind needs a TIMED aptitude test at 90%', () => {
    const got = (bestTimedAptitudePct: number) =>
      newUnlocks({ ...initialCounters(), bestTimedAptitudePct }, {}).map((a) => a.code);
    expect(got(89)).not.toContain('SHARP_MIND');
    expect(got(90)).toContain('SHARP_MIND');
  });

  it('Balanced Hunter needs all five at D, Monarch’s Domain all five at B', () => {
    const got = (r: Record<Attr, Rank>) => newUnlocks({ ...initialCounters(), ranks: r }, {}).map((a) => a.code);
    expect(got({ STR: 'D', COM: 'D', INT: 'D', ANA: 'E', DIS: 'D' })).not.toContain('BALANCED_HUNTER');
    expect(got(ranks('D'))).toContain('BALANCED_HUNTER');
    expect(got(ranks('D'))).not.toContain('MONARCHS_DOMAIN');
    expect(got({ ...ranks('B'), ANA: 'C' })).not.toContain('MONARCHS_DOMAIN');
    expect(got(ranks('B'))).toEqual(expect.arrayContaining(['BALANCED_HUNTER', 'MONARCHS_DOMAIN']));
  });

  it('no achievement reads P&L, a Dollar SL, a tier or an assessment (5.7 safety rule 1)', () => {
    const source = ACHIEVEMENTS.map((a) => a.unlock.toString()).join('\n');
    expect(source).not.toMatch(/pnl|profit|dollarSl|tier|assessment/i);
  });
});

// ---------------------------------------------------------------------------
import { emptyLogs, finalizeDay, initialSnapshot, dayTypeOf, DEFAULT_CONFIG } from '../src';
import { cleanReport, run, tradingLogs } from './helpers';

describe('6.7 — dormancy through finalizeDay', () => {
  /** A trading day where only STR is logged, so the other attributes idle. */
  const strOnly = () => {
    const l = emptyLogs();
    l.workouts = [{ minutes: 30, intensity: 'moderate', planned: true }];
    return l;
  };

  const strOnlyDay = (day: string, prior = initialSnapshot()) => finalizeDay({
    day, type: dayTypeOf(day, DEFAULT_CONFIG), sundayIsRest: false, logs: strOnly(),
    session: { report: cleanReport(), planBeforeWindow: false },
    approvedDollarSlCents: 2000, maxDailyLossCents: null,
    gatesPassed: () => true, trialPassed: () => false, prior,
  });

  it('an attribute goes dormant after 4 active days, and reviving it credits +15 once', () => {
    // Mon-Thu: only Strength and Discipline earn AXP.
    let snap = initialSnapshot();
    const week = ['2026-11-30', '2026-12-01', '2026-12-02', '2026-12-03'];
    let out = strOnlyDay(week[0]!, snap);
    snap = out.next;
    for (const d of week.slice(1)) { out = strOnlyDay(d, snap); snap = out.next; }

    expect(snap.dormant.dormant.INT).toBe(true);
    expect(snap.dormant.dormant.ANA).toBe(true);
    expect(snap.dormant.dormant.STR).toBe(false);
    expect(out.events.some((e) => e.kind === 'dormant')).toBe(true);

    // Friday: a full day of logs revives INT, COM and ANA, paying 15 each, once.
    const revive = finalizeDay({
      day: '2026-12-04', type: 'trading', sundayIsRest: false, logs: tradingLogs(2),
      session: { report: cleanReport(), planBeforeWindow: false },
      approvedDollarSlCents: 2000, maxDailyLossCents: null,
      gatesPassed: () => true, trialPassed: () => false, prior: snap,
    });
    const revival = revive.ledger.filter((l) => l.sourceType === 'revival');
    expect(revival).toHaveLength(1);
    expect(revival[0]!.amount).toBe(45);              // INT, COM and ANA
    expect(revival[0]!.currency).toBe('HXP');
    expect(revive.next.dormant.dormant.INT).toBe(false);

    // The next full day is not a second revival.
    const after = finalizeDay({
      day: '2026-12-07', type: 'trading', sundayIsRest: false, logs: tradingLogs(2),
      session: { report: cleanReport(), planBeforeWindow: false },
      approvedDollarSlCents: 2000, maxDailyLossCents: null,
      gatesPassed: () => true, trialPassed: () => false, prior: revive.next,
    });
    expect(after.ledger.filter((l) => l.sourceType === 'revival')).toHaveLength(0);
  });

  it('a full week of logs never makes anything dormant, and never pays a revival', () => {
    const { snap, outs } = run([
      { day: '2026-11-30' }, { day: '2026-12-01' }, { day: '2026-12-02' },
      { day: '2026-12-03' }, { day: '2026-12-04' },
    ]);
    for (const a of ATTRS) expect(snap.dormant.dormant[a], a).toBe(false);
    expect(outs.flatMap((o) => o.ledger).some((l) => l.sourceType === 'revival')).toBe(false);
  });

  it('revival XP is outside the daily ceiling, so the day can exceed 258 in total', () => {
    let snap = initialSnapshot();
    for (const d of ['2026-11-30', '2026-12-01', '2026-12-02', '2026-12-03']) snap = strOnlyDay(d, snap).next;
    const out = finalizeDay({
      day: '2026-12-04', type: 'trading', sundayIsRest: false, logs: tradingLogs(3),
      session: { report: cleanReport(), planBeforeWindow: true },
      approvedDollarSlCents: 2000, maxDailyLossCents: null,
      gatesPassed: () => true, trialPassed: () => false, prior: snap,
    });
    const quests = out.ledger.find((l) => l.sourceType === 'daily_quests' && l.currency === 'HXP')!;
    expect(quests.amount).toBeLessThanOrEqual(258);
    const totalHxp = out.ledger.filter((l) => l.currency === 'HXP').reduce((s, l) => s + l.amount, 0);
    expect(totalHxp).toBeGreaterThan(quests.amount);
  });
});
