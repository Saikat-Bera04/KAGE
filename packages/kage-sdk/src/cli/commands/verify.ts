import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { createKageClient } from "../../chain.js";
import { ZERO_ADDRESS } from "../../constants.js";
import { parseBigIntField, serializeJson } from "../../encoding.js";
import { verifyReceipt } from "../../receipt.js";
import type { Receipt } from "../../types.js";
import type { CliConfig } from "../env.js";
import { styleText, type ColorLevel } from "../intro/color.js";
import { formatMark } from "../ui/table.js";

export async function runVerify(
  filePath: string | undefined,
  config: CliConfig,
  color: ColorLevel,
): Promise<number> {
  if (!filePath) {
    process.stderr.write("Usage: kage verify <receipt.json>\n");
    return 1;
  }

  const raw = await readFile(resolve(filePath), "utf8");
  const parsed = JSON.parse(raw) as Receipt & { batchNo: string | bigint };
  const receipt: Receipt = {
    ...parsed,
    batchNo: parseBigIntField(parsed.batchNo),
  };

  const client = createKageClient({
    rpcUrl: config.rpcUrl,
    settlementAddress: config.settlementAddress ?? ZERO_ADDRESS,
  });

  const verified = await verifyReceipt(receipt, client, {
    onCheck(check) {
      if (!config.json) {
        const mark = formatMark(
          check.ok ? "ok" : "fail",
          color,
        );
        const detail = check.detail
          ? styleText(` (${check.detail})`, color, "dim")
          : "";
        process.stdout.write(`  ${mark} [${check.id}/7] ${check.label}${detail}\n`);
      }
    },
  });

  const passed = verified.checks.filter((c) => c.ok === true).length;

  if (config.json) {
    process.stdout.write(serializeJson(verified, 2) + "\n");
    return passed === 7 ? 0 : 1;
  }

  if (passed === 7) {
    process.stdout.write(
      styleText("\n7/7 verified\n", color, "mint"),
    );
    return 0;
  }

  const firstFail = verified.checks.find((c) => c.ok !== true);
  process.stdout.write(
    styleText(
      `\nFailed at check ${firstFail?.id ?? "?"}: ${firstFail?.detail ?? "unknown error"}\n`,
      color,
      "error",
    ),
  );
  return 1;
}
