import { describe, expect, it } from 'vitest';
import {
  AptitudeLog, ApproveUpgrade, BASE_PATH, COMMANDS, CreateLog, GrammarLog, LocalDay, LOG_KINDS,
  LogPayload, PROBLEM_STATUS, PROBLEM_TITLE, ProblemCode, PositiveCents, QUERIES, DEFAULT_RULE_IDS,
  SetMaxDailyLoss, SetSchedule, SetTiers, SettingsView, SignedCents, SubmitAssessmentReview,
  SubmitNoTrade, SubmitSessionReport, Timezone, TradeEntry, WallTime, buildPath, pathParams, problem,
} from '../src/index';

const ok = <T>(s: { safeParse: (v: unknown) => { success: boolean; data?: T } }, v: unknown) => {
  const r = s.safeParse(v);
  expect(r.success, JSON.stringify(r)).toBe(true);
  return r.data as T;
};
const bad = (s: { safeParse: (v: unknown) => { success: boolean } }, v: unknown) =>
  expect(s.safeParse(v).success).toBe(false);

const uuid = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const NOW = '2026-12-01T12:00:00.000Z';

describe('primitives (ADR-006: integer cents only; PRD 6.1: local days)', () => {
  it('LocalDay accepts a calendar date and rejects anything else', () => {
    ok(LocalDay, '2026-12-01');
    bad(LocalDay, '2026-13-01');
    bad(LocalDay, '2026-12-01T03:00:00Z');
    bad(LocalDay, '01-12-2026');
  });

  it('money is integer cents: no fractions, no negatives for risk amounts', () => {
    ok(PositiveCents, 2000);
    bad(PositiveCents, 20.5);
    bad(PositiveCents, 0);
    bad(PositiveCents, -2000);
  });

  it('P&L alone may be negative, because it never enters a check (PRD 1)', () => {
    ok(SignedCents, -4200);
    ok(SignedCents, 0);
    bad(SignedCents, -42.5);
  });

  it('WallTime is a 24-hour HH:MM and Timezone must be a real IANA zone', () => {
    ok(WallTime, '03:00');
    ok(WallTime, '23:59');
    bad(WallTime, '24:00');
    bad(WallTime, '3:00');
    ok(Timezone, 'Asia/Kolkata');
    bad(Timezone, 'Mars/Olympus');
  });
});

