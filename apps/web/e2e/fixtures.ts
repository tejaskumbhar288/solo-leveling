// The stubbed screens the visual and accessibility suites both render.
//
// One fixture, two suites: if a screen's shape changes, both a screenshot and an axe
// scan should notice, and they should be looking at the same thing when they do.
//
// Every object here is parsed against its real Zod schema by `fixtures.test.ts`. That
// test exists because the first version of this file was wrong in a way nothing
// caught: it used `code` and `name` on an attribute where the contract says
// `attribute`, so the Status screen rendered cards with no label and dropped the
// Discipline panel entirely — and the accessibility suite had been scanning that
// half-empty screen and calling it clean.
import type { Page } from '@playwright/test';
import type { AchievementsView, AnalysisView, BoardView, StatusView } from '@slr/contracts';

export const SESSION = {
  access_token: 'fake', token_type: 'bearer', expires_in: 3600, refresh_token: 'fake',
  user: { id: '00000000-0000-4000-8000-000000000001', email: 'dev@localhost' },
};

const attr = (
  attribute: 'STR' | 'COM' | 'INT' | 'ANA' | 'DIS',
  rank: 'E' | 'D' | 'C', stat: number, axp: number,
  opts: { dormant?: boolean; note?: string } = {},
): StatusView['attributes'][number] => ({
  attribute, rank, stat, axp, axpToNextRank: 600 - axp,
  dormant: opts.dormant ?? false,
  note: opts.note ?? `${axp} of 600 AXP to ${rank === 'E' ? 'D' : 'C'}`,
});

export const status: StatusView = {
  displayName: 'Tejas', title: 'Awakened', level: 3, xpIntoLevel: 65, xpForLevel: 140,
  totalHunterXp: 300, hunterRank: 'E', cappedBy: 'DIS',
  nextHunterRank: {
    rank: 'D',
    needs: [
      { label: 'Every attribute at D', met: false },
      { label: 'Discipline at D', met: false },
    ],
  },
  attributes: [
    attr('STR', 'E', 10, 0, { dormant: true, note: 'Dormant — no session in 14 days' }),
    attr('COM', 'E', 18, 102),
    attr('INT', 'E', 22, 157),
    attr('ANA', 'E', 15, 64),
    attr('DIS', 'E', 12, 48),
  ],
  streaks: { hunter: 0, hunterMultiplierBp: 100, discipline: 0, bestHunter: 4 },
  today: { day: '2026-12-02', dayType: 'trading', questsAtMinOrBetter: 0, questCount: 5, inProgress: true },
  trading: {
    isTradingDay: true, windowStart: '17:00', windowEnd: '20:00', opensInSeconds: 100,
    closesInSeconds: null, planSaved: false, reportSubmitted: false, approvedDollarSlCents: 2000,
  },
  analysis: { findings: 1, awaitingData: 1, headline: 'Medium problems need revision.' },
  serverTime: '2026-12-02T10:15:00.000Z',
};

const tierRow = (tier: 1 | 2 | 3, label: 'MIN' | 'STD' | 'BONUS', baseXp: number, met: boolean) =>
  ({ tier, label, baseXp, requirement: `requirement ${label}`, progress: met ? '✓' : '—', met });

const quest = (
  attribute: 'STR' | 'COM' | 'INT' | 'ANA' | 'DIS',
  title: string, sheet: string,
): BoardView['quests'][number] => ({
  attribute, title, subtitle: 'Not started', tier: 0, badge: 'NOT STARTED',
  tiers: [tierRow(1, 'MIN', 10, false), tierRow(2, 'STD', 25, false), tierRow(3, 'BONUS', 35, false)],
  action: { label: 'LOG ACTIVITY', sheet },
});

export const board: BoardView = {
  day: '2026-12-02', dayType: 'trading', heading: 'WED 2 DEC · DAILY QUESTS',
  pending: { baseXp: 0, clearBonus: 0, multiplierBp: 100, projectedTotal: 0, atMinOrBetter: 0, questCount: 5 },
  quests: [
    quest('STR', 'Workout', 'STR'),
    quest('COM', 'English', 'COM'),
    quest('INT', 'NeetCode', 'INT'),
    quest('ANA', 'Aptitude', 'ANA'),
    quest('DIS', 'Trading discipline', 'DIS'),
  ],
  weeklyReviewAvailable: false,
  rest: { isRestDay: false, remainingThisWeek: 1, declarable: true },
  banners: [],
  editableUntil: '2026-12-04T21:30:00.000Z',
  finalized: false,
};

export const achievements: AchievementsView = {
  unlocked: 1, total: 29, equippedTitle: 'Awakened',
  achievements: [
    {
      code: 'FIRST_BLOOD', name: 'First Blood', tier: 'Common', condition: 'First quest completed',
      title: null, unlockedOn: '2026-11-03', xp: 25, status: 'valid', statusHistory: [], progress: null,
    },
    {
      code: 'IRON_WILL', name: 'Iron Will', tier: 'Rare', condition: '30 days without a rule violation',
      title: 'Disciplined', unlockedOn: null, xp: 150, status: null, statusHistory: [],
      progress: { current: 4, required: 30 },
    },
  ],
};

export const analysis: AnalysisView = {
  updatedAt: '2026-12-02T03:00:00.000Z', historySince: '2026-11-02',
  needsAttention: 1, insufficientData: 1,
  findings: [
    {
      id: 'int.difficulty.M', attribute: 'INTELLIGENCE', title: 'Medium problems need revision.',
      evidence: '13 of the last 20 Medium problems needed a hint.', status: 'needs_attention',
      sample: '20 Medium problems', period: '2026-11-02 – 2026-12-02',
      minimum: '10 problems at that difficulty', suggestion: '3 Medium re-solves on Saturday',
    },
    {
      id: 'com.retention', attribute: 'COMMUNICATION', title: 'Vocabulary retention trend',
      evidence: 'Compares review accuracy over two 4-week windows.', status: 'insufficient_data',
      sample: '0 reviews in the latest window', period: '2026-11-02 – 2026-12-02',
      minimum: '40 reviews in each of two 4-week windows', suggestion: null,
    },
  ],
};

export const history = {
  days: [
    {
      day: '2026-12-01', dayType: 'trading' as const, finalized: true,
      tiers: { STR: 2 as const, INT: 3 as const },
      creditedHunterXp: 85, creditedAxp: { STR: 25, INT: 35 },
      breakdown: { base: 60, clear: 25, multiplierBp: 100, total: 85 },
      sessionOutcome: 'Followed the plan', originalSessionOutcome: 'Followed the plan',
    },
  ],
};

export async function stub(page: Page) {
  await page.addInitScript((s) => {
    localStorage.setItem('slr-session', JSON.stringify({ token: s.access_token, expiresAt: Date.now() + 365 * 24 * 3600_000 }));
  }, SESSION);
  await page.route('**/api/v1/status', (r) => r.fulfill({ json: status }));
  await page.route('**/api/v1/notifications*', (r) => r.fulfill({ json: { notifications: [] } }));
  await page.route('**/api/v1/days/*/board', (r) => r.fulfill({ json: board }));
  await page.route('**/api/v1/achievements', (r) => r.fulfill({ json: achievements }));
  await page.route('**/api/v1/analysis', (r) => r.fulfill({ json: analysis }));
  await page.route('**/api/v1/history*', (r) => r.fulfill({ json: history }));
}

export const SCREENS: [string, string][] = [
  ['the Status screen', '/'],
  ['the Quest Board', '/quests'],
  ['Achievements', '/reports'],
  ['System Analysis', '/reports/analysis'],
  ['History', '/history'],
];
