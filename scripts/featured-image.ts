/**
 * npm run featured-image  →  featured-image.png (1200 × 630)
 *
 * Pure black background, the Kage eclipse logo (exact SVG from
 * frontend/components/ui/KageLogo.tsx) large on the left in white with the violet
 * moon, "Kage" in Inter 545 and "AI proposes. The rollup enforces." at 50% white
 * on the right, small footer. Rendered with headless Chrome so Inter's variable
 * weight 545 is exact. Also writes featured-image.svg next to it.
 */
import { spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

const ROOT = resolve(import.meta.dirname, "..");
const VIOLET = "#9B8CFF";

// KageLogo.tsx geometry (viewBox 0 0 20 20), white on black, violet moon.
const LOGO = `
  <svg viewBox="0 0 20 20" width="360" height="360" fill="none" overflow="visible" aria-hidden="true">
    <circle cx="10" cy="10" r="9.2" stroke="#fff" stroke-width="1.1" stroke-opacity=".45"/>
    <circle cx="10" cy="10" r="7" fill="#fff"/>
    <circle cx="12.6" cy="8.2" r="6.2" fill="#000"/>
    <circle cx="17.4" cy="3.4" r="1.15" fill="${VIOLET}"/>
  </svg>`;

const HTML = `<!doctype html>
<html><head><meta charset="utf-8">
<link rel="preconnect" href="https://fonts.googleapis.com">
<link href="https://fonts.googleapis.com/css2?family=Inter:opsz,wght@14..32,100..900&display=block" rel="stylesheet">
<style>
  html,body{margin:0;width:1200px;height:630px;background:#000;overflow:hidden}
  body{font-family:Inter,system-ui,sans-serif;color:#fff;position:relative}
  .logo{position:absolute;left:120px;top:135px}
  .text{position:absolute;left:580px;top:0;height:630px;display:flex;flex-direction:column;justify-content:center}
  h1{margin:0;font-size:132px;font-weight:545;letter-spacing:-0.04em;line-height:1}
  p{margin:22px 0 0;font-size:34px;font-weight:450;letter-spacing:-0.01em;color:rgba(255,255,255,.5)}
  footer{position:absolute;left:0;right:0;bottom:44px;text-align:center;font-size:17px;letter-spacing:.06em;color:rgba(255,255,255,.4)}
</style></head>
<body>
  <div class="logo">${LOGO}</div>
  <div class="text"><h1>Kage</h1><p>AI proposes. The rollup enforces.</p></div>
  <footer>Post-quantum · QoreChain Diana · Build Before Q-Day</footer>
</body></html>`;

const CHROME_CANDIDATES = [
  process.env.CHROME_PATH,
  "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
  "/usr/bin/google-chrome",
  "/usr/bin/chromium",
  "/usr/bin/chromium-browser",
].filter(Boolean) as string[];

const dir = mkdtempSync(join(tmpdir(), "kage-featured-"));
const htmlPath = join(dir, "featured.html");
writeFileSync(htmlPath, HTML);
writeFileSync(
  resolve(ROOT, "featured-image.svg"),
  `<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="630" viewBox="0 0 1200 630">
  <rect width="1200" height="630" fill="#000"/>
  <g transform="translate(120 135) scale(18)">${LOGO.replace(/<\/?svg[^>]*>/g, "")}</g>
  <text x="580" y="330" fill="#fff" font-family="Inter" font-size="132" font-weight="545" letter-spacing="-5">Kage</text>
  <text x="580" y="392" fill="#fff" fill-opacity=".5" font-family="Inter" font-size="34" font-weight="450">AI proposes. The rollup enforces.</text>
  <text x="600" y="592" fill="#fff" fill-opacity=".4" font-family="Inter" font-size="17" text-anchor="middle" letter-spacing="1">Post-quantum · QoreChain Diana · Build Before Q-Day</text>
</svg>\n`,
);

const chrome = CHROME_CANDIDATES.find((p) => existsSync(p));
if (!chrome) {
  process.stderr.write("Chrome not found (set CHROME_PATH). Wrote featured-image.svg only.\n");
  process.exit(1);
}
const out = resolve(ROOT, "featured-image.png");
const res = spawnSync(
  chrome,
  [
    "--headless=new",
    "--disable-gpu",
    "--hide-scrollbars",
    "--force-device-scale-factor=1",
    `--user-data-dir=${join(dir, "profile")}`,
    "--window-size=1200,630",
    "--virtual-time-budget=5000",
    `--screenshot=${out}`,
    `file://${htmlPath}`,
  ],
  { stdio: "inherit" },
);
rmSync(dir, { recursive: true, force: true });
if (res.status !== 0 || !existsSync(out)) process.exit(1);
process.stdout.write(`wrote ${out} (1200 × 630) and featured-image.svg\n`);
