import { defineConfig, devices } from '@playwright/test';
import path from 'path';

// Define the path to the extension source code (root of the project)
// When running from root: ./playwright_tests/playwright.config.ts -> __dirname is .../playwright_tests
// So we need to go up one level to get to the root
const extensionPath = path.join(__dirname, '..');

export default defineConfig({
    testDir: './tests',
    /* Run tests in files in parallel */
    fullyParallel: false, // Sequential is better for memory profiling to isolate results
    /* Fail the build on CI if you accidentally left test.only in the source code. */
    forbidOnly: !!process.env.CI,
    /* Retry on CI only */
    retries: process.env.CI ? 2 : 0,
    /* Opt out of parallel tests on CI. */
    workers: 1, // Single worker for consistent memory measurements
    /* Reporter to use. See https://playwright.dev/docs/test-reporters */
    reporter: 'line',

    /* Shared settings for all the projects below. See https://playwright.dev/docs/api/class-testoptions. */
    use: {
        /* Base URL to use in actions like `await page.goto('/')`. */
        // baseURL: 'http://127.0.0.1:3000',

        /* Collect trace when retrying the failed test. See https://playwright.dev/docs/trace-viewer */
        trace: 'on-first-retry',

        // We need to launch Chrome with the extension loaded
        // Note: Extensions only work in Chrome/Chromium in persistent context or with specific flags
    },

    /* Configure projects for major browsers */
    projects: [
        {
            name: 'chromium',
            use: {
                ...devices['Desktop Chrome'],
                // Persistent context is often easier for extensions to maintain login state
                // But for pure loading, we can just use launch args
                launchOptions: {
                    args: [
                        `--disable-extensions-except=${extensionPath}`,
                        `--load-extension=${extensionPath}`
                    ],
                    headless: false // Extensions only work in headed mode usually
                }
            },
        },
    ],
});
