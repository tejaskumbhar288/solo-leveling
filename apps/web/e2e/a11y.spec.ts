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
import { SCREENS, SESSION, stub } from './fixtures';

const scan = (page: Page) =>
  new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']).analyze();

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
