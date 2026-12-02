import { defineConfig, devices } from '@playwright/test';

// Every E2E runs at the approved board size, 390 x 844 (Stage 4, NFR-12).
export default defineConfig({
  testDir: './e2e',
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? 'github' : 'list',
  use: {
    baseURL: 'http://localhost:4173',
    trace: 'on-first-retry',
  },
  expect: {
    toHaveScreenshot: {
      // Self-hosted woff2 and a pinned Chromium keep rasterisation stable, but it is
      // not identical between a laptop and a CI runner. A tenth of a percent catches
      // a moved block or a changed colour while ignoring a differently hinted glyph.
      maxDiffPixelRatio: 0.001,
      animations: 'disabled',
    },
  },
  // The iPhone 14 profile gives the 390 x 844 viewport, touch and the mobile scale factor;
  // the engine is pinned to Chromium so CI needs one browser download, not three.
  projects: [{
    name: 'phone',
    use: { ...devices['iPhone 14'], browserName: 'chromium' },
  }],
  webServer: {
    command: 'pnpm preview --port 4173 --strictPort',
    url: 'http://localhost:4173',
    reuseExistingServer: !process.env.CI,
    timeout: 60_000,
  },
});
