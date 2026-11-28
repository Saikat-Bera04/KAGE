const FRAMES = ["⠋", "⠙", "⠹", "⠸", "⠼", "⠴", "⠦", "⠧", "⠇", "⠏"];

export class Spinner {
  private idx = 0;
  private timer: ReturnType<typeof setInterval> | null = null;
  private text: string;

  constructor(text: string) {
    this.text = text;
  }

  start(): void {
    if (!process.stdout.isTTY) {
      process.stdout.write(`${this.text}...\n`);
      return;
    }
    this.render();
    this.timer = setInterval(() => {
      this.idx = (this.idx + 1) % FRAMES.length;
      this.render();
    }, 80);
  }

  private render(): void {
    const frame = FRAMES[this.idx]!;
    process.stdout.write(`\r\x1b[2K${frame} ${this.text}`);
  }

  stop(finalLine?: string): void {
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = null;
    }
    if (process.stdout.isTTY) {
      process.stdout.write("\r\x1b[2K");
    }
    if (finalLine) {
      process.stdout.write(finalLine + "\n");
    }
  }
}
