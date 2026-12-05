import { defineConfig, devices } from '@playwright/test';

export default defineConfig({
  testDir: './tests',
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 2 : 0,
  workers: process.env.CI ? 1 : undefined,
  reporter: 'html',
  use: {
    // Both `vite dev` and `vite preview` serve under `base: '/Spectre/'`, so the
    // baseURL includes it and specs navigate with *relative* paths
    // (`''`, `'legacy.html'`, `'widgets.html'`). E2E_BASE_URL points the specs at
    // another server, such as a dev server on its own port.
    baseURL: process.env.E2E_BASE_URL ?? 'http://localhost:8081/Spectre/',
    trace: 'on-first-retry',
    // E2E_CHROMIUM names a Chromium to use where Playwright's own is not installed.
    launchOptions: process.env.E2E_CHROMIUM ? { executablePath: process.env.E2E_CHROMIUM } : {},
  },
  projects: [
    {
      name: 'chromium',
      use: { ...devices['Desktop Chrome'] },
    },
  ],
});
