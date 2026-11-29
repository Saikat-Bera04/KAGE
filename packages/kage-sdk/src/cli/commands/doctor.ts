import { runDoctorChecks } from "../../doctor.js";
import type { CliConfig } from "../env.js";
import { styleText, type ColorLevel } from "../intro/color.js";
import { formatMark } from "../ui/table.js";

export async function runDoctor(
  config: CliConfig,
  color: ColorLevel,
): Promise<number> {
  const checks = await runDoctorChecks({
    rpcUrl: config.rpcUrl,
    restUrl: config.restUrl,
    settlementAddress: config.settlementAddress,
    accountAddress: config.accountAddress,
  });

  if (config.json) {
    process.stdout.write(JSON.stringify({ checks }, null, 2) + "\n");
  } else {
    for (const c of checks) {
      const mark = formatMark(c.ok ? "ok" : "fail", color);
      process.stdout.write(
        `  ${mark} ${c.name.padEnd(26, " ")} ${styleText(c.detail, color, "dim")}\n`,
      );
      if (!c.ok && c.fix) {
        process.stdout.write(
          `    ${styleText(`Fix: ${c.fix}`, color, "error")}\n`,
        );
      }
    }
  }

  return checks.every((c) => c.ok) ? 0 : 1;
}
