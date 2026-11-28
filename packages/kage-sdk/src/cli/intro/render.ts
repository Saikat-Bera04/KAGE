import {
  BOLD,
  RESET,
  ansi256Bg,
  ansi256Fg,
  lerpRgb,
  rgbBg,
  rgbFg,
  styleText,
  type ColorLevel,
} from "./color.js";

export interface RenderOptions {
  width?: number;
  color: ColorLevel;
}

export const INTRO_DURATION_S = 1.15;
const GRID_W = 28;
const GRID_H = 20;
const ROWS = 10;

const CX = 13.5;
const CY = 9.5;
const K = 6.4 / 7;
const R = 6.4;
const SHADOW_R = 0.886 * R;
const FINAL_SHADOW_DX = 2.6 * K;
const FINAL_SHADOW_DY = -1.8 * K;
const CORONA_R = 9.2 * K;
const MOON_DX = 7.4 * K;
const MOON_DY = -6.6 * K;
const MOON_R = 1.15 * K;

type PixelKind = "empty" | "lit" | "corona" | "moon";

function easeOutCubic(x: number): number {
  const c = Math.max(0, Math.min(1, x));
  return 1 - Math.pow(1 - c, 3);
}

function easeOutQuad(x: number): number {
  const c = Math.max(0, Math.min(1, x));
  return 1 - (1 - c) * (1 - c);
}

function clamp01(x: number): number {
  return Math.max(0, Math.min(1, x));
}

function supersample(
  px: number,
  py: number,
  predicate: (x: number, y: number) => boolean,
): boolean {
  let count = 0;
  const offsets = [-0.25, 0.25];
  for (const ox of offsets) {
    for (const oy of offsets) {
      if (predicate(px + ox, py + oy)) {
        count++;
      }
    }
  }
  return count >= 2;
}

function colorForPixel(
  kind: PixelKind,
  t: number,
  level: ColorLevel,
): { fg: string; bg: string } | null {
  if (kind === "empty") return null;

  if (level === "truecolor") {
    let rgb: [number, number, number];
    if (kind === "lit") {
      const fade = clamp01(t / 0.18);
      rgb = lerpRgb([58, 58, 60], [255, 255, 255], fade);
    } else if (kind === "corona") {
      const fade = easeOutQuad((t - 0.45) / (0.8 - 0.45));
      rgb = lerpRgb([48, 48, 48], [90, 90, 96], fade);
    } else {
      // Moon: bright white frame at 0.70..0.76, then violet #9b8cff
      rgb = t < 0.76 ? [255, 255, 255] : [155, 140, 255];
    }
    return {
      fg: rgbFg(rgb[0], rgb[1], rgb[2]),
      bg: rgbBg(rgb[0], rgb[1], rgb[2]),
    };
  }

  if (level === "256") {
    let code = 231;
    if (kind === "lit") {
      const fade = clamp01(t / 0.18);
      code = fade < 0.35 ? 237 : fade < 0.7 ? 245 : 231;
    } else if (kind === "corona") {
      const fade = easeOutQuad((t - 0.45) / (0.8 - 0.45));
      code = Math.round(236 + fade * 4);
    } else {
      code = t < 0.76 ? 231 : 141;
    }
    return { fg: ansi256Fg(code), bg: ansi256Bg(code) };
  }

  // 16-color
  const fgMap: Record<Exclude<PixelKind, "empty">, string> = {
    lit: t < 0.1 ? "\x1b[90m" : "\x1b[97m",
    corona: "\x1b[90m",
    moon: t < 0.76 ? "\x1b[97m" : "\x1b[95m",
  };
  const bgMap: Record<Exclude<PixelKind, "empty">, string> = {
    lit: t < 0.1 ? "\x1b[100m" : "\x1b[107m",
    corona: "\x1b[100m",
    moon: t < 0.76 ? "\x1b[107m" : "\x1b[105m",
  };
  return { fg: fgMap[kind], bg: bgMap[kind] };
}

