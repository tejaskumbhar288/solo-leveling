// Board 10 · Profile and settings, at 390 x 844.
//
// What these guard is the wording that stops the screen being a way around the System:
// a change applies from tomorrow, the Dollar SL of the tier you are on is not editable,
// and a title is cosmetic.
import { expect, test } from '@playwright/test';

const SESSION = {
  access_token: 'fake', token_type: 'bearer', expires_in: 3600, refresh_token: 'fake',
  user: { id: '00000000-0000-4000-8000-000000000001', email: 'dev@localhost' },
};

const TARGETS = {
  STR: { minMinutes: 15, bonusSessions: 2, dailyMinuteCap: 90, sundayMinMinutes: 10, sundayStdMinutes: 20, sundayBonusLongMinutes: 45 },
  COM: { minReviewedWords: 5, stdNewWords: 5, stdGrammarExercises: 1, stdRewrites: 3, bonusNewWords: 8, saturdayMinReviewedWords: 10, saturdayBonusSentences: 5 },
  INT: { minProblems: 1, stdProblems: 5, bonusProblems: 7, bonusRevisions: 2, saturdayMinRevisions: 1, saturdayStdRevisions: 3, saturdayBonusRevisions: 5, sundayMinWeakTopic: 1, sundayStdWeakTopic: 3, sundayBonusWeakTopic: 5 },
  ANA: { minMinutes: 10, stdQuestions: 10, bonusQuestions: 20 },
  DIS: { studyMinMinutes: 15, studyStdMinutes: 30, studyStdTakeaways: 3 },
};

const RULES = [
  { id: 'R1', severity: 'major', group: 'schedule', text: 'All trades were on a scheduled day, inside the window', active: true, autoChecked: false, requiresMaxDailyLoss: false },
  { id: 'R3a', severity: 'major', group: 'risk', text: "Every trade's planned Dollar SL was within my approved Dollar SL", active: true, autoChecked: true, requiresMaxDailyLoss: false },
  { id: 'R3c', severity: 'major', group: 'risk', text: 'I never opened a trade whose planned Dollar SL could take the day past my max daily loss', active: true, autoChecked: false, requiresMaxDailyLoss: true },
  { id: 'J', severity: 'minor', group: 'journal', text: 'Journal written', active: true, autoChecked: false, requiresMaxDailyLoss: false },
];

const settings = (over: Record<string, unknown> = {}) => ({
  displayName: 'Tejas',
  equippedTitle: null,
  availableTitles: [{ code: 'THE_WEAKEST_HUNTER', name: 'Awakened' }],
  general: {
    version: 1, effectiveFromDay: '2026-12-02', tz: 'Asia/Kolkata', resetTime: '03:00',
    reminders: { plan: '16:30', window: '17:00', checklist: '20:15', nudge: '21:30' },
  },
  schedule: { version: 1, effectiveFromDay: '2026-12-02', weekdays: [1, 2, 3, 4, 5], windowStart: '17:00', windowEnd: '20:00' },
  holidays: [],
  targets: { version: 1, effectiveFromDay: '2026-12-02', targets: TARGETS },
  rules: { version: 1, effectiveFromDay: '2026-12-02', rules: RULES },
  risk: {
    tierNo: 1, approvedDollarSlCents: 2000, maxDailyLossCents: null,
    tiers: [
      { tierNo: 1, dollarSlCents: 2000, maxDailyLossCents: null, requiredRank: 'E', consistencySessions: 0 },
      { tierNo: 2, dollarSlCents: null, maxDailyLossCents: null, requiredRank: 'C', consistencySessions: 30 },
    ],
    dollarSlEditable: false,
  },
  restDaysPerWeek: 1,
  strengthBaselines: null,
  pendingFrom: null,
  disciplineRank: 'E',
  ...over,
});

const status = {
  displayName: 'Tejas', title: null, level: 12, xpIntoLevel: 100, xpForLevel: 300,
  totalHunterXp: 3000, hunterRank: 'E', cappedBy: 'DIS', nextHunterRank: null,
  attributes: [], streaks: { hunter: 0, hunterMultiplierBp: 100, discipline: 0, bestHunter: 0 },
  today: { day: '2026-12-02', dayType: 'trading', questsAtMinOrBetter: 0, questCount: 5, inProgress: true },
  trading: {
    isTradingDay: true, windowStart: '17:00', windowEnd: '20:00', opensInSeconds: 100,
    closesInSeconds: null, planSaved: false, reportSubmitted: false, approvedDollarSlCents: 2000,
  },
  analysis: { findings: 0, awaitingData: 0, headline: null },
  serverTime: '2026-12-02T10:15:00.000Z',
};

test.beforeEach(async ({ page }) => {
  await page.addInitScript((s) => {
    localStorage.setItem('slr-session', JSON.stringify({ token: s.access_token, expiresAt: Date.now() + 365 * 24 * 3600_000 }));
  }, SESSION);
  await page.route('**/api/v1/status', (r) => r.fulfill({ json: status }));
});

