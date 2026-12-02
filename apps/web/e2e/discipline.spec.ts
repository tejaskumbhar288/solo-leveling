import { expect, test } from '@playwright/test';

const SESSION = {
  access_token: 'fake', token_type: 'bearer', expires_in: 3600, refresh_token: 'fake',
  user: { id: '00000000-0000-4000-8000-000000000001', email: 'dev@localhost' },
};

const RULES = [
  { id: 'R1', severity: 'major', group: 'schedule', text: 'All trades were on a scheduled day, inside the window', autoChecked: false, inactive: false },
  { id: 'R3a', severity: 'major', group: 'risk', text: "Every trade's planned Dollar SL was within my approved Dollar SL", autoChecked: true, inactive: false },
  { id: 'R3c', severity: 'major', group: 'risk', text: 'I never opened a trade whose planned Dollar SL could take the day past my max daily loss', autoChecked: false, inactive: true },
  { id: 'R5', severity: 'major', group: 'behaviour', text: 'No revenge trades', autoChecked: false, inactive: false },
  { id: 'R7', severity: 'minor', group: 'behaviour', text: 'I managed trades according to plan', autoChecked: false, inactive: false },
];

const sessionView = (over: Record<string, unknown> = {}) => ({
  day: '2026-12-01',
  window: { start: '17:00', end: '20:00', open: true, closesInSeconds: 7200 },
  plan: null, planSavedAt: null, planBeforeWindow: false,
  checkInAt: null, checkInInWindow: false,
  trades: [], answers: {}, journal: null, noTrade: null,
  rules: RULES, approvedDollarSlCents: 2000, maxDailyLossCents: null,
  status: null, outcome: null, pending: true,
  editableUntil: '2026-12-03T21:30:00.000Z', blocks: [],
  ...over,
});

const dashboard = (over: Record<string, unknown> = {}) => ({
  rank: { rank: 'E', stat: 10, axp: 0, axpToNext: 600 },
  sessionStreak: 0, daysWithoutRevenge: 3,
  today: sessionView(), weeklyFocus: null,
  adherence: { last7: null, allTime: null, series: [] },
  violationsByRule: [], offScheduleIncidents: 0, unverifiedSessions: 0,
  risk: {
    approvedDollarSlCents: 2000, maxDailyLossCents: null, weekDollarSlCents: [],
    stopsWidened: 0, slippageCents: 0, slippageTrades: 0, overruns: 0, riskReviewOutstanding: false,
  },
  calendar: Array.from({ length: 21 }, (_, i) => ({ day: `2026-11-${String(16 + i).padStart(2, '0')}`, cell: 'weekend' })),
  disciplineVsOutcome: null,
  ...over,
});

