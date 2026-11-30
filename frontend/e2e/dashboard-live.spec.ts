import { expect, test } from "@playwright/test";

/**
 * Stage 6e · the live dashboard (NEXT_PUBLIC_KAGE_MODE=live) against the stage 5 local
 * stack. The runner passes the services' control hooks through env:
 *   LIVE_OPERATOR_URL   GET /v1/batches to know what the chain/operator say
 *   LIVE_STACK_CTL      a URL the runner serves: POST /stop-watchtower, /start-watchtower
 */
const OPERATOR = process.env.LIVE_OPERATOR_URL ?? "http://127.0.0.1:8787";
const CTL = process.env.LIVE_STACK_CTL ?? "";

test.describe.configure({ mode: "serial" });

test("live dashboard shows the stage 5 batches and watchtower alerts", async ({ page, request }, info) => {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));

  const res = await request.get(`${OPERATOR}/v1/batches`);
  expect(res.ok()).toBe(true);
  const body = (await res.json()) as { batches: Array<{ batchNo: string; status: string; windowEndsAt: string; headerHash: string }> };
  expect(body.batches.length).toBeGreaterThanOrEqual(2);
  // A batch still "pending" long after its window closed is stale state (the window is
  // 30 s and the finalizer runs every second): the operator missed its rejection or finalization.
  const now = Math.floor(Date.now() / 1000);
  const stale = body.batches.filter((b) => b.status === "pending" && Number(b.windowEndsAt) < now - 60);
  expect(stale.map((b) => `#${b.batchNo} ${b.headerHash.slice(0, 10)}`), "operator reports pending batches whose window closed > 60 s ago").toEqual([]);

  await page.goto("/dashboard", { waitUntil: "load" });
  for (const b of body.batches.slice(0, 6)) {
    const row = page.locator("button", { has: page.locator(".batch-no", { hasText: new RegExp(`^Batch #${b.batchNo}$`) }) }).first();
    await expect(row, `batch #${b.batchNo}`).toBeVisible({ timeout: 30_000 });
    const want = b.status === "final" ? "Final" : b.status === "rejected" ? "Rejected" : null;
    if (want) await expect(row, `batch #${b.batchNo} status`).toContainText(want, { timeout: 30_000 });
  }
  // The attack batch from 5.2.
  await expect(page.locator("button", { hasText: "Rejected · V2" }).first()).toBeVisible();
  // Watchtower alerts (SSE): the 5.2 breach and slash.
  await expect(page.locator(".alert-list .alert-row", { hasText: /V2|breach/i }).first()).toBeVisible({ timeout: 30_000 });
  await expect(page.locator(".alert-list .alert-row", { hasText: /slash/i }).first()).toBeVisible({ timeout: 30_000 });
  await page.screenshot({ path: info.outputPath("dashboard-live.png"), fullPage: true });
  await info.attach("live dashboard", { path: info.outputPath("dashboard-live.png"), contentType: "image/png" });
  expect(errors, errors.join("\n")).toEqual([]);
});

test("live dashboard: seal a task in the browser, then Verify receipt ticks 7/7", async ({ page }, info) => {
  test.setTimeout(180_000);
  await page.goto("/dashboard", { waitUntil: "load" });
  const input = page.locator("#task-input");
  await expect(input).toBeVisible();
  await expect(page.getByRole("button", { name: "Plan" })).toBeVisible();
  await input.fill("Pay Supplier A 5 and Supplier B 7 for samples.");
  await expect(page.getByRole("button", { name: "Plan" })).toBeEnabled({ timeout: 30_000 });
  await page.getByRole("button", { name: "Plan" }).click();
  await expect(page.locator("[aria-label='Planned actions']")).toBeVisible({ timeout: 30_000 });
  await page.getByRole("button", { name: "Seal and send" }).click();
  // Batch, 30 s window, finalize, payouts, receipt written.
  const verify = page.getByRole("button", { name: "Verify receipt" }).first();
  await expect(verify).toBeVisible({ timeout: 150_000 });
  await verify.click();
  await expect(page.getByText(/7\s*\/\s*7/).first()).toBeVisible({ timeout: 30_000 });
  await page.screenshot({ path: info.outputPath("dashboard-live-receipt.png"), fullPage: true });
  await info.attach("live receipt", { path: info.outputPath("dashboard-live-receipt.png"), contentType: "image/png" });
});

test("Reconnecting… appears when the watchtower stops and clears within 10 s of its return", async ({ page, request }) => {
  test.skip(!CTL, "needs the runner's stack control URL (LIVE_STACK_CTL)");
  test.setTimeout(120_000);
  await page.goto("/dashboard", { waitUntil: "load" });
  await page.waitForTimeout(3000);
  const pill = page.getByText("Reconnecting…");
  await expect(pill).toHaveCount(0);
  expect((await request.post(`${CTL}/stop-watchtower`)).ok()).toBe(true);
  await expect(pill.first()).toBeVisible({ timeout: 30_000 });
  expect((await request.post(`${CTL}/start-watchtower`, { timeout: 60_000 })).ok()).toBe(true);
  const back = Date.now();
  await expect(pill).toHaveCount(0, { timeout: 10_000 });
  console.log(`Reconnecting… cleared ${((Date.now() - back) / 1000).toFixed(1)} s after the watchtower came back`);
});
