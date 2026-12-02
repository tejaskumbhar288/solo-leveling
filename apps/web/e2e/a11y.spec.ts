// Accessibility, at 390 x 844 (NFR-05).
//
// This is one person's app on one phone, which is exactly why it matters: the Hunter
// uses it every day, often tired, often one-handed, and the System's whole tone rests
// on being readable. The checks are WCAG 2.1 A and AA through axe.
//
// Tap targets are checked here too rather than left to a design review, because the
// 44 px minimum is the one rule a stylesheet can quietly break at any time.
import AxeBuilder from '@axe-core/playwright';
import { expect, test } from '@playwright/test';
import type { Page } from '@playwright/test';

const SESSION = {
  access_token: 'fake', token_type: 'bearer', expires_in: 3600, refresh_token: 'fake',
  user: { id: '00000000-0000-4000-8000-000000000001', email: 'dev@localhost' },
};

const status = {
  displayName: 'Tejas', title: 'Awakened', level: 3, xpIntoLevel: 65, xpForLevel: 140,
  totalHunterXp: 300, hunterRank: 'E', cappedBy: 'DIS', nextHunterRank: null,
  attributes: [
    { code: 'STR', name: 'Strength', rank: 'E', stat: 10, axp: 0, axpToNext: 600, dormant: true, note: 'Dormant' },
    { code: 'INT', name: 'Intelligence', rank: 'E', stat: 22, axp: 157, axpToNext: 600, dormant: false, note: null },
  ],
  streaks: { hunter: 0, hunterMultiplierBp: 100, discipline: 0, bestHunter: 0 },
  today: { day: '2026-12-02', dayType: 'trading', questsAtMinOrBetter: 0, questCount: 5, inProgress: true },
  trading: {
    isTradingDay: true, windowStart: '17:00', windowEnd: '20:00', opensInSeconds: 100,
    closesInSeconds: null, planSaved: false, reportSubmitted: false, approvedDollarSlCents: 2000,
  },
  analysis: { findings: 0, awaitingData: 5, headline: null },
  serverTime: '2026-12-02T10:15:00.000Z',
};

const tierRow = (tier: 1 | 2 | 3, label: string, baseXp: number, met: boolean) =>
  ({ tier, label, baseXp, requirement: `requirement ${label}`, progress: met ? '✓' : '—', met });

const board = {
  day: '2026-12-02', dayType: 'trading', heading: 'WED 2 DEC · DAILY QUESTS',
  pending: { baseXp: 0, clearBonus: 0, multiplierBp: 100, projectedTotal: 0, atMinOrBetter: 0, questCount: 5 },
  quests: [{
    attribute: 'STR', title: 'Workout', subtitle: 'Not started', tier: 0, badge: 'NOT STARTED',
    tiers: [tierRow(1, 'MIN', 10, false), tierRow(2, 'STD', 25, false), tierRow(3, 'BONUS', 35, false)],
    action: { label: 'LOG ACTIVITY', sheet: 'STR' },
  }],
  weeklyReviewAvailable: false,
  rest: { isRestDay: false, remainingThisWeek: 1, declarable: true },
  banners: [], editableUntil: '2026-12-04T21:30:00.000Z', finalized: false,
};

const achievements = {
  unlocked: 1, total: 29, equippedTitle: 'Awakened',
  achievements: [{
    code: 'FIRST_BLOOD', name: 'First Blood', tier: 'Common', condition: 'First quest completed',
    title: null, unlockedOn: '2026-11-03', xp: 25, status: 'valid', statusHistory: [], progress: null,
  }],
};

const analysis = {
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

async function stub(page: Page) {
  await page.addInitScript((s) => {
    localStorage.setItem('slr-auth', JSON.stringify({ ...s, expires_at: Math.floor(Date.now() / 1000) + 3600 }));
  }, SESSION);
  await page.route('**/api/v1/status', (r) => r.fulfill({ json: status }));
  await page.route('**/api/v1/notifications*', (r) => r.fulfill({ json: { notifications: [] } }));
  await page.route('**/api/v1/days/*/board', (r) => r.fulfill({ json: board }));
  await page.route('**/api/v1/achievements', (r) => r.fulfill({ json: achievements }));
  await page.route('**/api/v1/analysis', (r) => r.fulfill({ json: analysis }));
  await page.route('**/api/v1/history*', (r) => r.fulfill({ json: { days: [] } }));
}

const scan = (page: Page) =>
  new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']).analyze();

const SCREENS: [string, string][] = [
  ['the Status screen', '/'],
  ['the Quest Board', '/quests'],
  ['Achievements', '/reports'],
  ['System Analysis', '/reports/analysis'],
  ['History', '/history'],
];

for (const [name, path] of SCREENS) {
  test(`${name} has no WCAG A or AA violations`, async ({ page }) => {
    await stub(page);
    await page.goto(path);
    await page.waitForLoadState('networkidle');

    const { violations } = await scan(page);
    // Named in the failure, so a regression says what broke rather than just a count.
    expect(violations.flatMap((v) => v.nodes.map((nd) => `${v.id}: ${nd.target.join(' ')} — ${nd.failureSummary ?? v.help}`))).toEqual([]);
  });
}

test('a System window is announced and holds focus', async ({ page }) => {
  await stub(page);
  await page.unroute('**/api/v1/notifications*');
  await page.route('**/api/v1/notifications*', (r) => r.fulfill({
    json: {
      notifications: [{
        id: '00000000-0000-4000-8000-000000000009', kind: 'level_up',
        payload: { kind: 'level_up', from: 3, to: 4 },
        requiresAck: false, createdAt: '2026-12-02T03:00:00.000Z', seenAt: null,
      }],
    },
  }));
  await page.goto('/');

  const win = page.getByRole('alertdialog');
  await expect(win).toBeVisible();
  await expect(win).toHaveAttribute('aria-modal', 'true');
  // The button takes focus, so the window can be dismissed without hunting for it.
  await expect(page.getByRole('button', { name: 'CONTINUE' })).toBeFocused();

  const { violations } = await scan(page);
  expect(violations.map((v) => v.id)).toEqual([]);
});

for (const [name, path] of SCREENS) {
  test(`every tap target on ${name} is at least 44 px tall (NFR-05)`, async ({ page }) => {
    await stub(page);
    await page.goto(path);
    await page.waitForLoadState('networkidle');

    const small = await page.evaluate(() => {
      const out: string[] = [];
      for (const el of document.querySelectorAll('button, a[href], input, select')) {
        const r = el.getBoundingClientRect();
        if (r.width === 0 && r.height === 0) continue; // not rendered
        if (r.height < 44) {
          out.push(`${el.tagName.toLowerCase()} "${(el.textContent ?? '').trim().slice(0, 30)}" ${Math.round(r.height)}px`);
        }
      }
      return out;
    });
    expect(small).toEqual([]);
  });
}
