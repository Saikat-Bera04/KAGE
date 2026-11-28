import { createInterface } from "node:readline/promises";
import { stdin, stdout } from "node:process";
import { createKageClient, explorerTx } from "../../chain.js";
import { ZERO_ADDRESS } from "../../constants.js";
import { serializeJson } from "../../encoding.js";
import { buildMandate, buildRevocation, signMandate, signRevocation } from "../../mandate.js";
import { loadKeyFile } from "../../node.js";
import type { Address, Hex } from "../../types.js";
import type { CliConfig } from "../env.js";
import { type ColorLevel } from "../intro/color.js";
import { formatKvRows, formatMark } from "../ui/table.js";

export async function runMandate(
  subcommand: string | undefined,
  args: string[],
  config: CliConfig,
  color: ColorLevel,
): Promise<number> {
  if (subcommand === "create") {
    const keys = await loadKeyFile(config.keysFile);
    const rl = createInterface({ input: stdin, output: stdout });
    try {
      const asset = ((await rl.question(`Asset address [${ZERO_ADDRESS}]: `)).trim() ||
        ZERO_ADDRESS) as Address;
      const recipientsRaw = (
        await rl.question("Recipient addresses (comma-separated): ")
      ).trim();
      const recipients = recipientsRaw
        .split(",")
        .map((s) => s.trim() as Address)
        .filter(Boolean);
      const perTxCap = BigInt(
        (await rl.question("Per-tx cap (base units) [1000000]: ")).trim() ||
          "1000000",
      );
      const totalCap = BigInt(
        (await rl.question("Total cap (base units) [5000000]: ")).trim() ||
          "5000000",
      );
      const now = BigInt(Math.floor(Date.now() / 1000));
      const duration = BigInt(
        (await rl.question("Validity seconds [86400]: ")).trim() || "86400",
      );

      const mandate = buildMandate({
        userKey: keys.dsa.publicKey,
        agentKey: keys.dsa.publicKey,
        asset,
        recipients,
        perTxCap,
        totalCap,
        validFrom: now,
        expiresAt: now + duration,
      });

      const signed = await signMandate(mandate, keys.dsa.secretKey);
      if (config.json) {
        process.stdout.write(serializeJson(signed, 2) + "\n");
      } else {
        process.stdout.write(
          `${formatMark("ok", color)} Signed mandate ${signed.id}\n`,
        );
      }
      return 0;
    } finally {
      rl.close();
    }
  }

  if (subcommand === "show") {
    const id = args[0] as Hex | undefined;
    if (!id) {
      process.stderr.write("Usage: kage mandate show <mandateId>\n");
      return 1;
    }
    if (!config.settlementAddress) {
      process.stderr.write("KAGE_SETTLEMENT_ADDRESS is required.\n");
      return 1;
    }
    const client = createKageClient({
      rpcUrl: config.rpcUrl,
      settlementAddress: config.settlementAddress,
    });
    const m = await client.getMandate(id);
    if (config.json) {
      process.stdout.write(serializeJson(m, 2) + "\n");
    } else {
      const rows = formatKvRows(
        [
          { key: "Mandate ID", value: id },
          { key: "Asset", value: m.asset },
          { key: "Recipients", value: m.recipients.join(", ") },
          { key: "Per-tx cap", value: m.perTxCap.toString() },
          { key: "Total cap", value: m.totalCap.toString() },
          { key: "Valid from", value: m.validFrom.toString() },
          { key: "Expires at", value: m.expiresAt.toString() },
          { key: "Active", value: String(m.active) },
        ],
        color,
      );
      process.stdout.write(rows.join("\n") + "\n");
    }
    return 0;
  }

  if (subcommand === "revoke") {
    const id = args[0] as Hex | undefined;
    if (!id) {
      process.stderr.write("Usage: kage mandate revoke <mandateId>\n");
      return 1;
    }
    const keys = await loadKeyFile(config.keysFile);
    const rev = buildRevocation(id, BigInt(Math.floor(Date.now() / 1000)));
    const signedRev = await signRevocation(rev, keys.dsa.secretKey);
    if (config.json) {
      process.stdout.write(serializeJson(signedRev, 2) + "\n");
    } else {
      process.stdout.write(
        `${formatMark("ok", color)} Signed revocation for ${id}\n`,
      );
      if (config.settlementAddress) {
        process.stdout.write(
          `  Explorer: ${explorerTx(id)}\n`,
        );
      }
    }
    return 0;
  }

  process.stderr.write("Usage: kage mandate <create | show <id> | revoke <id>>\n");
  return 1;
}