describe('activity logs (FR-05: a quest is never ticked by hand)', () => {
  it('every typed log kind in Stage 5 section 8 parses, and an unknown kind does not', () => {
    const samples: Record<(typeof LOG_KINDS)[number], unknown> = {
      workout: { kind: 'workout', category: 'STR', activity: 'planned', minutes: 48, intensity: 'moderate' },
      recovery: { kind: 'recovery', category: 'STR', minutes: 20 },
      strength_assessment: { kind: 'strength_assessment', category: 'STR', pushups: 22, plankSeconds: 50, squats: 34, run2kmSeconds: 760 },
      new_word: { kind: 'new_word', category: 'COM', word: 'Concise', meaning: 'Clear in few words', usage: 'Keep the update concise.' },
      word_review: { kind: 'word_review', category: 'COM', word: 'Concise', correct: true },
      grammar: { kind: 'grammar', category: 'COM', topic: 'articles', attempted: 10, correct: 7 },
      rewrite: { kind: 'rewrite', category: 'COM', before: 'Kindly do the needful', after: 'Could you update the report by Friday?' },
      writing: { kind: 'writing', category: 'COM', text: 'A short professional paragraph for the weekly assessment.' },
      problem: { kind: 'problem', category: 'INT', name: 'Two Sum', difficulty: 'E', independence: 'independent' },
      aptitude: { kind: 'aptitude', category: 'ANA', area: 'logical', level: 1, attempted: 10, correct: 7, minutes: 14 },
      study: { kind: 'study', category: 'DIS', minutes: 30, takeaways: ['Size before entry', 'No chasing', 'Walk away at 2 losers'] },
    };
    expect(LOG_KINDS).toHaveLength(11);
    expect(Object.keys(samples).sort()).toEqual([...LOG_KINDS].sort());
    for (const kind of LOG_KINDS) ok(LogPayload, samples[kind]);
    bad(LogPayload, { kind: 'tier_tick', category: 'STR' });
  });

  it('there is no field anywhere that sets a tier or an XP amount directly', () => {
    const json = JSON.stringify(Object.values(COMMANDS).map((c) => Object.keys((c.body as { shape?: object }).shape ?? {})));
    expect(json).not.toMatch(/"tier"|"hunterXp"|"axp"|"xp"/i);
  });

  it('a workout log carries minutes and intensity, and the day cap is applied by the engine (A11)', () => {
    const log = ok(CreateLog, {
      id: uuid(1), occurredAt: NOW,
      payload: { kind: 'workout', category: 'STR', activity: 'planned', minutes: 48, intensity: 'moderate' },
    });
    expect(log.payload).toMatchObject({ minutes: 48, intensity: 'moderate' });
    bad(CreateLog, { id: uuid(1), occurredAt: NOW, payload: { kind: 'workout', category: 'STR', activity: 'planned', minutes: 0, intensity: 'moderate' } });
  });

  it('correct can never exceed attempted (grammar and aptitude)', () => {
    ok(GrammarLog, { kind: 'grammar', category: 'COM', topic: 'articles', attempted: 10, correct: 7 });
    bad(GrammarLog, { kind: 'grammar', category: 'COM', topic: 'articles', attempted: 10, correct: 11 });
    ok(AptitudeLog, { kind: 'aptitude', category: 'ANA', area: 'logical', level: 1, attempted: 10, correct: 7, minutes: 14 });
    bad(AptitudeLog, { kind: 'aptitude', category: 'ANA', area: 'logical', level: 1, attempted: 10, correct: 12, minutes: 14 });
  });

  it('a problem log records difficulty and independence, the inputs INT AXP needs (PRD 4.1)', () => {
    const p = ok(LogPayload, {
      kind: 'problem', category: 'INT', name: 'Longest Repeating Character Replacement',
      difficulty: 'M', independence: 'independent',
    });
    expect(p).toMatchObject({ difficulty: 'M', independence: 'independent', isRevision: false });
  });
});

describe('trading commands (PRD 5.2–5.4, D24, OD-3)', () => {
  const trade = { id: uuid(2), entryAt: NOW, plannedDollarSlCents: 1800, exitType: 'stop' as const };

  it('a trade records planned Dollar SL; actual loss and P&L stay optional (OD-3)', () => {
    const t = ok(TradeEntry, trade);
    expect(t.actualLossCents ?? null).toBeNull();
    ok(TradeEntry, { ...trade, actualLossCents: 2100, pnlCents: -2100 });
  });

  it('a session report needs at least one trade and keeps the journal optional', () => {
    ok(SubmitSessionReport, { trades: [trade], answers: { R2: true, R4: true }, journal: 'Waited for the 15m close.' });
    bad(SubmitSessionReport, { trades: [], answers: {} });
  });

  it('PRD 5.3: the rule set is open, so a rule id is shape-checked and never stripped', () => {
    expect([...DEFAULT_RULE_IDS]).toEqual(['R1', 'R2', 'R3a', 'R3b', 'R3c', 'R4', 'R5', 'R6', 'R7', 'R8', 'J']);
    const r = ok(SubmitSessionReport, { trades: [trade], answers: { R1: true, R3b: false, J: true } });
    expect(r.answers).toEqual({ R1: true, R3b: false, J: true });

    // A rule added later must be answerable, or PRD 5.3's "rules can be added" is a lie.
    expect(ok(SubmitSessionReport, { trades: [trade], answers: { NEWS_CHECK: true } }).answers)
      .toEqual({ NEWS_CHECK: true });

    // Rejecting rather than stripping matters: a typo must never read as "rule followed".
    bad(SubmitSessionReport, { trades: [trade], answers: { r1: false } });
    bad(SubmitSessionReport, { trades: [trade], answers: { '': false } });
    // Which ids exist on a given day is the day's rule set, checked by the API, not here.
  });

  it("PRD 5.4: a no-trade reason of 'other' must be written in one line", () => {
    ok(SubmitNoTrade, { reason: 'no_valid_setup', hesitation: false });
    bad(SubmitNoTrade, { reason: 'other', hesitation: false });
    ok(SubmitNoTrade, { reason: 'other', hesitation: false, note: 'Family event; planned day off.' });
  });

  it('hesitation is always asked, so fear is never recorded as patience (PRD 5.4)', () => {
    bad(SubmitNoTrade, { reason: 'no_valid_setup' });
  });
});

