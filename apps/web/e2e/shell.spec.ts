import { expect, test } from '@playwright/test';

const FAKE_SESSION = {
  access_token: 'fake', token_type: 'bearer', expires_in: 3600,
  refresh_token: 'fake',
  user: { id: '00000000-0000-4000-8000-000000000001', email: 'dev@localhost' },
};

test.describe('the shell at 390 x 844', () => {
  test('a signed-out visitor sees the magic-link screen and nothing else', async ({ page }) => {
    const errors: string[] = [];
    page.on('pageerror', (e) => errors.push(String(e)));

    await page.goto('/');
    await expect(page.getByRole('heading', { name: 'ARISE' })).toBeVisible();
    await expect(page.getByText('This System has one Hunter. Sign-ups are closed.')).toBeVisible();
    // No tab bar before sign-in: there is nothing to navigate to yet.
    await expect(page.locator('nav[aria-label="Main"]')).toHaveCount(0);
    expect(errors).toEqual([]);
  });

  test('the five approved tabs navigate and mark the current one', async ({ page }) => {
    await page.addInitScript((s) => {
      localStorage.setItem('slr-auth', JSON.stringify({ ...s, expires_at: Math.floor(Date.now() / 1000) + 3600 }));
    }, FAKE_SESSION);

    await page.goto('/');
    const tabs = page.locator('nav[aria-label="Main"] a');
    await expect(tabs).toHaveCount(5);
    await expect(tabs).toHaveText(['STATUS', 'QUESTS', 'DISCIPLINE', 'REPORTS', 'PROFILE']);

    for (const [label, path] of [
      ['QUESTS', '/quests'], ['DISCIPLINE', '/discipline'],
      ['REPORTS', '/reports'], ['PROFILE', '/profile'], ['STATUS', '/'],
    ] as const) {
      await page.getByRole('link', { name: label, exact: true }).click();
      await expect(page).toHaveURL(new RegExp(`${path.replace('/', '\\/')}$`));
      await expect(page.locator('nav[aria-label="Main"] a[aria-current="page"]')).toHaveText(label);
    }
  });

  test('every tab target is at least 44 px tall (NFR-12)', async ({ page }) => {
    await page.addInitScript((s) => {
      localStorage.setItem('slr-auth', JSON.stringify({ ...s, expires_at: Math.floor(Date.now() / 1000) + 3600 }));
    }, FAKE_SESSION);
    await page.goto('/');
    for (const tab of await page.locator('nav[aria-label="Main"] a').all()) {
      const box = await tab.boundingBox();
      expect(box!.height).toBeGreaterThanOrEqual(44);
    }
  });

  test('the server being unreachable shows a calm notice, never a zero', async ({ page }) => {
    await page.addInitScript((s) => {
      localStorage.setItem('slr-auth', JSON.stringify({ ...s, expires_at: Math.floor(Date.now() / 1000) + 3600 }));
    }, FAKE_SESSION);
    await page.route('**/api/v1/**', (r) => r.abort());

    await page.goto('/');
    await expect(page.getByText('The System cannot reach the server.')).toBeVisible({ timeout: 15_000 });
    await expect(page.getByText(/Nothing is lost/)).toBeVisible();
    // A failed query must never render as a level, an XP total or a rank.
    await expect(page.getByText(/LEVEL/)).toHaveCount(0);
  });
});
