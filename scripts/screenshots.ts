/**
 * README screenshots: builds the dashboard in live mode against the deployment in .env
 * (Diana), serves it on :3101 and saves docs/screenshots/{landing,dashboard}.png.
 * Run by stage 9 of `npm run test:all -- --diana`, after the demo runs.
 */
import { mkdirSync } from "node:fs";
import { resolve } from "node:path";
import { chromium } from "playwright";
import { loadDotEnv } from "@kage/sdk/node";
import { killTree, run, startDaemon, waitHealth } from "./lib/proc.js";

const ROOT = resolve(import.meta.dirname, "..");
const FRONTEND = resolve(ROOT, "frontend");
const NEXT = resolve(ROOT, "node_modules/next/dist/bin/next");
const OUT = resolve(ROOT, "docs/screenshots");

async function main(): Promise<void> {
  const env = { ...loadDotEnv(ROOT), NEXT_PUBLIC_KAGE_MODE: "live", NEXT_DIST_DIR: ".next-live", NEXT_TELEMETRY_DISABLED: "1" } as Record<string, string>;
  const b = await run(process.execPath, [NEXT, "build"], { cwd: FRONTEND, env, prefix: "[next build]", timeoutMs: 360_000 });
  if (b.code !== 0) throw new Error("next build (live) failed");
  const d = startDaemon("next-live", process.execPath, [NEXT, "start", "-p", "3101"], { cwd: FRONTEND, env, logFile: resolve(ROOT, "test-artefacts/stage-9/next-live.log") });
  const browser = await chromium.launch().catch(() => chromium.launch({ channel: "chrome" }));
  try {
    await waitHealth("http://localhost:3101/", 60_000, "<html");
    mkdirSync(OUT, { recursive: true });
    const page = await browser.newPage({ viewport: { width: 1563, height: 1006 } });
    await page.goto("http://localhost:3101/");
    await page.waitForTimeout(3000);
    await page.screenshot({ path: resolve(OUT, "landing.png") });
    await page.goto("http://localhost:3101/dashboard");
    await page.waitForTimeout(15_000);
    await page.screenshot({ path: resolve(OUT, "dashboard.png"), fullPage: true });
    process.stdout.write(`saved ${OUT}/landing.png and dashboard.png\n`);
  } finally {
    await browser.close();
    await killTree(d.pid, 5000);
  }
}

main().catch((err) => {
  process.stderr.write(`${err instanceof Error ? err.message : String(err)}\n`);
  process.exitCode = 1;
});
