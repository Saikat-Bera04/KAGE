import { styleText, type ColorLevel } from "../intro/color.js";

// eslint-disable-next-line no-control-regex
const ANSI_RE = /\x1b\[[0-9;]*m/g;

export function stripAnsi(str: string): string {
  return str.replace(ANSI_RE, "");
}

export function visibleLength(str: string): number {
  return stripAnsi(str).length;
}

export function renderBox(
  lines: string[],
  opts: { width?: number; color: ColorLevel },
): string {
  const cols = typeof process !== "undefined" ? (process.stdout.columns ?? 80) : 80;
  const boxWidth = opts.width ?? Math.min(64, Math.max(40, cols - 2));
  const innerWidth = boxWidth - 2;
  const pad = 2;

  const border = (s: string) => styleText(s, opts.color, "violet");

  const top = border(`╭${"─".repeat(innerWidth)}╮`);
  const bottom = border(`╰${"─".repeat(innerWidth)}╯`);

  const body = lines.map((line) => {
    const vis = visibleLength(line);
    const contentWidth = innerWidth - pad * 2;
    const rightPad = Math.max(0, contentWidth - vis);
    return `${border("│")}${" ".repeat(pad)}${line}${" ".repeat(rightPad + pad)}${border("│")}`;
  });

  return [top, ...body, bottom].join("\n");
}
