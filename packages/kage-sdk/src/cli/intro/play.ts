import { detectColorLevel, type ColorLevel } from "./color.js";
import { INTRO_DURATION_S, renderFrame } from "./render.js";

export interface PlayIntroOptions {
  noIntro?: boolean;
  quiet?: boolean;
  json?: boolean;
  version: string;
}

export function shouldPlayMode(opts: PlayIntroOptions): "animate" | "static" | "minimal" {
  const isTty = Boolean(process.stdout.isTTY);
  const cols = process.stdout.columns ?? 80;
  const rows = process.stdout.rows ?? 24;

  if (!isTty || opts.json || opts.quiet || cols < 44 || rows < 16) {
    return "minimal";
  }

  if (
    opts.noIntro ||
    process.env.KAGE_NO_INTRO === "1" ||
    process.env.CI !== undefined ||
    process.env.TERM === "dumb" ||
    process.env.KAGE_REDUCED_MOTION === "1"
  ) {
    return "static";
  }

  return "animate";
}

export async function playIntro(opts: PlayIntroOptions): Promise<ColorLevel> {
  const color = detectColorLevel({ json: opts.json });
  const mode = shouldPlayMode(opts);

  if (mode === "minimal") {
    if (!opts.json && !opts.quiet) {
      process.stdout.write(`kage ${opts.version}\n`);
    }
    return color;
  }

  const width = process.stdout.columns ?? 80;

  if (mode === "static") {
    const finalLines = renderFrame(INTRO_DURATION_S, { width, color });
    process.stdout.write(finalLines.join("\n") + "\n");
    return color;
  }

  // Animated playback
  let skipped = false;
  let cleanedUp = false;
  const lineCount = 10;

  const cleanup = () => {
    if (cleanedUp) return;
    cleanedUp = true;
    process.stdout.write("\x1b[?25h");
    if (process.stdin.isTTY && process.stdin.setRawMode) {
      try {
        process.stdin.setRawMode(false);
      } catch {
        // ignore
      }
      process.stdin.pause();
    }
    process.stdin.removeListener("data", onKey);
    process.removeListener("SIGINT", onSignal);
    process.removeListener("SIGTERM", onSignal);
  };

  const onKey = () => {
    skipped = true;
  };

  const onSignal = () => {
    cleanup();
    process.exit(130);
  };

  process.on("SIGINT", onSignal);
  process.on("SIGTERM", onSignal);

  if (process.stdin.isTTY && process.stdin.setRawMode) {
    try {
      process.stdin.setRawMode(true);
      process.stdin.resume();
      process.stdin.on("data", onKey);
    } catch {
      // ignore if raw mode unavailable
    }
  }

  try {
    process.stdout.write("\x1b[?25l");
    const firstFrame = renderFrame(0, { width, color });
    process.stdout.write(firstFrame.join("\n") + "\n");

    const startMs = performance.now();
    const frameIntervalMs = 1000 / 24;

    while (!skipped) {
      const elapsedS = (performance.now() - startMs) / 1000;
      if (elapsedS >= INTRO_DURATION_S) break;

      const frame = renderFrame(elapsedS, { width, color });
      process.stdout.write(`\x1b[${lineCount}A` + frame.join("\n") + "\n");

      await new Promise((r) => setTimeout(r, frameIntervalMs));
    }

    const finalFrame = renderFrame(INTRO_DURATION_S, { width, color });
    process.stdout.write(`\x1b[${lineCount}A` + finalFrame.join("\n") + "\n");
  } finally {
    cleanup();
  }

  return color;
}
