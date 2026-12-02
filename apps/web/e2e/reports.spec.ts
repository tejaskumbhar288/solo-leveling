// Boards 9 and 9b · Achievements, statistics and System Analysis, at 390 x 844.
//
// What these guard is the honesty of the two screens: an achievement invalidated by a
// late incident keeps its date and its XP, and a finding below its minimum sample says
// so instead of concluding.
import { expect, test } from '@playwright/test';

const SESSION = {
  access_token: 'fake', token_type: 'bearer', expires_in: 3600, refresh_token: 'fake',
  user: { id: '00000000-0000-4000-8000-000000000001', email: 'dev@localhost' },
};

const ach = (over: Record<string, unknown> = {}) => ({
  code: 'RULE_KEEPER', name: 'Rule Keeper', tier: 'Rare',
  condition: '20 Clean sessions, every rule Yes', title: null,
  unlockedOn: '2026-11-20', xp: 50, status: 'valid', statusHistory: [], progress: null,
  ...over,
});

const achievements = (over: Record<string, unknown> = {}) => ({
  unlocked: 2,
  total: 29,
  equippedTitle: 'Awakened',
  achievements: [
    ach(),
    ach({
      code: 'MASTER_OF_DISCIPLINE', name: 'Master of Discipline', tier: 'Epic',
      condition: 'Discipline streak reaches 30 sessions', title: 'Master of Discipline',
      unlockedOn: null, xp: 100, status: null, progress: { current: 7, required: 30 },
    }),
    ach({
      code: 'FIRST_BLOOD', name: 'First Blood', tier: 'Common',
      condition: 'First quest completed', unlockedOn: '2026-11-03', xp: 25,
    }),
  ],
  ...over,
});

const analysis = (findings: unknown[]) => ({
  updatedAt: '2026-12-02T03:00:00.000Z',
  historySince: '2026-11-02',
  needsAttention: findings.filter((f) => (f as { status: string }).status === 'needs_attention').length,
  insufficientData: findings.filter((f) => (f as { status: string }).status === 'insufficient_data').length,
  findings,
});

const monthly = {
  month: '2026-11', version: 1, hunterXp: 5376, levelFrom: 1, levelTo: 20,
  bestStreak: 25, raidClears: 1,
  axpByAttribute: { STR: 740, COM: 741, INT: 591, ANA: 554, DIS: 720 },
  standardCompletion: [
    { attribute: 'STR', standardOrBetter: 22, opportunities: 26 },
    { attribute: 'COM', standardOrBetter: 22, opportunities: 26 },
    { attribute: 'INT', standardOrBetter: 22, opportunities: 26 },
    { attribute: 'ANA', standardOrBetter: 17, opportunities: 26 },
    { attribute: 'DIS', standardOrBetter: 21, opportunities: 22 },
  ],
  mostImproved: null,
  mostNeglected: { attribute: 'ANA', percent: 65, of: 26 },
  mostImprovedNote: 'Insufficient data · no previous month with 8 or more Standard opportunities',
  mostNeglectedNote: null,
};

const status = {
  displayName: 'Tejas', title: 'Awakened', level: 20, xpIntoLevel: 1, xpForLevel: 2,
  totalHunterXp: 5376, hunterRank: 'D', cappedBy: 'DIS', nextHunterRank: null,
  attributes: [], streaks: { hunter: 25, hunterMultiplierBp: 115, discipline: 3, bestHunter: 25 },
  today: { day: '2026-12-02', dayType: 'trading', questsAtMinOrBetter: 0, questCount: 5, inProgress: true },
  trading: {
    isTradingDay: true, windowStart: '17:00', windowEnd: '20:00', opensInSeconds: 100,
    closesInSeconds: null, planSaved: false, reportSubmitted: false, approvedDollarSlCents: 2000,
  },
  analysis: { findings: 1, awaitingData: 4, headline: 'Medium problems need revision.' },
  serverTime: '2026-12-02T10:15:00.000Z',
};

test.beforeEach(async ({ page }) => {
  await page.addInitScript((s) => {
    localStorage.setItem('slr-session', JSON.stringify({ token: s.access_token, expiresAt: Date.now() + 365 * 24 * 3600_000 }));
  }, SESSION);
  await page.route('**/api/v1/status', (r) => r.fulfill({ json: status }));
});

