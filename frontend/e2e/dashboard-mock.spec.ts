import { expect, test } from "@playwright/test";

/** Stage 6d · the dashboard in mock mode (NEXT_PUBLIC_KAGE_MODE=mock). */

test.describe.configure({ mode: "serial" });

test("mock dashboard: honest demo, attack demo, reset", async ({ page }, info) => {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("console", (m) => m.type() === "error" && errors.push(m.text()));

  await page.goto("/dashboard", { waitUntil: "load" });
  // Click until React has hydrated and the demo is running (its buttons disable themselves).
  const start = async (name: string) => {
    const btn = page.getByRole("button", { name });
    await expect(async () => {
      await btn.click();
      await expect(btn).toBeDisabled({ timeout: 1500 });
    }).toPass({ timeout: 20_000 });
  };
  const batches = page.locator(".batch-row, [class*='batch-item'], button:has(.batch-no)");

  await test.step("Run honest demo → batch #1 Final and a receipt with 7/7 within 30 s", async () => {
    await start("Run honest demo");
    const b1 = page.locator("button", { has: page.locator(".batch-no", { hasText: /^Batch #1$/ }) });
    await expect(b1).toContainText("Final", { timeout: 30_000 });
    await expect(page.getByText(/7\s*\/\s*7/).first()).toBeVisible({ timeout: 30_000 });
    await page.screenshot({ path: info.outputPath("dashboard-honest.png"), fullPage: true });
    await info.attach("dashboard after honest demo", { path: info.outputPath("dashboard-honest.png"), contentType: "image/png" });
  });

  await test.step("Run attack demo → breach banner with V2, batch #2 Rejected · V2, a slash alert", async () => {
    await expect(page.getByRole("button", { name: "Run attack demo" })).toBeEnabled({ timeout: 15_000 });
    await start("Run attack demo");
    const banner = page.locator(".breach-banner[role='alert']");
    await expect(banner).toBeVisible({ timeout: 20_000 });
    await expect(banner).toContainText("V2");
    const b2 = page.locator("button", { has: page.locator(".batch-no", { hasText: /^Batch #2$/ }) });
    await expect(b2).toContainText("Rejected · V2", { timeout: 20_000 });
    await expect(page.locator(".alert-list .alert-row", { hasText: /slash/i }).first()).toBeVisible({ timeout: 20_000 });
    await page.screenshot({ path: info.outputPath("dashboard-attack.png"), fullPage: true });
    await info.attach("dashboard after attack demo", { path: info.outputPath("dashboard-attack.png"), contentType: "image/png" });
  });

  await test.step("Reset clears everything", async () => {
    await page.getByRole("button", { name: "Reset" }).click();
    await expect(page.locator(".batch-no")).toHaveCount(0);
    await expect(page.locator(".breach-banner")).toHaveCount(0);
    await expect(page.locator(".alert-list .alert-row")).toHaveCount(0);
    await page.screenshot({ path: info.outputPath("dashboard-reset.png"), fullPage: true });
    await info.attach("dashboard after reset", { path: info.outputPath("dashboard-reset.png"), contentType: "image/png" });
  });

  void batches;
  expect(errors, errors.join("\n")).toEqual([]);
});
