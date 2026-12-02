// Visual regression at 390 x 844.
//
// What this does and does not do. It does NOT pixel-compare against the Stage 4 canvas
// renders: those are design boards, drawn at a different rasterisation with different
// placeholder content, and diffing against them would produce noise forever while
// catching nothing. What it does is hold each screen against its own accepted
// appearance, so an unrelated change to a shared token or block cannot quietly
// restyle a screen nobody was looking at. The boards remain the reference a human
// compares against; this is the gate that notices drift between those reviews.
//
// Everything time-dependent is masked rather than frozen, because the countdown is
// real behaviour and should keep running in every other suite.
import { expect, test } from '@playwright/test';
import { SCREENS, stub } from './fixtures';

test.describe('each screen still looks like itself', () => {
  for (const [name, path] of SCREENS) {
    test(name, async ({ page }) => {
      await stub(page);
      await page.goto(path);
      await page.waitForLoadState('networkidle');
      // Web fonts must be in before the shot, or the first run captures fallback
      // metrics and every later run disagrees with it.
      await page.evaluate(() => document.fonts.ready);
      // The tab bar is position: fixed, so in a stitched full-page image it is painted
      // once over whatever happened to be at that scroll offset — permanently hiding
      // two attribute cards in the baseline. Hiding it for the shot keeps the page
      // legible; the bar itself is covered by shell.spec.ts and the a11y suite.
      await page.addStyleTag({ content: '.slr-tabbar { display: none !important; }' });

      await expect(page).toHaveScreenshot(`${path === '/' ? 'status' : path.slice(1).replaceAll('/', '-')}.png`, {
        fullPage: true,
        animations: 'disabled',
        caret: 'hide',
        // The trading countdown ticks every second; masking it keeps the rest honest.
        mask: [page.locator('.slr-status__window-clock')],
      });
    });
  }
});