describe('scaling (PRD 5.7 safety rules)', () => {
  const tiers = [
    { tierNo: 1, dollarSlCents: 2000, maxDailyLossCents: 4000, requiredRank: 'E' as const, consistencySessions: 0 },
    { tierNo: 2, dollarSlCents: 3000, maxDailyLossCents: 6000, requiredRank: 'C' as const, consistencySessions: 30 },
  ];

  it("each tier's Dollar SL must be higher than the tier below", () => {
    ok(SetTiers, { tiers });
    bad(SetTiers, { tiers: [tiers[0], { ...tiers[1], dollarSlCents: 1500 }] });
    bad(SetTiers, { tiers: [tiers[0], { ...tiers[1], dollarSlCents: 2000 }] });
  });

  it('an unconfigured tier does not break the ordering check (amounts are never invented)', () => {
    ok(SetTiers, { tiers: [tiers[0], { ...tiers[1], dollarSlCents: null, maxDailyLossCents: null }] });
  });

  it('the assessment cannot pass while the losses are unacceptable', () => {
    ok(SubmitAssessmentReview, { canAcceptLosses: true, executionChanges: 'Half size for a week.', stepDownTrigger: 'Two risk slips.' });
    bad(SubmitAssessmentReview, { canAcceptLosses: false, executionChanges: 'x', stepDownTrigger: 'y' });
  });

  it('an approval needs a confirm token and the acknowledged amounts, so no accidental raise is possible', () => {
    ok(ApproveUpgrade, { tierNo: 2, confirmToken: uuid(3), acknowledgedDollarSlCents: 3000, acknowledgedMaxDailyLossCents: 6000 });
    bad(ApproveUpgrade, { tierNo: 2, acknowledgedDollarSlCents: 3000, acknowledgedMaxDailyLossCents: 6000 });
  });

  it('FR-47: raising the max daily loss carries its review; setting or lowering it does not', () => {
    ok(SetMaxDailyLoss, { cents: 4000 });
    ok(SetMaxDailyLoss, { cents: 8000, review: { whyRaising: 'Account grew.', whatChanges: 'Stop after two losers.' } });
  });

  it('AC-30: Settings can never edit the approved Dollar SL directly', () => {
    expect(SettingsView.shape.risk.shape.dollarSlEditable.value).toBe(false);
  });
});

describe('settings versioning (FR-02)', () => {
  it('the window must close after it opens', () => {
    ok(SetSchedule, { weekdays: [1, 2, 3, 4, 5], windowStart: '17:00', windowEnd: '20:00' });
    bad(SetSchedule, { weekdays: [1, 2, 3, 4, 5], windowStart: '20:00', windowEnd: '17:00' });
  });

  it('weekdays may be emptied, which makes every day non-trading', () => {
    ok(SetSchedule, { weekdays: [], windowStart: '17:00', windowEnd: '20:00' });
    bad(SetSchedule, { weekdays: [0], windowStart: '17:00', windowEnd: '20:00' });
    bad(SetSchedule, { weekdays: [8], windowStart: '17:00', windowEnd: '20:00' });
  });
});