test.describe('the Discipline tab at 390 x 844', () => {
  test.beforeEach(async ({ page }) => {
    await page.addInitScript((s) => {
      localStorage.setItem('slr-session', JSON.stringify({ token: s.access_token, expiresAt: Date.now() + 365 * 24 * 3600_000 }));
    }, SESSION);
    await page.route('**/api/v1/status', (r) => r.fulfill({ json: {
      displayName: 'Tejas', title: null, level: 1, xpIntoLevel: 0, xpForLevel: 100,
      totalHunterXp: 0, hunterRank: 'E', cappedBy: 'DIS', nextHunterRank: null, attributes: [],
      streaks: { hunter: 0, hunterMultiplierBp: 100, discipline: 0, bestHunter: 0 },
      today: { day: '2026-12-01', dayType: 'trading', questsAtMinOrBetter: 0, questCount: 5, inProgress: true },
      trading: { isTradingDay: true, windowStart: '17:00', windowEnd: '20:00', opensInSeconds: null, closesInSeconds: 7200, planSaved: false, reportSubmitted: false, approvedDollarSlCents: 2000 },
      analysis: { findings: 0, awaitingData: 0, headline: null },
      serverTime: '2026-12-01T12:30:00.000Z',
    } }));
  });

  test('an outstanding risk review is announced, and says honesty still keeps the streak (D33)', async ({ page }) => {
    await page.route('**/api/v1/discipline/dashboard', (r) => r.fulfill({ json: dashboard({
      risk: { ...dashboard().risk, riskReviewOutstanding: true },
    }) }));
    await page.goto('/discipline');

    await expect(page.getByText('A risk review is outstanding')).toBeVisible();
    await expect(page.getByText(/risk-control bypass/)).toBeVisible();
    await expect(page.getByText(/keeps[\s\S]*your Hunter streak/)).toBeVisible();
  });

  test('an off-schedule incident stays visible even with no rule broken in a session', async ({ page }) => {
    await page.route('**/api/v1/discipline/dashboard', (r) => r.fulfill({ json: dashboard({
      offScheduleIncidents: 1, violationsByRule: [],
    }) }));
    await page.goto('/discipline');
    await expect(page.getByText('Off-schedule incidents: 1 (major)')).toBeVisible();
  });

  test('the P&L matrix is absent until P&L is logged, and labels a profitable break a failure', async ({ page }) => {
    await page.route('**/api/v1/discipline/dashboard', (r) => r.fulfill({ json: dashboard() }));
    await page.goto('/discipline');
    await expect(page.getByText('DISCIPLINE vs OUTCOME')).toHaveCount(0);

    await page.route('**/api/v1/discipline/dashboard', (r) => r.fulfill({ json: dashboard({
      disciplineVsOutcome: { disciplinedWin: 9, disciplinedLoss: 7, undisciplinedWin: 1, undisciplinedLoss: 1 },
    }) }));
    await page.reload();
    await expect(page.getByText('DISCIPLINE vs OUTCOME')).toBeVisible();
    await expect(page.getByText('still failure')).toBeVisible();
    await expect(page.getByText(/P&L never affects XP, ranks or scaling/)).toBeVisible();
  });

  test('the report marks R3a auto-checked and R3c inactive, and neither can be answered', async ({ page }) => {
    await page.route('**/api/v1/discipline/dashboard', (r) => r.fulfill({ json: dashboard() }));
    await page.route('**/api/v1/trading/sessions/*', (r) => r.fulfill({ json: sessionView() }));
    await page.goto('/discipline/session/2026-12-01/trade');

    await expect(page.getByText('MAJOR · AUTO-CHECKED')).toBeVisible();
    await expect(page.getByText('INACTIVE · LIMIT NOT SET')).toBeVisible();

    const rows = page.locator('.slr-rule');
    const auto = rows.filter({ hasText: 'AUTO-CHECKED' });
    await expect(auto.locator('button').first()).toBeDisabled();
    const inactive = rows.filter({ hasText: 'INACTIVE' });
    await expect(inactive.locator('button').first()).toBeDisabled();
  });

  test('a Dollar SL over the approved maximum is flagged before the report is sent (R3a)', async ({ page }) => {
    await page.route('**/api/v1/discipline/dashboard', (r) => r.fulfill({ json: dashboard() }));
    await page.route('**/api/v1/trading/sessions/*', (r) => r.fulfill({ json: sessionView() }));
    await page.goto('/discipline/session/2026-12-01/trade');

    await expect(page.getByText(/✓ planned risk within the \$20/)).toBeVisible();
    await page.locator('.slr-trade input').first().fill('25');
    await expect(page.getByText(/✕ \$25 is over your approved maximum/)).toBeVisible();
    await expect(page.getByText('VIOLATION · DOLLAR SL (R3a)')).toBeVisible();
  });

  test('hesitation on a no-trade day previews a Minor slip, never a major violation', async ({ page }) => {
    await page.route('**/api/v1/discipline/dashboard', (r) => r.fulfill({ json: dashboard() }));
    await page.route('**/api/v1/trading/sessions/*', (r) => r.fulfill({ json: sessionView({ checkInAt: '2026-12-01T12:40:00.000Z', checkInInWindow: true }) }));
    await page.goto('/discipline/session/2026-12-01/no-trade');

    await expect(page.getByText('DISCIPLINED · NO TRADE')).toBeVisible();
    await expect(page.getByText(/same Discipline XP/)).toBeVisible();
    await expect(page.getByText(/Patient Hunter \+1/)).toBeVisible();

    await page.getByRole('button', { name: 'YES · I HESITATED' }).click();
    await expect(page.getByText('MINOR SLIP · HESITATION')).toBeVisible();
    await expect(page.getByText(/Discipline streak still continues/)).toBeVisible();
  });

  test("the 'other' reason cannot be submitted without its one line", async ({ page }) => {
    await page.route('**/api/v1/discipline/dashboard', (r) => r.fulfill({ json: dashboard() }));
    await page.route('**/api/v1/trading/sessions/*', (r) => r.fulfill({ json: sessionView() }));
    await page.goto('/discipline/session/2026-12-01/no-trade');

    await page.getByRole('radio', { name: /Other legitimate reason/ }).click();
    await expect(page.getByRole('button', { name: 'SUBMIT NO-TRADE REPORT' })).toBeDisabled();
    await page.getByLabel('Reason in one line (required)').fill('Family event; planned day off.');
    await expect(page.getByRole('button', { name: 'SUBMIT NO-TRADE REPORT' })).toBeEnabled();
  });

  test('the incident screen promises the Hunter streak and paid rewards are untouched', async ({ page }) => {
    await page.route('**/api/v1/discipline/dashboard', (r) => r.fulfill({ json: dashboard() }));
    await page.goto('/discipline/incident');

    await expect(page.getByText(/Hunter streak and today’s quests intact/)).toBeVisible();
    await expect(page.getByText(/no deadline/)).toBeVisible();
    await expect(page.getByText(/XP, AXP and weekly rewards already paid are never taken back/)).toBeVisible();
    await expect(page.getByRole('button', { name: 'RECORD INCIDENT' })).toBeDisabled();
  });
});
