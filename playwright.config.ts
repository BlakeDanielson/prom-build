import { defineConfig, devices } from '@playwright/test';
const deployedURL = process.env.BASE_URL;
const localURL = 'http://127.0.0.1:3200';
export default defineConfig({
  testDir: './tests/browser',
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  retries: 0,
  workers: process.env.CI ? 2 : undefined,
  reporter: [['list'], ['html', { open: 'never' }]],
  use: {
    baseURL: deployedURL || localURL,
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
    launchOptions: {
      ...(process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE
        ? { executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE }
        : {}),
      args: ['--host-resolver-rules=MAP *.schoolstub.test 127.0.0.1', '--no-proxy-server'],
    },
  },
  projects: [
    { name: 'desktop', use: { ...devices['Desktop Chrome'] } },
    { name: 'mobile', use: { ...devices['iPhone 13'], defaultBrowserType: 'chromium' } },
  ],
  webServer: deployedURL
    ? undefined
    : {
        command:
          'node --import ./tests/fixtures/public-fetch.mjs ./node_modules/next/dist/bin/next start --hostname 127.0.0.1 --port 3200',
        url: localURL,
        reuseExistingServer: false,
      },
});
