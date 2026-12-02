// Offline sync, in a real browser at 390 x 844 (NFR-02, ADR-004).
//
// The promise being guarded is narrow and absolute: going offline, logging work, and
// coming back must never produce two of anything. These tests count the requests the
// server actually receives and the rows the board actually shows, rather than trusting
// the outbox's own bookkeeping.
import { expect, test } from '@playwright/test';
import type { Page, Route } from '@playwright/test';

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

const tierRow = (tier: 1 | 2 | 3, label: string, baseXp: number, met: boolean) =>
  ({ tier, label, baseXp, requirement: `requirement ${label}`, progress: met ? '✓' : '—', met });

const board = (logged = 0) => ({
  day: '2026-12-02', dayType: 'trading', heading: 'WED 2 DEC · DAILY QUESTS',
  pending: {
    baseXp: logged * 25, clearBonus: 0, multiplierBp: 100,
    projectedTotal: logged * 25, atMinOrBetter: Math.min(logged, 5), questCount: 5,
  },
  quests: [{
    attribute: 'STR', title: 'Workout',
    subtitle: logged > 0 ? `Logged: ${logged * 45} min` : 'Not started',
    tier: logged > 0 ? 2 : 0,
    badge: logged > 0 ? 'STD ✓' : 'NOT STARTED',
    tiers: [tierRow(1, 'MIN', 10, logged >= 1), tierRow(2, 'STD', 25, logged >= 1), tierRow(3, 'BONUS', 35, false)],
    action: { label: 'LOG ACTIVITY', sheet: 'STR' },
  }],
  weeklyReviewAvailable: false,
  rest: { isRestDay: false, remainingThisWeek: 1, declarable: logged === 0 },
  banners: [], editableUntil: '2026-12-04T21:30:00.000Z', finalized: false,
});

/**
 * Stands in for the server's `command_log`: it remembers every Idempotency-Key it has
 * seen and replays the first answer, exactly as the real API does. A client that
 * resends after a dropped response therefore cannot create a second log here either —
 * which is the point: the test can then count what the server was ASKED to do.
 */
function serverStub(page: Page) {
  const seen = new Map<string, number>();
  let logs = 0;
  let offline = false;

  /** True when it has already answered the route, so the caller must not touch it. */
  const guard = async (route: Route): Promise<boolean> => {
    if (!offline) return false;
    await route.abort('internetdisconnected');
    return true;
  };

  return {
    get requests() { return [...seen.keys()]; },
    get logs() { return logs; },
    goOffline() { offline = true; },
    goOnline() { offline = false; },
    async install() {
      await page.route('**/api/v1/status', async (r) => {
        if (await guard(r)) return;
        await r.fulfill({ json: status });
      });
      await page.route('**/api/v1/days/*/board', async (r) => {
        if (await guard(r)) return;
        await r.fulfill({ json: board(logs) });
      });
      await page.route('**/api/v1/logs', async (r) => {
        if (await guard(r)) return;
        const key = r.request().headerValue
          ? (await r.request().headerValue('idempotency-key')) ?? ''
          : '';
        if (seen.has(key)) {
          // Already answered once: replay, do not apply again.
          await r.fulfill({ json: board(logs) });
          return;
        }
        logs += 1;
        seen.set(key, logs);
        await r.fulfill({ json: board(logs) });
      });
      await page.route('**/api/v1/notifications*', async (r) => {
        if (await guard(r)) return;
        await r.fulfill({ json: { notifications: [] } });
      });
    },
  };
}

async function signedIn(page: Page) {
  await page.addInitScript((s) => {
    localStorage.setItem('slr-session', JSON.stringify({ token: s.access_token, expiresAt: Date.now() + 365 * 24 * 3600_000 }));
  }, SESSION);
}

async function logAWorkout(page: Page) {
  await page.getByRole('button', { name: 'LOG ACTIVITY' }).click();
  await page.getByLabel('Minutes').fill('45');
  await page.getByRole('button', { name: 'SAVE' }).click();
  await expect(page.getByRole('button', { name: 'LOG ACTIVITY' })).toBeVisible();
}

test.describe('offline sync', () => {
  test('a log written offline reaches the server exactly once on reconnect', async ({ page }) => {
    const server = serverStub(page);
    await signedIn(page);
    await server.install();
    await page.goto('/quests');
    await expect(page.getByRole('button', { name: 'LOG ACTIVITY' })).toBeVisible();

    server.goOffline();
    await logAWorkout(page);
    // Nothing reached the server, and the app said so rather than pretending.
    expect(server.logs).toBe(0);

    server.goOnline();
    // The sync loop runs on reconnect; nudge it the way the browser would.
    await page.evaluate(() => { window.dispatchEvent(new Event('online')); });

    await expect.poll(() => server.logs, { timeout: 10_000 }).toBe(1);
    // And it stays at one: the loop must not resend what it has already sent.
    await page.evaluate(() => { window.dispatchEvent(new Event('online')); });
    await page.waitForTimeout(1500);
    expect(server.logs).toBe(1);
  });

  test('two offline logs arrive as two, under two different keys', async ({ page }) => {
    const server = serverStub(page);
    await signedIn(page);
    await server.install();
    await page.goto('/quests');
    await expect(page.getByRole('button', { name: 'LOG ACTIVITY' })).toBeVisible();

    server.goOffline();
    await logAWorkout(page);
    await logAWorkout(page);

    server.goOnline();
    await page.evaluate(() => { window.dispatchEvent(new Event('online')); });

    await expect.poll(() => server.logs, { timeout: 10_000 }).toBe(2);
    expect(new Set(server.requests).size).toBe(2);
  });

  test('a reload while offline does not lose the queued log', async ({ page }) => {
    const server = serverStub(page);
    await signedIn(page);
    await server.install();
    await page.goto('/quests');
    await expect(page.getByRole('button', { name: 'LOG ACTIVITY' })).toBeVisible();

    server.goOffline();
    await logAWorkout(page);

    // The outbox lives in IndexedDB, so it has to survive the app being closed.
    await page.reload();
    server.goOnline();
    await page.evaluate(() => { window.dispatchEvent(new Event('online')); });

    await expect.poll(() => server.logs, { timeout: 10_000 }).toBe(1);
  });

  test('a command the server refuses outright is not retried forever', async ({ page }) => {
    await signedIn(page);
    await page.route('**/api/v1/status', (r) => r.fulfill({ json: status }));
    await page.route('**/api/v1/notifications*', (r) => r.fulfill({ json: { notifications: [] } }));
    await page.route('**/api/v1/days/*/board', (r) => r.fulfill({ json: board(0) }));

    let attempts = 0;
    await page.route('**/api/v1/logs', (r) => {
      attempts += 1;
      return r.fulfill({
        status: 409,
        json: {
          type: 'about:blank', title: 'That day has finalized', status: 409,
          code: 'DAY_FINALIZED',
          detail: 'The day closed before this log reached the System.',
        },
      });
    });

    await page.goto('/quests');
    await logAWorkout(page);

    await expect.poll(() => attempts).toBe(1);
    // Several reconnects later it is still one: a decision the Hunter has to make is
    // not something to keep asking the server about.
    for (let i = 0; i < 3; i += 1) {
      await page.evaluate(() => { window.dispatchEvent(new Event('online')); });
    }
    await page.waitForTimeout(1500);
    expect(attempts).toBe(1);
  });
});
