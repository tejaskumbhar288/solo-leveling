// PRD 4.3 — mastery gates, Reassessment Trials, the Improvement Index and the COM rubric.
import { describe, expect, it } from 'vitest';
import {
  AXP_FOR_RANK, TRIALS, TRIAL_RETRY_DAYS, TRIAL_XP, emptyGateStats, evaluateGates, gatesPassed,
  improvementIndexPct, rankUpView, rubricPassed, trialFor, trialState,
  type GateStats, type TrialAttempt,
} from '../src/gates';
import { attributeRank } from '../src/scoring';
import { ATTRS } from '../src/types';
import type { Attr, Rank } from '../src/types';

const stats = (patch: Partial<{ [K in keyof GateStats]: Partial<GateStats[K]> }> = {}): GateStats => {
  const s = emptyGateStats();
  for (const [k, v] of Object.entries(patch)) Object.assign(s[k as keyof GateStats], v);
  return s;
};
const met = (attr: Attr, rank: Rank, s: GateStats) =>
  Object.fromEntries(evaluateGates(attr, rank, s).map((g) => [g.id, g.met]));

describe('4.3 — the gate table is complete and ordered', () => {
  it('every attribute has gates for D, C, B, A and S', () => {
    for (const attr of ATTRS) {
      for (const rank of ['D', 'C', 'B', 'A', 'S'] as const) {
        expect(evaluateGates(attr, rank, emptyGateStats()).length, `${attr} ${rank}`).toBeGreaterThan(0);
      }
    }
  });

  it('E needs no gates, because it is where everyone starts', () => {
    for (const attr of ATTRS) expect(evaluateGates(attr, 'E', emptyGateStats())).toEqual([]);
  });

  it('the AXP thresholds are the ones in the table', () => {
    expect(AXP_FOR_RANK).toEqual({ D: 600, C: 2000, B: 5000, A: 10000, S: 20000 });
  });

  it('a higher rank never asks for less than the rank below', () => {
    for (const attr of ATTRS) {
      const byId = new Map<string, number[]>();
      for (const rank of ['D', 'C', 'B', 'A', 'S'] as const) {
        for (const g of evaluateGates(attr, rank, emptyGateStats())) {
          if (g.id === 'dis.revenge10' || g.id === 'dis.major30d') continue; // maximums, not minimums
          byId.set(g.id, [...(byId.get(g.id) ?? []), g.required]);
        }
      }
      for (const [id, reqs] of byId) {
        const sorted = [...reqs].sort((a, b) => a - b);
        expect(reqs, `${attr} ${id} must not get easier`).toEqual(sorted);
      }
    }
  });

  it('nothing is met on a blank history', () => {
    for (const attr of ATTRS) {
      for (const rank of ['D', 'C', 'B', 'A', 'S'] as const) {
        expect(gatesPassed(attr, rank, emptyGateStats()), `${attr} ${rank}`).toBe(false);
      }
    }
  });
});

describe('4.3 — Discipline gates', () => {
  it('D needs 10 disciplined sessions', () => {
    expect(gatesPassed('DIS', 'D', stats({ DIS: { disciplinedSessions: 9 } }))).toBe(false);
    expect(gatesPassed('DIS', 'D', stats({ DIS: { disciplinedSessions: 10 } }))).toBe(true);
  });

  it('C needs 30 sessions, 85% adherence over the last 20, and no revenge in the last 10', () => {
    const base = { disciplinedSessions: 30, adherenceLast20: 85, revengeLast10: 0 };
    expect(gatesPassed('DIS', 'C', stats({ DIS: base }))).toBe(true);
    expect(met('DIS', 'C', stats({ DIS: { ...base, adherenceLast20: 84 } }))['dis.adherence20']).toBe(false);
    expect(met('DIS', 'C', stats({ DIS: { ...base, revengeLast10: 1 } }))['dis.revenge10']).toBe(false);
  });

  it('a revenge-trade gate is a MAXIMUM: zero passes, one does not', () => {
    const base = { disciplinedSessions: 30, adherenceLast20: 90 };
    expect(met('DIS', 'C', stats({ DIS: { ...base, revengeLast10: 0 } }))['dis.revenge10']).toBe(true);
    expect(met('DIS', 'C', stats({ DIS: { ...base, revengeLast10: 1 } }))['dis.revenge10']).toBe(false);
  });

  it('B allows at most one major violation in 30 days', () => {
    const base = { disciplinedSessions: 60, adherenceLast40: 90 };
    expect(met('DIS', 'B', stats({ DIS: { ...base, majorViolationsLast30Days: 1 } }))['dis.major30d']).toBe(true);
    expect(met('DIS', 'B', stats({ DIS: { ...base, majorViolationsLast30Days: 2 } }))['dis.major30d']).toBe(false);
  });

  it('adherence with too few sessions is Insufficient data, never a pass', () => {
    const g = evaluateGates('DIS', 'C', stats({ DIS: { disciplinedSessions: 30, adherenceLast20: null, revengeLast10: 0 } }));
    const adherence = g.find((x) => x.id === 'dis.adherence20')!;
    expect(adherence.insufficientData).toBe(true);
    expect(adherence.met).toBe(false);
  });
});

