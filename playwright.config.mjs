// Smoke test of the real app against the Firebase emulators. Run: npm run test:e2e
import {defineConfig} from '@playwright/test';

export default defineConfig({
  testDir: 'tests',
  testMatch: 'smoke.spec.mjs',
  workers: 1,
  timeout: 60_000,
  expect: {timeout: 10_000},
  use: {
    baseURL: 'http://localhost:8000',
    serviceWorkers: 'block', // always test the files on disk, never a cached copy
    browserName: 'chromium'
  },
  webServer: {command: 'node scripts/serve.mjs . 8000', port: 8000, reuseExistingServer: true}
});