describe('problem codes (Stage 5 section 4)', () => {
  it('every code has a status and the calm wording of its screen', () => {
    for (const code of ProblemCode.options) {
      expect(PROBLEM_STATUS[code], code).toBeGreaterThanOrEqual(400);
      expect(PROBLEM_TITLE[code], code).toBeTruthy();
    }
  });

  it('NOT_ELIGIBLE carries the failed checks so the screen shows them unchanged', () => {
    const p = problem('NOT_ELIGIBLE', undefined, { failed: ['Run 7 of 30 consecutive disciplined sessions'] });
    expect(p).toMatchObject({ code: 'NOT_ELIGIBLE', status: 409, failed: ['Run 7 of 30 consecutive disciplined sessions'] });
  });

  it('the Stage 5 codes are all present', () => {
    for (const c of ['DAY_FINALIZED', 'SCALING_REQUIRED', 'RISK_REVIEW_OUTSTANDING', 'REST_DAY_UNAVAILABLE',
      'OUTSIDE_WINDOW', 'NOT_ELIGIBLE', 'COOLING_OFF_ACTIVE', 'VALIDATION_FAILED', 'CONFLICT']) {
      expect(ProblemCode.options).toContain(c);
    }
  });
});

describe('endpoint registry', () => {
  it('no two routes share a method and path', () => {
    const all = [
      ...Object.values(QUERIES).map((q) => `GET ${q.path}`),
      ...Object.values(COMMANDS).map((c) => `${c.method} ${c.path}`),
    ];
    expect(new Set(all).size).toBe(all.length);
  });

  it('every command returns the read model its screen repaints from (Stage 5 section 4 step 6)', () => {
    for (const [name, c] of Object.entries(COMMANDS)) {
      expect(c.returns, name).toBeTruthy();
      expect(c.method, name).not.toBe('GET');
    }
  });

  it('every route is under one base path and its parameters are resolvable', () => {
    expect(BASE_PATH).toBe('/api/v1');
    for (const def of [...Object.values(QUERIES), ...Object.values(COMMANDS)]) {
      expect(def.path.startsWith('/')).toBe(true);
      const params = Object.fromEntries(pathParams(def.path).map((p) => [p, 'x']));
      expect(buildPath(def.path, params)).not.toMatch(/:/);
    }
  });

  it('buildPath refuses to build a path with a missing parameter', () => {
    expect(() => buildPath('/days/:date/board')).toThrow(/missing path parameter date/);
    expect(buildPath('/days/:date/board', { date: '2026-12-01' })).toBe('/days/2026-12-01/board');
  });

  it('the Stage 5 read models all have an endpoint', () => {
    for (const q of ['status', 'board', 'attribute', 'session', 'disciplineDashboard', 'scalingProgression',
      'scalingState', 'weeklyReview', 'monthlyReport', 'analysis', 'achievements', 'ledger',
      'notifications', 'settings']) {
      expect(Object.keys(QUERIES)).toContain(q);
    }
  });
});

describe('a command that creates something declares the id it returns', () => {
  it("startAssessment returns the state AND the assessment's id", () => {
    const shape = COMMANDS.startAssessment.returns.shape as Record<string, unknown>;
    expect(shape.assessmentId).toBeTruthy();
    expect(shape.currentTier).toBeTruthy();
  });

  it('reportIncident returns the dashboard AND the incident id', () => {
    const shape = COMMANDS.reportIncident.returns.shape as Record<string, unknown>;
    expect(shape.incidentId).toBeTruthy();
    expect(shape.adherence).toBeTruthy();
  });

  it('setMaxDailyLoss says whether it applied or went into cooling-off', () => {
    const shape = COMMANDS.setMaxDailyLoss.returns.shape as Record<string, unknown>;
    expect(shape.immediate).toBeTruthy();
    expect(shape.requestId).toBeTruthy();
  });

  it('an undeclared field is STRIPPED, which is why the above matter', () => {
    const parsed = COMMANDS.startAssessment.returns.safeParse({
      currentTier: 1, approvedDollarSlCents: 2000, maxDailyLossCents: null,
      disciplineRank: 'C', phase: 'stable',
      eligibility: { tierNo: 2, eligible: true, run: 30, requiredRun: 30, runStartedOn: null, failed: [], reentry: null },
      pending: null, probation: null, noticeShown: false, preview: null, tiers: [],
      assessmentId: '00000000-0000-4000-8000-000000000001',
      somethingUndeclared: 'gone',
    });
    expect(parsed.success).toBe(true);
    expect(parsed.data).not.toHaveProperty('somethingUndeclared');
    expect(parsed.data).toHaveProperty('assessmentId');
  });
});