describe('4.3 — Intelligence, Communication, Strength and Analytical gates', () => {
  it('INT D needs 30 solved and 10 of them independent', () => {
    expect(gatesPassed('INT', 'D', stats({ INT: { solved: 30, independent: 9 } }))).toBe(false);
    expect(gatesPassed('INT', 'D', stats({ INT: { solved: 30, independent: 10 } }))).toBe(true);
  });

  it('INT B needs all 18 NeetCode topics', () => {
    const base = { solved: 200, hardsIndependent: 10, independentPctLast50: 65 };
    expect(met('INT', 'B', stats({ INT: { ...base, topicsCovered: 17 } }))['int.topics']).toBe(false);
    expect(met('INT', 'B', stats({ INT: { ...base, topicsCovered: 18 } }))['int.topics']).toBe(true);
  });

  it('COM D needs 100 words at 70% review accuracy', () => {
    expect(gatesPassed('COM', 'D', stats({ COM: { words: 100, reviewAccuracyPct: 69 } }))).toBe(false);
    expect(gatesPassed('COM', 'D', stats({ COM: { words: 100, reviewAccuracyPct: 70 } }))).toBe(true);
  });

  it('COM S additionally needs the retention to have held for 90 days', () => {
    const base = { words: 1500, retentionPct: 85 };
    expect(gatesPassed('COM', 'S', stats({ COM: { ...base, retentionHeld90Days: false } }))).toBe(false);
    expect(gatesPassed('COM', 'S', stats({ COM: { ...base, retentionHeld90Days: true } }))).toBe(true);
  });

  it('STR D counts STANDARD workouts, while C and B count all workouts plus a weekly rhythm', () => {
    expect(gatesPassed('STR', 'D', stats({ STR: { standardWorkouts: 20, workouts: 20 } }))).toBe(true);
    expect(gatesPassed('STR', 'D', stats({ STR: { standardWorkouts: 19, workouts: 60 } }))).toBe(false);
    expect(gatesPassed('STR', 'C', stats({ STR: { workouts: 60, consecutiveWeeksWith4Plus: 7 } }))).toBe(false);
    expect(gatesPassed('STR', 'C', stats({ STR: { workouts: 60, consecutiveWeeksWith4Plus: 8 } }))).toBe(true);
  });

  it('ANA C needs 4 of the 6 areas, and B needs all 6', () => {
    const c = { questions: 400, level2AccuracyPct: 70 };
    expect(gatesPassed('ANA', 'C', stats({ ANA: { ...c, areasCovered: 3 } }))).toBe(false);
    expect(gatesPassed('ANA', 'C', stats({ ANA: { ...c, areasCovered: 4 } }))).toBe(true);
    const b = { questions: 1000, level23AccuracyPct: 75 };
    expect(gatesPassed('ANA', 'B', stats({ ANA: { ...b, areasCovered: 5 } }))).toBe(false);
    expect(gatesPassed('ANA', 'B', stats({ ANA: { ...b, areasCovered: 6 } }))).toBe(true);
  });
});

