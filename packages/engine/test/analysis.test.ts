// PRD 5.6 pattern detection · section 9 System Analysis · D26 / AC-58 monthly callouts.
import { describe, expect, it } from 'vitest';
import {
  MINIMUMS, MIN_OPPORTUNITIES, analyse, detectPatterns, monthlyCallouts,
  type AnalysisInput, type CompletionRate, type SessionRecord, type WeekRecord,
} from '../src/analysis';
import type { Attr } from '../src/types';

const week = (weekStart: string, over: Partial<WeekRecord> = {}): WeekRecord =>
  ({ weekStart, mistakeTags: [], brokenRules: [], focusGrade: null, ...over });

const session = (over: Partial<SessionRecord> = {}): SessionRecord => ({
  day: '2026-12-01', weekday: 3, violation: false,
  minutesIntoWindow: 60, windowLengthMinutes: 180, afterStopOut: false, ...over,
});

const kinds = (ps: ReturnType<typeof detectPatterns>) => ps.map((p) => p.kind);

describe('5.6 — pattern detection is evidence-gated', () => {
  it('finds nothing in an empty history', () => {
    expect(detectPatterns([], [])).toEqual([]);
  });

  it('a recurring mistake needs the same tag in at least 2 of the last 4 weeks', () => {
    const once = [week('2026-11-02', { mistakeTags: ['early_entry'] }), week('2026-11-09')];
    expect(kinds(detectPatterns(once, []))).not.toContain('recurring_mistake');

    const twice = [
      week('2026-11-02', { mistakeTags: ['early_entry'] }),
      week('2026-11-09'),
      week('2026-11-16', { mistakeTags: ['early_entry'] }),
    ];
    const p = detectPatterns(twice, []).find((x) => x.kind === 'recurring_mistake')!;
    expect(p.title).toBe('Recurring: early entry');
    expect(p.detail).toContain('2 of the last 3 weeks');
  });

  it('the same tag twice in ONE week is not recurring', () => {
    const w = [week('2026-11-02', { mistakeTags: ['fomo', 'fomo', 'fomo'] })];
    expect(kinds(detectPatterns(w, []))).not.toContain('recurring_mistake');
  });

  it('looks back only 4 weeks', () => {
    const weeks = [
      week('2026-10-05', { mistakeTags: ['revenge'] }),
      week('2026-10-12'), week('2026-10-19'), week('2026-10-26'),
      week('2026-11-02', { mistakeTags: ['revenge'] }),
    ];
    // The two revenge weeks are 5 apart, so only one is inside the window.
    expect(kinds(detectPatterns(weeks, []))).not.toContain('recurring_mistake');
  });

  it('names the most-broken rule over the window', () => {
    const weeks = [week('2026-11-02', { brokenRules: ['R7', 'R7', 'R8'] })];
    const p = detectPatterns(weeks, []).find((x) => x.kind === 'most_broken_rule')!;
    expect(p.title).toBe('Most-broken rule: R7');
    expect(p.detail).toContain('2 times');
  });

  it('a day-of-week cluster needs at least 3 violations and half of them on one day', () => {
    const two = [session({ weekday: 1, violation: true }), session({ weekday: 1, violation: true })];
    expect(kinds(detectPatterns([], two))).not.toContain('day_of_week_cluster');

    const three = [...two, session({ weekday: 1, violation: true })];
    const p = detectPatterns([], three).find((x) => x.kind === 'day_of_week_cluster')!;
    expect(p.title).toBe('Monday is your weak day');

    const spread = [
      session({ weekday: 1, violation: true }), session({ weekday: 2, violation: true }),
      session({ weekday: 3, violation: true }), session({ weekday: 4, violation: true }),
    ];
    expect(kinds(detectPatterns([], spread))).not.toContain('day_of_week_cluster');
  });

  it('window timing points at the first or last 30 minutes', () => {
    const early = [
      session({ violation: true, minutesIntoWindow: 5 }),
      session({ violation: true, minutesIntoWindow: 20 }),
      session({ violation: true, minutesIntoWindow: 120 }),
    ];
    const p = detectPatterns([], early).find((x) => x.kind === 'window_timing')!;
    expect(p.title).toContain('first 30 minutes');
    expect(p.detail).toContain('2 of 3');
  });

  it('the after-stop-out pattern reads the exit type, never P&L', () => {
    const s = [
      session({ violation: true, afterStopOut: true }),
      session({ violation: true, afterStopOut: true }),
      session({ violation: true, afterStopOut: false }),
    ];
    expect(kinds(detectPatterns([], s))).toContain('after_stop_out');
    expect(JSON.stringify(detectPatterns([], s))).not.toMatch(/pnl|profit|loss/i);
  });

  it('focus follow-through needs at least two graded weeks', () => {
    const one = [week('2026-11-02', { focusGrade: 'achieved' })];
    expect(kinds(detectPatterns(one, []))).not.toContain('focus_follow_through');

    const two = [...one, week('2026-11-09', { focusGrade: 'missed' })];
    const p = detectPatterns(two, []).find((x) => x.kind === 'focus_follow_through')!;
    expect(p.detail).toBe('1 of 2 weekly focuses graded achieved');
  });
});

