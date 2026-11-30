import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { expect, test, type Page } from "@playwright/test";

/** Stage 6b · runs at 1563 × 1006, 900 × 1100 and 390 × 844, plus once with reduced motion (@motion). */

const HERO_PARTS = [".pill", "h1 .ln:nth-child(1) .ln-i", "h1 .ln:nth-child(2) .ln-i", ".hero p", ".cta .btn.ghost", ".cta .btn.solid"];
const narrow = (name: string) => name === "tablet-900" || name === "phone-390";

async function opacity(page: Page, sel: string): Promise<number> {
  return page.locator(sel).first().evaluate((el) => Number(getComputedStyle(el).opacity));
}

test.describe("landing page", () => {
  test("hero video exists and is muted", async ({ page }) => {
    await page.goto("/", { waitUntil: "domcontentloaded" });
    const video = page.locator("video.sky");
    await expect(video).toHaveCount(1);
    expect(await video.evaluate((v: HTMLVideoElement) => v.muted)).toBe(true);
    expect(await video.getAttribute("poster")).toBeTruthy();
  });

  test("poster shows when the video does not load", async ({ page }, info) => {
    test.skip(info.project.name !== "desktop-1563", "once is enough");
    await page.route(/\.(mp4|webm|mov)(\?|$)/, (r) => r.abort());
    await page.goto("/", { waitUntil: "domcontentloaded" });
    const video = page.locator("video.sky");
    await page.waitForTimeout(1500);
    // With no media data the element renders its poster (readyState < HAVE_CURRENT_DATA).
    const state = await video.evaluate((v: HTMLVideoElement) => ({ ready: v.readyState, poster: v.poster, w: v.clientWidth, h: v.clientHeight }));
    expect(state.ready).toBeLessThan(2);
    expect(state.w).toBeGreaterThan(0);
    expect(state.h).toBeGreaterThan(0);
    // …and the poster image itself loads.
    const posterOk = await page.evaluate(
      (src) => new Promise<boolean>((r) => { const i = new Image(); i.onload = () => r(i.naturalWidth > 0); i.onerror = () => r(false); i.src = src; setTimeout(() => r(false), 10_000); }),
      state.poster,
    );
    expect(posterOk, `poster ${state.poster} did not load`).toBe(true);
  });

  test("the entrance finishes within 2.5 s and every hero part ends visible", async ({ page }) => {
    await page.goto("/", { waitUntil: "domcontentloaded" });
    await page.waitForTimeout(2500);
    const cls = await page.evaluate(() => document.documentElement.className);
    expect(cls).not.toMatch(/\bintro\b/);
    expect(cls).not.toMatch(/\bintro-play\b/);
    for (const sel of HERO_PARTS) {
      await expect(page.locator(sel).first(), sel).toBeVisible();
      expect(await opacity(page, sel), `${sel} opacity`).toBe(1);
    }
  });

  test("hero matches the committed baseline", async ({ page }, info) => {
    test.skip(info.project.name !== "desktop-1563", "baseline is taken at 1563 × 1006");
    await page.goto("/", { waitUntil: "domcontentloaded" });
    await page.waitForTimeout(3000);
    await page.evaluate(() => document.fonts.ready);
    // No committed baseline for this OS yet (e.g. the first Linux CI run): write one and
    // say so instead of failing; commit it to compare from then on.
    const baseline = info.snapshotPath("hero.png");
    if (!existsSync(baseline)) {
      await page.locator("section.frame").screenshot({ path: baseline, mask: [page.locator("video.sky")], animations: "disabled" });
      test.info().annotations.push({ type: "baseline-created", description: baseline });
      test.skip(true, `no baseline for ${process.platform} yet: wrote ${baseline}; commit it`);
    }
    await expect(page.locator("section.frame")).toHaveScreenshot("hero.png", {
      mask: [page.locator("video.sky")],
      animations: "disabled",
      maxDiffPixelRatio: 0.01,
    });
  });

  test("no horizontal scroll", async ({ page }) => {
    await page.goto("/", { waitUntil: "domcontentloaded" });
    await page.waitForTimeout(500);
    for (const y of [0, 0.5, 1]) {
      await page.evaluate((f) => window.scrollTo(0, document.body.scrollHeight * f), y);
      const { sw, iw } = await page.evaluate(() => ({ sw: document.documentElement.scrollWidth, iw: window.innerWidth }));
      expect(sw, `scrollWidth ${sw} > innerWidth ${iw}`).toBeLessThanOrEqual(iw);
    }
  });

  test("menu button opens and closes the sheet (click, Escape, click outside)", async ({ page }, info) => {
    test.skip(!narrow(info.project.name), "the menu button is shown at 900 px and below");
    await page.goto("/", { waitUntil: "domcontentloaded" });
    await page.waitForTimeout(2600);
    const btn = page.locator("#menu-btn");
    const sheet = page.locator("#menu-sheet");
    await expect(btn).toBeVisible();
    await expect(btn).toHaveAttribute("aria-expanded", "false");
    await btn.click();
    await expect(btn).toHaveAttribute("aria-expanded", "true");
    await expect(sheet).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(btn).toHaveAttribute("aria-expanded", "false");
    await expect(sheet).toBeHidden();
    await btn.click();
    await expect(btn).toHaveAttribute("aria-expanded", "true");
    const vp = page.viewportSize()!;
    await page.mouse.click(vp.width / 2, vp.height - 40);
    await expect(btn).toHaveAttribute("aria-expanded", "false");
    await expect(sheet).toBeHidden();
  });

  test("Explore scrolls to #features and all six bento cards reveal", async ({ page }) => {
    await page.goto("/", { waitUntil: "domcontentloaded" });
    await page.waitForTimeout(2600);
    await page.locator(".cta .btn.solid", { hasText: "Explore" }).click();
    await expect(page.locator("#features")).toBeInViewport({ timeout: 5000 });
    const cards = page.locator(".bento > *");
    await expect(cards).toHaveCount(6);
    for (let i = 0; i < 6; i++) {
      const card = cards.nth(i);
      await card.scrollIntoViewIfNeeded();
      await expect(card).toHaveClass(/\bis-in\b/, { timeout: 5000 });
    }
  });

  test("Launch app goes to /dashboard", async ({ page }) => {
    await page.goto("/", { waitUntil: "domcontentloaded" });
    await page.waitForTimeout(2600);
    const direct = page.locator(".actions > a.btn", { hasText: "Launch app" });
    if (await direct.isVisible()) await direct.click();
    else {
      await page.locator("#menu-btn").click();
      await page.locator("#menu-sheet a", { hasText: "Launch app" }).click();
    }
    await expect(page).toHaveURL(/\/dashboard$/);
  });

  test("ribbons move", async ({ page }) => {
    await page.goto("/", { waitUntil: "domcontentloaded" });
    await page.locator("section.ribbons").scrollIntoViewIfNeeded();
    await page.waitForTimeout(400);
    const track = page.locator(".ribbon--front .track");
    const t1 = await track.evaluate((el) => getComputedStyle(el).transform);
    await page.waitForTimeout(1000);
    const t2 = await track.evaluate((el) => getComputedStyle(el).transform);
    expect(t2, "front ribbon transform did not change over 1 s").not.toBe(t1);
  });

  test("favicon is the Kage icon.svg and the title is right", async ({ page, request }) => {
    await page.goto("/", { waitUntil: "domcontentloaded" });
    await expect(page).toHaveTitle("Kage — AI proposes. The rollup enforces.");
    const href = await page.locator('link[rel="icon"]').first().getAttribute("href");
    expect(href).toMatch(/icon\.svg/);
    const res = await request.get(href!);
    expect(res.ok()).toBe(true);
    const served = (await res.text()).trim();
    const source = readFileSync(resolve(__dirname, "../app/icon.svg"), "utf8").trim();
    expect(served).toBe(source);
  });

  test("@motion reduced motion: no intro, ribbons still, everything visible at once", async ({ page }) => {
    await page.goto("/", { waitUntil: "domcontentloaded" });
    await page.waitForLoadState("domcontentloaded");
    const cls = await page.evaluate(() => document.documentElement.className);
    expect(cls).not.toMatch(/\bintro\b/);
    expect(cls).not.toMatch(/\bintro-play\b/);
    for (const sel of HERO_PARTS) expect(await opacity(page, sel), `${sel} opacity`).toBe(1);
    // Revealed sections are visible without scrolling them in.
    const hidden = await page.evaluate(() =>
      [...document.querySelectorAll<HTMLElement>("[data-reveal], [data-reveal-lines], .bento > *")]
        .filter((el) => Number(getComputedStyle(el).opacity) < 1)
        .map((el) => el.className),
    );
    expect(hidden, `elements not visible: ${hidden.join(", ")}`).toEqual([]);
    await page.locator("section.ribbons").scrollIntoViewIfNeeded();
    const track = page.locator(".ribbon--front .track");
    const t1 = await track.evaluate((el) => getComputedStyle(el).transform);
    await page.waitForTimeout(1000);
    expect(await track.evaluate((el) => getComputedStyle(el).transform)).toBe(t1);
  });
});