describe('4.3 — Reassessment Trials', () => {
  const day = '2026-12-01';

  it('there is a trial for every attribute from C upward, and none for D', () => {
    for (const attr of ATTRS) {
      expect(trialFor(attr, 'D'), `${attr} D`).toBeNull();
      for (const rank of ['C', 'B', 'A', 'S'] as const) {
        expect(trialFor(attr, rank), `${attr} ${rank}`).not.toBeNull();
      }
    }
    expect(TRIALS).toHaveLength(20);
  });

  it('D-Rank needs no trial, so its trial lock is open by definition', () => {
    const t = trialState('INT', 'D', [], day);
    expect(t.applicable).toBe(false);
    expect(t.passed).toBe(true);
  });

  it('a Discipline trial is automatic: a run of 10 in a row settles it', () => {
    expect(trialState('DIS', 'C', [], day, { disciplinedRun: 9 }).passed).toBe(false);
    expect(trialState('DIS', 'C', [], day, { disciplinedRun: 10 }).passed).toBe(true);
    expect(trialState('DIS', 'S', [], day, { disciplinedRun: 59 }).passed).toBe(false);
    expect(trialState('DIS', 'S', [], day, { disciplinedRun: 60 }).passed).toBe(true);
  });

  it('a Strength trial is automatic from the Improvement Index', () => {
    expect(trialState('STR', 'C', [], day, { improvementIndexPct: 14 }).passed).toBe(false);
    expect(trialState('STR', 'C', [], day, { improvementIndexPct: 15 }).passed).toBe(true);
    // No baseline yet is not a pass.
    expect(trialState('STR', 'C', [], day, { improvementIndexPct: null }).passed).toBe(false);
  });

  it('a failed trial costs nothing and can be retried after 7 days', () => {
    const attempts: TrialAttempt[] = [{ attribute: 'INT', targetRank: 'C', passed: false, day: '2026-12-01' }];
    expect(TRIAL_RETRY_DAYS).toBe(7);

    const sameDay = trialState('INT', 'C', attempts, '2026-12-01');
    expect(sameDay.passed).toBe(false);
    expect(sameDay.available).toBe(false);
    expect(sameDay.retryAfter).toBe('2026-12-08');

    expect(trialState('INT', 'C', attempts, '2026-12-07').available).toBe(false);
    expect(trialState('INT', 'C', attempts, '2026-12-08').available).toBe(true);
  });

  it('once passed, it stays passed and no cooldown applies', () => {
    const attempts: TrialAttempt[] = [
      { attribute: 'INT', targetRank: 'C', passed: false, day: '2026-12-01' },
      { attribute: 'INT', targetRank: 'C', passed: true, day: '2026-12-08' },
    ];
    const t = trialState('INT', 'C', attempts, '2026-12-09');
    expect(t.passed).toBe(true);
    expect(t.retryAfter).toBeNull();
    expect(t.available).toBe(false);
  });

  it("another attribute's attempts never satisfy this one", () => {
    const attempts: TrialAttempt[] = [{ attribute: 'ANA', targetRank: 'C', passed: true, day: '2026-12-01' }];
    expect(trialState('INT', 'C', attempts, '2026-12-02').passed).toBe(false);
  });

  it('a passed Reassessment Gate is worth 100 Hunter XP (7.2)', () => {
    expect(TRIAL_XP).toBe(100);
  });
});

describe('4.3 — the Strength Improvement Index', () => {
  const baseline = { pushups: 20, plankSeconds: 45, squats: 30, run2kmSeconds: 780 };

  it('averages the four tests, and a FASTER 2 km counts as improvement', () => {
    // +50%, +33%, +33%, and 780 -> 702 is +10%  =>  mean 31.6% -> 32
    expect(improvementIndexPct(baseline, { pushups: 30, plankSeconds: 60, squats: 40, run2kmSeconds: 702 })).toBe(32);
  });

  it('no change is 0%', () => {
    expect(improvementIndexPct(baseline, baseline)).toBe(0);
  });

  it('going backwards is negative, and never a trial pass', () => {
    const idx = improvementIndexPct(baseline, { pushups: 10, plankSeconds: 30, squats: 20, run2kmSeconds: 900 })!;
    expect(idx).toBeLessThan(0);
    expect(trialState('STR', 'C', [], '2026-12-01', { improvementIndexPct: idx }).passed).toBe(false);
  });

  it('a missing baseline gives no index, rather than a misleading zero', () => {
    expect(improvementIndexPct({ pushups: 0, plankSeconds: 45, squats: 30, run2kmSeconds: 780 }, baseline)).toBeNull();
  });
});