describe('section 9 — System Analysis', () => {
  const base = (): AnalysisInput => ({
    period: '2 Nov – 1 Dec',
    vocabRetention: { recent: { value: null, sample: 0 }, previous: { value: null, sample: 0 } },
    wordsDue: 0,
    dsaByDifficulty: [], dsaByTopic: [],
    tradingAdherence: { recent: { value: null, sample: 0 }, previous: { value: null, sample: 0 } },
    violationCounts: { recent: 0, previous: 0 },
    workoutsPerWeek: { recent: { value: null, sample: 0 }, previous: { value: null, sample: 0 } },
    improvementIndexPct: null,
    aptitudeAccuracy: { recent: { value: null, sample: 0 }, previous: { value: null, sample: 0 } },
    aptitudeSecondsPerQuestion: { recent: { value: null, sample: 0 }, previous: { value: null, sample: 0 } },
    axpThisMonth: { STR: 740, COM: 741, INT: 591, ANA: 554, DIS: 720 },
    dormant: [],
    riskOverruns: { count: 0, sessions: 22, maxDailyLossSet: false },
  });
  const find = (fs: ReturnType<typeof analyse>, id: string) => fs.find((f) => f.id === id);

  it('a new account gets Insufficient data, never a conclusion', () => {
    const fs = analyse(base());
    for (const id of ['com.retention', 'dis.trend', 'str.consistency', 'ana.trend']) {
      expect(find(fs, id)!.status, id).toBe('insufficient_data');
    }
  });

  it('every finding states its sample, period and minimum', () => {
    for (const f of analyse(base())) {
      expect(f.sample, f.id).toBeTruthy();
      expect(f.period, f.id).toBeTruthy();
      expect(f.minimum, f.id).toBeTruthy();
    }
  });

  it('a trend needs BOTH windows at the minimum, not just the recent one', () => {
    const x = base();
    x.tradingAdherence = { recent: { value: 95, sample: 20 }, previous: { value: 88, sample: 2 } };
    const f = find(analyse(x), 'dis.trend')!;
    expect(f.status).toBe('insufficient_data');
    expect(f.minimum).toContain('ready after 8 more');
  });

  it('reports a trading trend once both windows are full and the change is 3 points', () => {
    const x = base();
    x.tradingAdherence = { recent: { value: 95, sample: 20 }, previous: { value: 88, sample: 20 } };
    x.violationCounts = { recent: 1, previous: 4 };
    const f = find(analyse(x), 'dis.trend')!;
    expect(f.status).toBe('improving');
    expect(f.evidence).toBe('Discipline improved: 88% → 95%, violations 4 → 1.');
  });

  it('stays quiet when a trend moves less than its reporting threshold', () => {
    const x = base();
    x.tradingAdherence = { recent: { value: 90, sample: 20 }, previous: { value: 88, sample: 20 } };
    expect(find(analyse(x), 'dis.trend')).toBeUndefined();

    x.vocabRetention = { recent: { value: 74, sample: 50 }, previous: { value: 72, sample: 50 } };
    expect(find(analyse(x), 'com.retention')).toBeUndefined();
  });

  it('flags a difficulty at a help rate of 50% or more, with at least 10 problems', () => {
    const x = base();
    x.dsaByDifficulty = [{ difficulty: 'M', helpRatePct: 65, sample: 20 }];
    const f = find(analyse(x), 'int.difficulty.M')!;
    expect(f.status).toBe('needs_attention');
    expect(f.evidence).toContain('13 of the last 20 Medium problems');
    expect(f.suggestion).toBe('3 Medium re-solves on Saturday');

    x.dsaByDifficulty = [{ difficulty: 'M', helpRatePct: 65, sample: 9 }];
    expect(find(analyse(x), 'int.difficulty.M')).toBeUndefined();
    x.dsaByDifficulty = [{ difficulty: 'M', helpRatePct: 49, sample: 20 }];
    expect(find(analyse(x), 'int.difficulty.M')).toBeUndefined();
  });

  it('names the weakest topic, and ignores topics below 5 problems', () => {
    const x = base();
    x.dsaByTopic = [
      { topic: 'Graphs', helpRatePct: 60, sample: 5 },
      { topic: 'Sliding Window', helpRatePct: 30, sample: 10 },
      { topic: 'Tries', helpRatePct: 100, sample: 2 },
    ];
    const f = find(analyse(x), 'int.topic')!;
    expect(f.title).toBe('Graphs is your weakest DSA topic.');
  });

  it('always lists risk overruns, and says so plainly when no limit is set (D32)', () => {
    const f = find(analyse(base()), 'dis.overruns')!;
    expect(f.status).toBe('record');
    expect(f.evidence).toContain('max daily loss is not set yet');

    const x = base();
    x.riskOverruns = { count: 2, sessions: 30, maxDailyLossSet: true };
    expect(find(analyse(x), 'dis.overruns')!.evidence).toContain('never a violation');
  });

  it('names the attribute with the least AXP this month', () => {
    const f = find(analyse(base()), 'balance.lowest')!;
    expect(f.title).toBe('ANA gained the least AXP this month.');
  });

  it('with every attribute at the same AXP there is no neglected one, and the System says so', () => {
    const x = base();
    x.axpThisMonth = { STR: 0, COM: 0, INT: 0, ANA: 0, DIS: 0 };
    const f = find(analyse(x), 'balance.lowest')!;
    expect(f.status).toBe('insufficient_data');
    expect(f.suggestion).toBeNull();
    expect(f.minimum).toMatch(/at least one attribute ahead of another/);

    x.axpThisMonth = { STR: 300, COM: 300, INT: 300, ANA: 300, DIS: 300 };
    expect(find(analyse(x), 'balance.lowest')!.status).toBe('insufficient_data');
  });

  it('calls out a dormant attribute without implying anything was lost (6.7)', () => {
    const x = base();
    x.dormant = ['ANA'];
    const f = find(analyse(x), 'balance.dormant.ANA')!;
    expect(f.evidence).toContain('Nothing has been lost');
  });

  it('no finding ever carries a reward, so insights cannot change progression', () => {
    const x = base();
    x.tradingAdherence = { recent: { value: 95, sample: 20 }, previous: { value: 88, sample: 20 } };
    for (const f of analyse(x)) {
      expect(Object.keys(f).sort()).toEqual(
        ['attribute', 'evidence', 'id', 'minimum', 'period', 'sample', 'status', 'suggestion', 'title']);
    }
  });

  it('the documented minimums are the ones in section 9', () => {
    expect(MINIMUMS).toEqual({
      vocabReviewsPerWindow: 40,
      dsaProblemsPerDifficulty: 10,
      dsaProblemsPerTopic: 5,
      tradingSessionsPerWindow: 10,
      workoutWeeksPerWindow: 4,
      aptitudeQuestionsPerWindow: 100,
    });
  });
});

