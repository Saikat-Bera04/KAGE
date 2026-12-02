export type ColorLevel = "truecolor" | "256" | "16" | "none";

export interface Palette {
  lit: string;
  dimStart: string;
  corona: string;
  moon: string;
  mint: string;
  error: string;
  violet: string;
  dim: string;
}

export function detectColorLevel(opts?: {
  noColor?: boolean;
  json?: boolean;
}): ColorLevel {
  if (opts?.noColor || opts?.json) return "none";
  if (typeof process !== "undefined") {
    if (process.env.NO_COLOR !== undefined && process.env.NO_COLOR !== "") {
      return "none";
    }
    // Piped / redirected output and CI logs get plain text, whatever the terminal
    // advertises: COLORTERM is inherited by child processes whose stdout is a pipe.
    if (process.stdout && !process.stdout.isTTY) return "none";
    if (process.env.CI !== undefined && process.env.CI !== "" && process.env.CI !== "0" && process.env.CI !== "false") {
      return "none";
    }
    const term = process.env.TERM ?? "";
    if (term === "dumb") return "none";
    const colorterm = process.env.COLORTERM ?? "";
    if (colorterm === "truecolor" || colorterm === "24bit") {
      return "truecolor";
    }
    if (term.includes("256color")) return "256";
  }
  return "16";
}

export function rgbFg(r: number, g: number, b: number): string {
  return `\x1b[38;2;${r};${g};${b}m`;
}

export function rgbBg(r: number, g: number, b: number): string {
  return `\x1b[48;2;${r};${g};${b}m`;
}

export function ansi256Fg(code: number): string {
  return `\x1b[38;5;${code}m`;
}

export function ansi256Bg(code: number): string {
  return `\x1b[48;5;${code}m`;
}

export const RESET = "\x1b[0m";
export const BOLD = "\x1b[1m";

export function hexToRgb(hex: string): [number, number, number] {
  const clean = hex.replace("#", "");
  const r = parseInt(clean.slice(0, 2), 16);
  const g = parseInt(clean.slice(2, 4), 16);
  const b = parseInt(clean.slice(4, 6), 16);
  return [r, g, b];
}

export function lerpRgb(
  a: [number, number, number],
  b: [number, number, number],
  t: number,
): [number, number, number] {
  const clamped = Math.max(0, Math.min(1, t));
  return [
    Math.round(a[0] + (b[0] - a[0]) * clamped),
    Math.round(a[1] + (b[1] - a[1]) * clamped),
    Math.round(a[2] + (b[2] - a[2]) * clamped),
  ];
}

export function styleText(
  text: string,
  level: ColorLevel,
  role: keyof Palette,
): string {
  if (level === "none") return text;
  if (level === "truecolor") {
    const map: Record<keyof Palette, string> = {
      lit: rgbFg(255, 255, 255),
      dimStart: rgbFg(58, 58, 60),
      corona: rgbFg(90, 90, 96),
      moon: rgbFg(155, 140, 255),
      mint: rgbFg(142, 240, 196),
      error: rgbFg(255, 122, 144),
      violet: rgbFg(155, 140, 255),
      dim: rgbFg(130, 130, 140),
    };
    return `${map[role]}${text}${RESET}`;
  }
  if (level === "256") {
    const map: Record<keyof Palette, number> = {
      lit: 231,
      dimStart: 237,
      corona: 240,
      moon: 141,
      mint: 121,
      error: 211,
      violet: 141,
      dim: 244,
    };
    return `${ansi256Fg(map[role])}${text}${RESET}`;
  }
  const map16: Record<keyof Palette, string> = {
    lit: "\x1b[97m",
    dimStart: "\x1b[90m",
    corona: "\x1b[90m",
    moon: "\x1b[95m",
    mint: "\x1b[92m",
    error: "\x1b[91m",
    violet: "\x1b[95m",
    dim: "\x1b[90m",
  };
  return `${map16[role]}${text}${RESET}`;
}
