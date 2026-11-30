import { defineConfig, devices } from "@playwright/test";

/**
 * Stage 6 of `npm run test:all`. The runner builds and serves the app itself:
 *   mock build (.next)       → `next start -p 3100`  landing, a11y, dashboard-mock
 *   live build (.next-live)  → `next start -p 3101`  dashboard-live (against the local stack)
 * Set PW_BASE_URL / PW_LIVE_URL to point at already-running servers.
 */
const MOCK = process.env.PW_BASE_URL ?? "http://localhost:3100";
const LIVE = process.env.PW_LIVE_URL ?? "http://localhost:3101";
const OUT = process.env.PW_OUTPUT_DIR ?? "test-results";

export default defineConfig({
  testDir: "e2e",
  outputDir: OUT,
  fullyParallel: false,
  workers: 1,
  retries: process.env.CI ? 1 : 0,
  timeout: 60_000,
  expect: { timeout: 10_000, toHaveScreenshot: { maxDiffPixelRatio: 0.01 } },
  // One committed baseline per OS (fonts render differently on macOS and Linux).
  snapshotPathTemplate: "{testDir}/__screenshots__/{testFilePath}/{arg}-{platform}{ext}",
  updateSnapshots: "missing",
  reporter: [["list"], ["json", { outputFile: process.env.PW_JSON ?? `${OUT}/results.json` }]],
  use: {
    trace: "retain-on-failure",
    screenshot: "only-on-failure",
    ...devices["Desktop Chrome"],
    // PW_CHANNEL=chrome: use the system Google Chrome when the bundled Chromium is missing.
    ...(process.env.PW_CHANNEL ? { channel: process.env.PW_CHANNEL } : {}),
  },
  projects: [
    { name: "desktop-1563", grepInvert: /@motion/, testMatch: /landing(-a11y)?\.spec\.ts/, use: { baseURL: MOCK, viewport: { width: 1563, height: 1006 } } },
    { name: "tablet-900", grepInvert: /@motion/, testMatch: /landing\.spec\.ts/, use: { baseURL: MOCK, viewport: { width: 900, height: 1100 } } },
    { name: "phone-390", grepInvert: /@motion/, testMatch: /landing\.spec\.ts/, use: { baseURL: MOCK, viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true } },
    { name: "reduced-motion", testMatch: /landing\.spec\.ts/, grep: /@motion/, use: { baseURL: MOCK, viewport: { width: 1563, height: 1006 }, contextOptions: { reducedMotion: "reduce" } } },
    { name: "dashboard-mock", testMatch: /dashboard-mock\.spec\.ts/, use: { baseURL: MOCK, viewport: { width: 1440, height: 1000 } } },
    { name: "dashboard-live", testMatch: /dashboard-live\.spec\.ts/, use: { baseURL: LIVE, viewport: { width: 1440, height: 1000 } } },
  ],
});