describe('D26 / AC-58 — the two monthly callouts', () => {
  const r = (attribute: Attr, standardOrBetter: number, opportunities: number): CompletionRate =>
    ({ attribute, standardOrBetter, opportunities });

  it('needs 8 opportunities in BOTH months for most improved', () => {
    expect(MIN_OPPORTUNITIES).toBe(8);
    const now = [r('STR', 20, 26), r('ANA', 17, 26)];
    const thin = [r('STR', 3, 7), r('ANA', 2, 7)];
    const c = monthlyCallouts(now, thin);
    expect(c.mostImproved).toBeNull();
    expect(c.mostImprovedNote).toContain('Insufficient data');
  });

  it('picks the largest percentage-point gain', () => {
    const now = [r('STR', 24, 26), r('COM', 22, 26), r('ANA', 17, 26)];
    const before = [r('STR', 13, 26), r('COM', 20, 26), r('ANA', 16, 26)];
    const c = monthlyCallouts(now, before);
    expect(c.mostImproved!.attribute).toBe('STR');
    expect(c.mostImproved!.pointGain).toBeCloseTo(42.3, 0);
  });

  it('most neglected is the lowest rate this month, needing 8 opportunities this month', () => {
    const now = [r('STR', 22, 26), r('ANA', 17, 26)];
    const c = monthlyCallouts(now, []);
    expect(c.mostNeglected!.attribute).toBe('ANA');
    expect(c.mostNeglected!.ratePct).toBeCloseTo(65.4, 1);
    // Most improved still needs a previous month.
    expect(c.mostImproved).toBeNull();
  });

  it('shows Insufficient data for most neglected when nothing reaches 8 opportunities', () => {
    const c = monthlyCallouts([r('STR', 3, 7)], [r('STR', 3, 7)]);
    expect(c.mostNeglected).toBeNull();
    expect(c.mostNeglectedNote).toContain('Insufficient data');
  });

  it('a month where nothing improved says so, rather than naming a fake winner', () => {
    const now = [r('STR', 18, 26), r('ANA', 15, 26)];
    const before = [r('STR', 24, 26), r('ANA', 20, 26)];
    const c = monthlyCallouts(now, before);
    expect(c.mostImproved).toBeNull();
    expect(c.mostImprovedNote).toBe('No attribute improved its Standard completion rate this month.');
  });

  it('the first month ever has no previous month, so only most neglected can show', () => {
    const c = monthlyCallouts([r('STR', 22, 26), r('ANA', 17, 26)], []);
    expect(c.mostImproved).toBeNull();
    expect(c.mostImprovedNote).toContain('no previous month');
    expect(c.mostNeglected).not.toBeNull();
  });
});

describe('percentages are rounded half up to one decimal', () => {
  const r = (attribute: Attr, standardOrBetter: number, opportunities: number): CompletionRate =>
    ({ attribute, standardOrBetter, opportunities });

  it('17 of 26 is 65.4%, not 65.8% — the figure the Achievements board shows as 65%', () => {
    expect(monthlyCallouts([r('ANA', 17, 26)], []).mostNeglected!.ratePct).toBe(65.4);
  });

  it('an exact percentage keeps no spurious half-point', () => {
    expect(monthlyCallouts([r('STR', 20, 25)], []).mostNeglected!.ratePct).toBe(80);
    expect(monthlyCallouts([r('STR', 26, 26)], []).mostNeglected!.ratePct).toBe(100);
    expect(monthlyCallouts([r('STR', 0, 26)], []).mostNeglected!.ratePct).toBe(0);
  });

  it('rounds a true half up', () => {
    // 1 of 16 = 6.25% -> 6.3
    expect(monthlyCallouts([r('STR', 1, 16)], []).mostNeglected!.ratePct).toBe(6.3);
  });
});