describe('4.3 — the Communication rubric', () => {
  it('B needs an average of 3.0 with nothing below 2', () => {
    expect(rubricPassed({ grammar: 3, clarity: 3, vocabulary: 3, sentenceConstruction: 3 }, 'B')).toBe(true);
    expect(rubricPassed({ grammar: 4, clarity: 4, vocabulary: 4, sentenceConstruction: 1 }, 'B')).toBe(false);
    expect(rubricPassed({ grammar: 3, clarity: 3, vocabulary: 3, sentenceConstruction: 2 }, 'B')).toBe(false);
  });

  it('A and S need an average of 3.5 with nothing below 3', () => {
    expect(rubricPassed({ grammar: 4, clarity: 4, vocabulary: 3, sentenceConstruction: 3 }, 'A')).toBe(true);
    expect(rubricPassed({ grammar: 4, clarity: 4, vocabulary: 4, sentenceConstruction: 2 }, 'A')).toBe(false);
    expect(rubricPassed({ grammar: 4, clarity: 3, vocabulary: 3, sentenceConstruction: 3 }, 'S')).toBe(false);
  });

  it('refuses a score outside 1–4 rather than guessing', () => {
    expect(() => rubricPassed({ grammar: 5, clarity: 3, vocabulary: 3, sentenceConstruction: 3 }, 'B')).toThrow();
    expect(() => rubricPassed({ grammar: 3.5, clarity: 3, vocabulary: 3, sentenceConstruction: 3 }, 'B')).toThrow();
  });
});

describe('4.3 — the three locks together', () => {
  const day = '2026-12-01';

  it('a rank-up needs AXP, gates AND the trial; any one missing holds it', () => {
    const full = stats({ DIS: { disciplinedSessions: 30, adherenceLast20: 90, revengeLast10: 0, consecutiveDisciplined: 10 } });

    const v = rankUpView('DIS', 'D', 2000, full, [], day, { disciplinedRun: 10 });
    expect(v.allLocksOpen).toBe(true);

    expect(rankUpView('DIS', 'D', 1999, full, [], day, { disciplinedRun: 10 }).allLocksOpen).toBe(false);
    const noGates = stats({ DIS: { disciplinedSessions: 29, adherenceLast20: 90, revengeLast10: 0 } });
    expect(rankUpView('DIS', 'D', 2000, noGates, [], day, { disciplinedRun: 10 }).allLocksOpen).toBe(false);
    expect(rankUpView('DIS', 'D', 2000, full, [], day, { disciplinedRun: 9 }).allLocksOpen).toBe(false);
  });

  it('locks 1 and 2 open with the trial not taken spawns a Reassessment Gate quest', () => {
    const s = stats({ INT: { solved: 100, mediumsIndependent: 40, independentPctLast30: 50 } });
    const v = rankUpView('INT', 'D', 2000, s, [], day);
    expect(v.gateQuestDue).toBe(true);
    expect(v.allLocksOpen).toBe(false);

    const passed: TrialAttempt[] = [{ attribute: 'INT', targetRank: 'C', passed: true, day }];
    const after = rankUpView('INT', 'D', 2000, s, passed, day);
    expect(after.gateQuestDue).toBe(false);
    expect(after.allLocksOpen).toBe(true);
  });

  it('E to D opens with AXP and gates alone, because D has no trial', () => {
    const s = stats({ ANA: { questions: 100, accuracyPct: 60 } });
    const v = rankUpView('ANA', 'E', 600, s, [], day);
    expect(v.next).toBe('D');
    expect(v.trial.applicable).toBe(false);
    expect(v.gateQuestDue).toBe(false);
    expect(v.allLocksOpen).toBe(true);
  });

  it('feeds attributeRank, which still climbs one step at a time', () => {
    // AXP enough for C, but the C gates are not met: the rank stops at D.
    const s = stats({ ANA: { questions: 100, accuracyPct: 60 } });
    const rank = attributeRank('E', 2000,
      (r) => gatesPassed('ANA', r, s),
      (r) => trialState('ANA', r, [], day).passed);
    expect(rank).toBe('D');
  });

  it('S-Rank is the top: there is no next rank to work towards', () => {
    const v = rankUpView('INT', 'S', 999_999, emptyGateStats(), [], day);
    expect(v.next).toBeNull();
    expect(v.allLocksOpen).toBe(false);
  });
});
