import { expect, test } from '@playwright/test';

// The Quest Board against a stubbed API: the board's wiring is what is under test here,
// and the real server is covered by the API suite against a real Postgres.
const SESSION = {
  access_token: 'fake', token_type: 'bearer', expires_in: 3600, refresh_token: 'fake',
  user: { id: '00000000-0000-4000-8000-000000000001', email: 'dev@localhost' },
};

const STATUS = {
  displayName: 'Tejas', title: null, level: 1, xpIntoLevel: 0, xpForLevel: 100,
  totalHunterXp: 0, hunterRank: 'E', cappedBy: 'DIS', nextHunterRank: null,
  attributes: [], streaks: { hunter: 0, hunterMultiplierBp: 100, discipline: 0, bestHunter: 0 },
  today: { day: '2026-12-01', dayType: 'trading', questsAtMinOrBetter: 0, questCount: 5, inProgress: true },
  trading: {
    isTradingDay: true, windowStart: '17:00', windowEnd: '20:00', opensInSeconds: 4500,
    closesInSeconds: null, planSaved: false, reportSubmitted: false, approvedDollarSlCents: 2000,
  },
  analysis: { findings: 0, awaitingData: 0, headline: null },
  serverTime: '2026-12-01T10:15:00.000Z',
};

const tierRow = (tier: 1 | 2 | 3, label: string, baseXp: number, met: boolean) =>
  ({ tier, label, baseXp, requirement: `requirement ${label}`, progress: met ? '✓' : '—', met });

const boardWith = (strTier: 0 | 1 | 2, baseXp: number) => ({
  day: '2026-12-01', dayType: 'trading', heading: 'TRADING DAY',
  pending: { baseXp, clearBonus: 0, multiplierBp: 100, projectedTotal: baseXp, atMinOrBetter: strTier > 0 ? 1 : 0, questCount: 5 },
  quests: [{
    attribute: 'STR', title: 'Workout', subtitle: strTier > 0 ? 'Logged: 45 min' : 'Not started',
    tier: strTier, badge: ['NOT STARTED', 'MIN ✓', 'STD ✓'][strTier],
    tiers: [tierRow(1, 'MIN', 10, strTier >= 1), tierRow(2, 'STD', 25, strTier >= 2), tierRow(3, 'BONUS', 35, false)],
    action: { label: 'LOG ACTIVITY', sheet: 'STR' },
  }],
  weeklyReviewAvailable: false,
  rest: { isRestDay: false, remainingThisWeek: 1, declarable: strTier === 0 },
  banners: [], editableUntil: '2026-12-03T21:30:00.000Z', finalized: false,
});

test.describe('the Quest Board at 390 x 844', () => {
  test.beforeEach(async ({ page }) => {
    await page.addInitScript((s) => {
      localStorage.setItem('slr-session', JSON.stringify({ token: s.access_token, expiresAt: Date.now() + 365 * 24 * 3600_000 }));
    }, SESSION);
    await page.route('**/api/v1/status', (r) => r.fulfill({ json: STATUS }));
  });

  test('shows the day template, pending XP and the tier criteria', async ({ page }) => {
    await page.route('**/api/v1/days/*/board', (r) => r.fulfill({ json: boardWith(0, 0) }));
    await page.goto('/quests');

    await expect(page.getByRole('heading', { name: 'TRADING DAY' })).toBeVisible();
    await expect(page.getByText('resets 03:00')).toBeVisible();
    await expect(page.getByText('Base Hunter XP · pending')).toBeVisible();
    await expect(page.getByText('nothing is ticked by hand')).toBeVisible();
    await expect(page.getByText('MIN 10')).toBeVisible();
    await expect(page.getByText('STD 25')).toBeVisible();
    await expect(page.getByText('BONUS 35')).toBeVisible();
  });

  test('a tier is never tickable: there is no control that sets one', async ({ page }) => {
    await page.route('**/api/v1/days/*/board', (r) => r.fulfill({ json: boardWith(0, 0) }));
    await page.goto('/quests');

    // Every button on the board opens a sheet or declares rest; none completes a quest.
    const labels = await page.locator('button, a').allInnerTexts();
    for (const l of labels) {
      expect(l).not.toMatch(/\b(complete|mark done|tick|claim)\b/i);
    }
    await expect(page.locator('input[type="checkbox"]')).toHaveCount(0);
  });

  test('logging through the sheet sends a command and repaints from the server', async ({ page }) => {
    let posted: { headers: Record<string, string>; body: unknown } | null = null;
    await page.route('**/api/v1/days/*/board', (r) => r.fulfill({ json: boardWith(0, 0) }));
    await page.route('**/api/v1/logs', async (route) => {
      posted = { headers: route.request().headers(), body: route.request().postDataJSON() };
      await route.fulfill({ json: boardWith(2, 25) });
    });

    await page.goto('/quests');
    await page.getByRole('button', { name: 'LOG ACTIVITY' }).click();
    await expect(page.getByRole('dialog', { name: 'LOG ACTIVITY' })).toBeVisible();
    await page.getByRole('button', { name: 'SAVE', exact: true }).click();

    // The board now shows what the SERVER returned, not a guess made on the device.
    await expect(page.getByText('STD ✓')).toBeVisible();
    await expect(page.getByRole('dialog')).toHaveCount(0);

    expect(posted).not.toBeNull();
    expect(posted!.headers['idempotency-key']).toMatch(/^[0-9a-f-]{36}$/);
    const body = posted!.body as { id: string; payload: { kind: string; minutes: number } };
    expect(body.payload.kind).toBe('workout');
    expect(body.payload.minutes).toBe(45);
    // The log id and the Idempotency-Key are both client UUIDs.
    expect(body.id).toMatch(/^[0-9a-f-]{36}$/);
  });

  test('the sheet calculates rather than asking for a tier', async ({ page }) => {
    await page.route('**/api/v1/days/*/board', (r) => r.fulfill({ json: boardWith(0, 0) }));
    await page.goto('/quests');
    await page.getByRole('button', { name: 'LOG ACTIVITY' }).click();

    await expect(page.getByText('CALCULATED')).toBeVisible();
    await expect(page.getByText(/MIN ✓ \(≥15 min\)/)).toBeVisible();

    // Drop below the Minimum and the sheet says so, without naming a tier to pick.
    await page.getByLabel('Minutes').fill('10');
    await expect(page.getByText('10 min — Minimum needs 15')).toBeVisible();
  });

  test('a finalized day disables logging and says an incident can still be reported', async ({ page }) => {
    const b = { ...boardWith(0, 0), finalized: true, banners: [{
      kind: 'finalized', title: 'This day has finalized',
      body: 'Its rewards are credited and it is read-only. A trading incident can still be reported for it.',
    }] };
    await page.route('**/api/v1/days/*/board', (r) => r.fulfill({ json: b }));
    await page.goto('/quests');

    await expect(page.getByText('This day has finalized')).toBeVisible();
    await expect(page.getByText(/incident can still be reported/)).toBeVisible();
    await expect(page.getByRole('button', { name: 'LOG ACTIVITY' })).toBeDisabled();
  });

  test('every control on the board is at least 44 px tall (NFR-12)', async ({ page }) => {
    await page.route('**/api/v1/days/*/board', (r) => r.fulfill({ json: boardWith(0, 0) }));
    await page.goto('/quests');
    for (const el of await page.locator('.slr-screen button, .slr-screen a').all()) {
      const box = await el.boundingBox();
      if (box) expect(box.height).toBeGreaterThanOrEqual(44);
    }
  });
});
