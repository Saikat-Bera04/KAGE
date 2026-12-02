import { writeFileSync } from "node:fs";
import AxeBuilder from "@axe-core/playwright";
import { expect, test } from "@playwright/test";

/** Stage 6c · axe (serious + critical), accessible names, visible focus. */

for (const path of ["/", "/dashboard"]) {
  test(`axe: no serious or critical violations on ${path}`, async ({ page }, info) => {
    await page.goto(path, { waitUntil: "domcontentloaded" });
    await page.waitForTimeout(3000);
    const results = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "best-practice"]).analyze();
    const file = info.outputPath(`axe${path.replace(/\//g, "_") || "_root"}.json`);
    writeFileSync(file, JSON.stringify(results.violations, null, 2));
    await info.attach(`axe ${path}`, { path: file, contentType: "application/json" });
    const bad = results.violations.filter((v) => v.impact === "serious" || v.impact === "critical");
    const summary = bad.map((v) => `${v.impact} ${v.id}: ${v.help} (${v.nodes.length}× e.g. ${v.nodes[0]?.target.join(" ")})`);
    expect(summary, summary.join("\n")).toEqual([]);
  });

  test(`every button and link has an accessible name on ${path}`, async ({ page }) => {
    await page.goto(path, { waitUntil: "domcontentloaded" });
    await page.waitForTimeout(1500);
    const unnamed = await page.evaluate(() => {
      const name = (el: Element): string => {
        const aria = el.getAttribute("aria-label")?.trim();
        if (aria) return aria;
        const by = el.getAttribute("aria-labelledby");
        if (by) return by.split(/\s+/).map((id) => document.getElementById(id)?.textContent?.trim() ?? "").join(" ").trim();
        const text = (el as HTMLElement).innerText?.trim() || el.textContent?.trim();
        if (text) return text;
        const img = el.querySelector("img[alt], svg[aria-label], [aria-label]");
        return img?.getAttribute("alt") ?? img?.getAttribute("aria-label") ?? el.getAttribute("title") ?? "";
      };
      return [...document.querySelectorAll("a[href], button, [role=button]")]
        .filter((el) => !el.closest("[aria-hidden=true]"))
        .filter((el) => !name(el))
        .map((el) => el.outerHTML.slice(0, 120));
    });
    expect(unnamed, unnamed.join("\n")).toEqual([]);
  });
}

test("focus is visible when tabbing through the header and the hero CTAs", async ({ page }) => {
  await page.goto("/", { waitUntil: "domcontentloaded" });
  await page.waitForTimeout(2600);
  await page.locator("body").click({ position: { x: 5, y: 5 } });
  const seen: Array<{ where: string; text: string; visible: boolean }> = [];
  for (let i = 0; i < 16; i++) {
    await page.keyboard.press("Tab");
    const info = await page.evaluate(() => {
      const el = document.activeElement as HTMLElement | null;
      if (!el || el === document.body) return null;
      const where = el.closest(".bar") ? "header" : el.closest(".cta") ? "cta" : el.closest(".pill") || el.classList.contains("pill") ? "pill" : "other";
      const cs = getComputedStyle(el);
      const ring = (cs.outlineStyle !== "none" && parseFloat(cs.outlineWidth) > 0) || (cs.boxShadow && cs.boxShadow !== "none");
      return { where, text: (el.innerText || el.getAttribute("aria-label") || "").trim().slice(0, 30), visible: Boolean(ring) && el.matches(":focus-visible") };
    });
    if (info) seen.push(info);
    if (info?.where === "other") break;
  }
  const relevant = seen.filter((s) => s.where !== "other");
  expect(relevant.filter((s) => s.where === "header").length, JSON.stringify(seen)).toBeGreaterThan(0);
  expect(relevant.filter((s) => s.where === "cta").length, JSON.stringify(seen)).toBe(2);
  const invisible = relevant.filter((s) => !s.visible);
  expect(invisible, `no visible focus ring on: ${invisible.map((s) => `${s.where}:${s.text}`).join(", ")}`).toEqual([]);
});