test.describe('board 9 · achievements and statistics', () => {
  test('shows the count, the rewards and that a title is cosmetic', async ({ page }) => {
    await page.route('**/api/v1/achievements', (r) => r.fulfill({ json: achievements() }));
    await page.goto('/reports');

    await expect(page.getByText('2 / 29')).toBeVisible();
    await expect(page.getByText('Equipped title · cosmetic')).toBeVisible();
    await expect(page.getByText(/Common 25 · Rare 50 · Epic 100 Hunter XP/)).toBeVisible();
    await expect(page.getByText(/Achievements never give AXP and are never multiplied/)).toBeVisible();
  });

  test('D29: an invalidated achievement keeps its date and its Hunter XP', async ({ page }) => {
    await page.route('**/api/v1/achievements', (r) => r.fulfill({
      json: achievements({
        achievements: [ach({
          status: 'historically_invalidated',
          statusHistory: [{ status: 'historically_invalidated', at: '2026-11-28T03:00:00.000Z', cause: null }],
        })],
      }),
    }));
    await page.goto('/reports');

    await expect(page.locator('.slr-rep__invalid')).toContainText('HISTORICALLY INVALIDATED');
    await expect(page.getByText(/the unlock date and the Hunter XP stay exactly as they were/)).toBeVisible();
    await expect(page.getByText(/Unlocked 2026-11-20 · 50 Hunter XP/)).toBeVisible();
  });

  test('an unearned achievement shows how far along it is, never a penalty', async ({ page }) => {
    await page.route('**/api/v1/achievements', (r) => r.fulfill({ json: achievements() }));
    await page.goto('/reports');
    await expect(page.getByText('7 / 30')).toBeVisible();
  });

  test('no achievement condition mentions a Dollar SL, a tier or profit', async ({ page }) => {
    await page.route('**/api/v1/achievements', (r) => r.fulfill({ json: achievements() }));
    await page.goto('/reports');
    await expect(page.getByText(/No achievement is ever tied to Dollar SL, tier changes or profit/)).toBeVisible();
  });

  test('the statistics tab reports the month, and names no callout without the data', async ({ page }) => {
    await page.route('**/api/v1/achievements', (r) => r.fulfill({ json: achievements() }));
    await page.route('**/api/v1/reports/monthly/*', (r) => r.fulfill({ json: monthly }));
    await page.goto('/reports');
    await page.getByRole('tab', { name: 'STATISTICS' }).click();

    await expect(page.getByText('5,376')).toBeVisible();
    await expect(page.getByText('1 → 20')).toBeVisible();
    await expect(page.getByText(/Insufficient data · no previous month/)).toBeVisible();
  });
});

test.describe('board 9b · System Analysis', () => {
  const insufficient = {
    id: 'com.retention', attribute: 'COMMUNICATION', title: 'Vocabulary retention trend',
    evidence: 'Compares review accuracy over the last 4 weeks with the 4 weeks before.',
    status: 'insufficient_data', sample: '255 reviews in one window', period: '2026-11-02 – 2026-12-02',
    minimum: '40 reviews in each of two 4-week windows', suggestion: null,
  };
  const attention = {
    id: 'int.difficulty.M', attribute: 'INTELLIGENCE', title: 'Medium problems need revision.',
    evidence: '13 of the last 20 Medium problems needed a hint or the solution (65%, flag at ≥50%).',
    status: 'needs_attention', sample: '20 Medium problems', period: '2026-11-02 – 2026-12-02',
    minimum: '10 problems at that difficulty', suggestion: '3 Medium re-solves on Saturday',
  };

  test('every finding carries its sample, period and minimum', async ({ page }) => {
    await page.route('**/api/v1/analysis', (r) => r.fulfill({ json: analysis([attention, insufficient]) }));
    await page.goto('/reports/analysis');

    await expect(page.getByText('1').first()).toBeVisible();
    await expect(page.getByText('need attention')).toBeVisible();
    await expect(page.getByText('insufficient data', { exact: true })).toBeVisible();
    await expect(page.getByText('20 Medium problems', { exact: true })).toBeVisible();
    await expect(page.getByText('10 problems at that difficulty')).toBeVisible();
    await expect(page.getByText('40 reviews in each of two 4-week windows')).toBeVisible();
  });

  test('a finding below its minimum says so instead of concluding', async ({ page }) => {
    await page.route('**/api/v1/analysis', (r) => r.fulfill({ json: analysis([insufficient]) }));
    await page.goto('/reports/analysis');

    await expect(page.locator('.slr-an__status')).toHaveText('INSUFFICIENT DATA');
    await expect(page.getByText(/the System shows “Insufficient data” instead of a conclusion/)).toBeVisible();
    await expect(page.getByText(/Suggested:/)).toHaveCount(0);
  });

  test('a suggestion is marked optional and worth no XP', async ({ page }) => {
    await page.route('**/api/v1/analysis', (r) => r.fulfill({ json: analysis([attention]) }));
    await page.goto('/reports/analysis');

    await expect(page.getByText(/Suggested: 3 Medium re-solves on Saturday — optional, and worth no extra XP/)).toBeVisible();
    await expect(page.getByText(/Findings never change Hunter XP, AXP, streaks or ranks/)).toBeVisible();
  });
});