test.describe('board 10 · profile and settings', () => {
  test('says plainly that the Dollar SL of the tier you are on is not editable here', async ({ page }) => {
    await page.route('**/api/v1/settings', (r) => r.fulfill({ json: settings() }));
    await page.goto('/profile');

    await expect(page.getByText('You are on Tier 1: maximum $20')).toBeVisible();
    await expect(page.getByText(/goes through the assessment, 24 hours of cooling-off/)).toBeVisible();
    await expect(page.getByLabel('Tier 1 Dollar SL')).toHaveAttribute('readonly', '');
    // A higher tier is a plan, not a permission, so it stays editable.
    await expect(page.getByLabel('Tier 2 Dollar SL')).not.toHaveAttribute('readonly', '');
  });

  test('a pending change is announced with the day it takes effect (FR-02)', async ({ page }) => {
    await page.route('**/api/v1/settings', (r) => r.fulfill({ json: settings({ pendingFrom: '2026-12-03' }) }));
    await page.goto('/profile');

    await expect(page.getByText('Pending from 2026-12-03')).toBeVisible();
    await expect(page.getByText(/Until then today keeps the settings it opened with/)).toBeVisible();
  });

  test('a title is offered as cosmetic, and says so', async ({ page }) => {
    await page.route('**/api/v1/settings', (r) => r.fulfill({ json: settings() }));
    await page.goto('/profile');

    await expect(page.getByText('cosmetic · never a rank')).toBeVisible();
    await expect(page.getByRole('button', { name: 'AWAKENED' })).toBeVisible();
    await expect(page.getByText('A title changes nothing: it earns no XP and caps no rank.')).toBeVisible();
  });

  test('the max daily loss explains that only scaling waits on it', async ({ page }) => {
    await page.route('**/api/v1/settings', (r) => r.fulfill({ json: settings() }));
    await page.goto('/profile');

    await expect(page.getByText(/R3c is inactive while it is unset, and scaling waits on it/)).toBeVisible();
    // Setting it the first time is immediate, so no review is asked for.
    await page.getByLabel('Max daily loss', { exact: true }).fill('40');
    await expect(page.getByText('Raising it takes a review and 24 hours')).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'SAVE THE LIMIT' })).toBeVisible();
  });

  test('raising a limit that is already set asks for the review and the 24 hours (FR-47)', async ({ page }) => {
    const withLimit = settings();
    withLimit.risk.maxDailyLossCents = 4000 as never;
    await page.route('**/api/v1/settings', (r) => r.fulfill({ json: withLimit }));
    await page.goto('/profile');

    await expect(page.getByText(/R3c is active/)).toBeVisible();
    await page.getByLabel('Max daily loss', { exact: true }).fill('80');
    await expect(page.getByText('Raising it takes a review and 24 hours')).toBeVisible();
    await expect(page.getByRole('button', { name: 'START THE 24 HOURS' })).toBeVisible();

    // Lowering it needs neither.
    await page.getByLabel('Max daily loss', { exact: true }).fill('20');
    await expect(page.getByText('Raising it takes a review and 24 hours')).toHaveCount(0);
  });

  test('the rule set says a retired rule still applies to the sessions that answered it', async ({ page }) => {
    await page.route('**/api/v1/settings', (r) => r.fulfill({ json: settings() }));
    await page.goto('/profile');

    await expect(page.getByText(/A retired rule stays on every session that already answered it/)).toBeVisible();
    await expect(page.getByLabel('Rule R3a active')).toBeVisible();
    await expect(page.getByText('Checked by the System from your trades.')).toBeVisible();
    await expect(page.getByText('Inactive while the max daily loss is unset.')).toBeVisible();
  });

  test('the Strength baselines can be recorded, and are framed as a starting point', async ({ page }) => {
    await page.route('**/api/v1/settings', (r) => r.fulfill({ json: settings() }));
    await page.goto('/profile');

    await expect(page.getByText(/They are a starting point, not a target/)).toBeVisible();
    for (const label of ['Push-ups', 'Plank seconds', 'Squats', '2 km run seconds']) {
      await expect(page.getByLabel(label)).toBeVisible();
    }
  });

  test('every control on the screen is at least 32 px tall, and the main ones 44 (NFR-12)', async ({ page }) => {
    await page.route('**/api/v1/settings', (r) => r.fulfill({ json: settings() }));
    await page.goto('/profile');
    for (const el of await page.locator('.slr-btn, .slr-chip, .slr-input').all()) {
      const box = await el.boundingBox();
      if (box) expect(box.height).toBeGreaterThanOrEqual(32);
    }
    for (const el of await page.locator('.slr-btn').all()) {
      const box = await el.boundingBox();
      if (box) expect(box.height).toBeGreaterThanOrEqual(44);
    }
  });
});
