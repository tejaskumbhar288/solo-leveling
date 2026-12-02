// Board 11 · System windows, the rest-day sheet and history, at 390 x 844.
import { expect, test } from '@playwright/test';

const SESSION = {
  access_token: 'fake', token_type: 'bearer', expires_in: 3600, refresh_token: 'fake',
  user: { id: '00000000-0000-4000-8000-000000000001', email: 'dev@localhost' },
};

const status = {
  displayName: 'Tejas', title: null, level: 3, xpIntoLevel: 65, xpForLevel: 140,
  totalHunterXp: 300, hunterRank: 'E', cappedBy: 'DIS', nextHunterRank: null,
  attributes: [], streaks: { hunter: 0, hunterMultiplierBp: 100, discipline: 0, bestHunter: 0 },
  today: { day: '2026-12-02', dayType: 'trading', questsAtMinOrBetter: 0, questCount: 5, inProgress: true },
  trading: {
    isTradingDay: true, windowStart: '17:00', windowEnd: '20:00', opensInSeconds: 100,
    closesInSeconds: null, planSaved: false, reportSubmitted: false, approvedDollarSlCents: 2000,
  },
  analysis: { findings: 0, awaitingData: 5, headline: null },
  serverTime: '2026-12-02T10:15:00.000Z',
};

const note = (id: string, kind: string, payload: unknown, requiresAck = false) => ({
  id: `00000000-0000-4000-8000-00000000000${id}`,
  kind, payload, requiresAck, createdAt: `2026-12-02T0${id}:00:00.000Z`, seenAt: null,
});

const board = {
  day: '2026-12-02', dayType: 'trading', heading: 'WED 2 DEC · DAILY QUESTS',
  pending: { baseXp: 0, clearBonus: 0, multiplierBp: 100, projectedTotal: 0, atMinOrBetter: 0, questCount: 5 },
  quests: [{
    attribute: 'STR', name: 'Exercise', tier: 0, target: '30 minutes', progress: '0 / 30',
    pendingXp: 0, pendingAxp: 0, tiers: [], action: { label: 'LOG WORKOUT', sheet: 'STR' },
  }],
  weeklyReviewAvailable: false,
  rest: { isRestDay: false, remainingThisWeek: 1, declarable: true },
  banners: [], finalized: false,
};

test.beforeEach(async ({ page }) => {
  await page.addInitScript((s) => {
    localStorage.setItem('slr-session', JSON.stringify({ token: s.access_token, expiresAt: Date.now() + 365 * 24 * 3600_000 }));
  }, SESSION);
  await page.route('**/api/v1/status', (r) => r.fulfill({ json: status }));
});

test.describe('board 11 · System windows', () => {
  test('a day-finalized window shows how the Hunter XP was built', async ({ page }) => {
    await page.route('**/api/v1/notifications*', (r) => r.fulfill({
      json: { notifications: [note('1', 'day_finalized', { day: '2026-12-01', hxp: 190, base: 150, clear: 15, multBp: 115 })] },
    }));
    await page.goto('/');

    const win = page.getByRole('alertdialog');
    await expect(win).toBeVisible();
    await expect(win).toContainText('DAY FINALIZED');
    await expect(win).toContainText('×1.15');
    await expect(win).toContainText('+190 Hunter XP');
  });

  test('closing a window marks it seen so it never greets twice', async ({ page }) => {
    let seen = 0;
    await page.route('**/api/v1/notifications/*/seen', (r) => { seen += 1; return r.fulfill({ json: { ok: true } }); });
    await page.route('**/api/v1/notifications*', (r) => r.fulfill({
      json: { notifications: [note('1', 'level_up', { from: 20, to: 21 })] },
    }));
    await page.goto('/');

    await expect(page.getByRole('alertdialog')).toContainText('LEVEL 20 → 21');
    await page.getByRole('button', { name: 'CONTINUE' }).click();
    await expect(page.getByRole('alertdialog')).toHaveCount(0);
    await expect.poll(() => seen).toBe(1);
  });

  test('D32: an overrun window cannot be dismissed by tapping away or by Escape', async ({ page }) => {
    await page.route('**/api/v1/notifications/*/seen', (r) => r.fulfill({ json: { ok: true } }));
    await page.route('**/api/v1/notifications*', (r) => r.fulfill({
      json: { notifications: [note('1', 'risk_overrun', { amountOverCents: 1250, slippageContributed: true }, true)] },
    }));
    await page.goto('/');

    const win = page.getByRole('alertdialog');
    await expect(win).toContainText('DAILY LOSS LIMIT EXCEEDED');
    await expect(win).toContainText('none · not misconduct');

    await page.locator('.slr-sysbackdrop').click({ position: { x: 5, y: 5 } });
    await expect(win).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(win).toBeVisible();

    await page.getByRole('button', { name: /ACKNOWLEDGE/ }).click();
    await expect(win).toHaveCount(0);
  });

  test('a violation window is calm: the Hunter streak continues and no XP is removed', async ({ page }) => {
    await page.route('**/api/v1/notifications*', (r) => r.fulfill({
      json: { notifications: [note('1', 'violation', { rules: ['R5'], message: 'Thanks for reporting honestly. Your Hunter streak continues.' })] },
    }));
    await page.goto('/');

    const win = page.getByRole('alertdialog');
    await expect(win).toContainText('SESSION RECORDED');
    await expect(win).toContainText('Your Hunter streak continues');
    await expect(win).toContainText('XP removed');
    await expect(win).toContainText('none');
  });

  test('a day that credited nothing raises no window at all', async ({ page }) => {
    await page.route('**/api/v1/notifications*', (r) => r.fulfill({
      json: { notifications: [note('1', 'day_finalized', { day: '2026-12-01', hxp: 0, base: 0, clear: 0, multBp: 100 })] },
    }));
    await page.goto('/');
    await expect(page.getByText('[ SYSTEM ] STATUS')).toBeVisible();
    await expect(page.getByRole('alertdialog')).toHaveCount(0);
  });
});

