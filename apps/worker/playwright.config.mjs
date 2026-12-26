import { defineConfig } from '@playwright/test';

// Drives the web export (`pnpm build:web`) in Chromium, served by the real Worker on this machine.
export default defineConfig({
  testDir: 'test',
  testMatch: '*.spec.mjs',
  // One local server, shared by every test through the fixture in browser.spec.mjs.
  workers: 1,
  forbidOnly: !!process.env.CI,
  timeout: 60_000,
  expect: { timeout: 15_000 },
  reporter: 'list',
  use: {
    browserName: 'chromium',
    screenshot: process.env.BX_SCREENSHOTS ? 'on' : 'off',
    trace: 'retain-on-failure',
    // Only this machine resolves, so a wrong URL can never reach the deployed app or sign-in service.
    launchOptions: { args: ['--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1'] },
  },
});