export function renderFrame(t: number, options: RenderOptions): string[] {
  const time = Math.max(0, Math.min(INTRO_DURATION_S, t));

  // Shadow position
  let shadowActive = false;
  let shadowCx = CX + 2.2 * R;
  let shadowCy = CY + FINAL_SHADOW_DY;
  if (time >= 0.12) {
    shadowActive = true;
    const p = easeOutCubic((time - 0.12) / (0.7 - 0.12));
    const startDx = 2.2 * R;
    shadowCx = CX + startDx + (FINAL_SHADOW_DX - startDx) * p;
  }

  const showCorona = time >= 0.45;
  const showMoon = time >= 0.7;

  const grid: PixelKind[][] = Array.from({ length: GRID_H }, () =>
    Array.from({ length: GRID_W }, () => "empty" as PixelKind),
  );

  for (let py = 0; py < GRID_H; py++) {
    for (let px = 0; px < GRID_W; px++) {
      const inShadow =
        shadowActive &&
        supersample(
          px,
          py,
          (x, y) => Math.hypot(x - shadowCx, y - shadowCy) <= SHADOW_R,
        );

      const inLitDisc = supersample(
        px,
        py,
        (x, y) => Math.hypot(x - CX, y - CY) <= R,
      );

      if (inLitDisc && !inShadow) {
        grid[py]![px] = "lit";
        continue;
      }

      if (showMoon) {
        const inMoon = supersample(
          px,
          py,
          (x, y) =>
            Math.hypot(x - (CX + MOON_DX), y - (CY + MOON_DY)) <= MOON_R,
        );
        if (inMoon) {
          grid[py]![px] = "moon";
          continue;
        }
      }

      if (showCorona && !inLitDisc && !inShadow) {
        const dist = Math.hypot(px - CX, py - CY);
        if (Math.abs(dist - CORONA_R) < 0.55) {
          grid[py]![px] = "corona";
        }
      }
    }
  }

  const lines: string[] = [];
  for (let row = 0; row < ROWS; row++) {
    const topY = row * 2;
    const botY = row * 2 + 1;
    let line = "";

    for (let col = 0; col < GRID_W; col++) {
      const top = grid[topY]![col]!;
      const bot = grid[botY]![col]!;

      if (options.color === "none") {
        if (top === "lit" && bot === "lit") line += "█";
        else if (top === "lit") line += "▀";
        else if (bot === "lit") line += "▄";
        else if (top === "moon" || bot === "moon") line += "•";
        else if (top === "corona" || bot === "corona") line += "·";
        else line += " ";
        continue;
      }

      if (top === "empty" && bot === "empty") {
        line += " ";
      } else if (top !== "empty" && bot === "empty") {
        const c = colorForPixel(top, time, options.color)!;
        line += `${c.fg}▀${RESET}`;
      } else if (top === "empty" && bot !== "empty") {
        const c = colorForPixel(bot, time, options.color)!;
        line += `${c.fg}▄${RESET}`;
      } else if (top === bot) {
        const c = colorForPixel(top, time, options.color)!;
        line += `${c.fg}█${RESET}`;
      } else {
        const ct = colorForPixel(top, time, options.color)!;
        const cb = colorForPixel(bot, time, options.color)!;
        line += `${ct.fg}${cb.bg}▀${RESET}`;
      }
    }

    // Wordmark and tagline to the right of the mark (rows 4 and 5)
    if (row === 4 && time >= 0.78) {
      const letters = Math.min(4, Math.floor((time - 0.78) / 0.07) + 1);
      const word = "kage".slice(0, letters);
      const styledWord =
        options.color === "none"
          ? word
          : `${BOLD}${styleText(word, options.color, "lit")}`;
      line += "  " + styledWord;
    } else if (row === 5 && time >= 1.04) {
      const tagline = "AI proposes. The rollup enforces.";
      line += "  " + styleText(tagline, options.color, "dim");
    }

    lines.push(line.replace(/\s+$/, ""));
  }

  return lines;
}
