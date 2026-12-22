import { defineConfig, devices } from '@playwright/test';

// Point the suite at an already-running server (a preview build, a deploy)
// instead of spawning `npm run dev`, which reuses whatever holds port 8080.
const BASE_URL = process.env.E2E_BASE_URL ?? 'http://localhost:8080';

// The publisher introduction shows once per device; the suite starts after it.
const storageState = {
  cookies: [],
  origins: [{ origin: new URL(BASE_URL).origin, localStorage: [{ name: 'bzb-onboarding-seen', value: '1' }] }],
};

export default defineConfig({
  testDir: './e2e',
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 2 : 0,
  workers: process.env.CI ? 1 : undefined,
  reporter: 'list',
  use: {
    baseURL: BASE_URL,
    storageState,
    trace: 'on-first-retry',
  },
  projects: [
    {
      name: 'desktop-chrome',
      use: {
        ...devices['Desktop Chrome'],
        viewport: { width: 1280, height: 800 },
      },
    },
    {
      name: 'mobile-chrome',
      use: {
        ...devices['Pixel 5'],
        viewport: { width: 390, height: 844 },
      },
    },
  ],
  webServer: process.env.E2E_BASE_URL
    ? undefined
    : {
        command: 'npm run dev',
        url: BASE_URL,
        reuseExistingServer: true,
        timeout: 120 * 1000,
      },
});