test.describe('the rest-day confirmation sheet', () => {
  test.beforeEach(async ({ page }) => {
    await page.route('**/api/v1/notifications*', (r) => r.fulfill({ json: { notifications: [] } }));
    await page.route('**/api/v1/days/*/board', (r) => r.fulfill({ json: board }));
  });

  test('declaring a rest day asks first, and says what freezes', async ({ page }) => {
    await page.goto('/quests');
    await page.getByRole('button', { name: 'DECLARE REST' }).click();

    const sheet = page.getByRole('dialog');
    await expect(sheet).toContainText('Declare today a rest day?');
    await expect(sheet).toContainText('All streaks freeze');
    await expect(sheet).toContainText('doesn’t count as failed');
    await expect(sheet).toContainText('before you log anything today');
  });

  test('cancelling declares nothing', async ({ page }) => {
    let declared = 0;
    await page.route('**/api/v1/days/*/rest', (r) => { declared += 1; return r.fulfill({ json: board }); });
    await page.goto('/quests');
    await page.getByRole('button', { name: 'DECLARE REST' }).click();
    await page.getByRole('button', { name: 'CANCEL' }).click();

    await expect(page.getByRole('dialog')).toHaveCount(0);
    expect(declared).toBe(0);
  });
});

test.describe('history', () => {
  const day = (over: Record<string, unknown> = {}) => ({
    day: '2026-11-20', dayType: 'trading', finalized: true,
    tiers: { STR: 2, COM: 3, INT: 2, ANA: 1, DIS: 2 },
    creditedHunterXp: 190, creditedAxp: { STR: 24, COM: 30 },
    breakdown: { base: 150, clear: 15, multiplierBp: 115, total: 190 },
    sessionOutcome: 'clean', originalSessionOutcome: 'clean',
    ...over,
  });

  test.beforeEach(async ({ page }) => {
    await page.route('**/api/v1/notifications*', (r) => r.fulfill({ json: { notifications: [] } }));
  });

  test('a month lists its days with what each credited', async ({ page }) => {
    await page.route('**/api/v1/history*', (r) => r.fulfill({
      json: { days: [day(), day({ day: '2026-11-21', finalized: false, creditedHunterXp: 0, breakdown: null, creditedAxp: {}, tiers: {}, sessionOutcome: null, originalSessionOutcome: null })] },
    }));
    await page.goto('/history?month=2026-11');

    await expect(page.getByText('November 2026')).toBeVisible();
    await expect(page.getByText('190 XP')).toBeVisible();
    await expect(page.getByText('open', { exact: true })).toBeVisible();
  });

  test('a day shows the arithmetic that paid it, and that it is paid once', async ({ page }) => {
    await page.route('**/api/v1/days/2026-11-20', (r) => r.fulfill({ json: day() }));
    await page.goto('/history/2026-11-20');

    await expect(page.getByText('×1.15')).toBeVisible();
    await expect(page.getByText(/Credited once and never re-paid/)).toBeVisible();
    await expect(page.getByText(/A correction can only add/)).toBeVisible();
  });

  test('D23: a day still open shows no figures at all', async ({ page }) => {
    await page.route('**/api/v1/days/2026-12-02', (r) => r.fulfill({
      json: day({ day: '2026-12-02', finalized: false, creditedHunterXp: 0, breakdown: null, creditedAxp: {}, tiers: {}, sessionOutcome: null, originalSessionOutcome: null }),
    }));
    await page.goto('/history/2026-12-02');

    await expect(page.getByText('STILL OPEN')).toBeVisible();
    await expect(page.getByText(/no figures here until it has/)).toBeVisible();
    await expect(page.getByText('HOW THE DAY WAS PAID')).toHaveCount(0);
  });

  test('D29: a restated day shows what it first said, and that the XP stayed', async ({ page }) => {
    await page.route('**/api/v1/days/2026-11-20', (r) => r.fulfill({
      json: day({ sessionOutcome: 'major', originalSessionOutcome: 'clean' }),
    }));
    await page.goto('/history/2026-11-20');

    await expect(page.getByText(/First recorded as Clean/)).toBeVisible();
    await expect(page.getByText(/was not taken back/)).toBeVisible();
  });
});
