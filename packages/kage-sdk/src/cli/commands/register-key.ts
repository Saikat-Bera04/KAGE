import { EXPLORER_BASE_URL } from "../../constants.js";
import { loadKeyFile } from "../../node.js";
import { keyStatus } from "../../pq.js";
import { explorerAddress } from "../../chain.js";
import type { CliConfig } from "../env.js";
import { styleText, type ColorLevel } from "../intro/color.js";
import { Spinner } from "../ui/spinner.js";
import { formatMark } from "../ui/table.js";

export async function runRegisterKey(
  config: CliConfig,
  color: ColorLevel,
): Promise<number> {
  const keys = await loadKeyFile(config.keysFile);
  const address = config.accountAddress;

  if (!address) {
    if (config.json) {
      process.stdout.write(
        JSON.stringify({
          error: "KAGE_ACCOUNT_ADDRESS is required",
          dsaPublicKeyLength: keys.dsa.publicKey.bytes.length,
        }) + "\n",
      );
    } else {
      process.stdout.write(
        `${formatMark("fail", color)} Set KAGE_ACCOUNT_ADDRESS (qor1...) in .env to register your PQ key on Diana.\n`,
      );
    }
    return 1;
  }

  const spinner = config.json ? null : new Spinner("Checking PQ key status on Diana");
  spinner?.start();
  const status = await keyStatus(address, { restUrl: config.restUrl });
  spinner?.stop();

  const explorerUrl = explorerAddress(address as `0x${string}`);

  if (status === "registered") {
    if (config.json) {
      process.stdout.write(
        JSON.stringify({ status: "registered", address, explorerUrl }) + "\n",
      );
    } else {
      process.stdout.write(
        `${formatMark("ok", color)} PQ key already registered for ${address}\n`,
      );
      process.stdout.write(
        `  ${styleText(explorerUrl, color, "dim")}\n`,
      );
    }
    return 0;
  }

  if (config.json) {
    process.stdout.write(
      JSON.stringify({
        status: "not-registered",
        address,
        explorerBase: EXPLORER_BASE_URL,
        hint: "Submit MsgRegisterPQCKey with your funded QoreChain signer.",
      }) + "\n",
    );
  } else {
    process.stdout.write(
      `${formatMark("unknown", color)} Key not yet registered on Diana for ${address}.\n`,
    );
    process.stdout.write(
      styleText(
        "  Fund your account on Diana testnet and submit MsgRegisterPQCKey via @qorechain/sdk.\n",
        color,
        "dim",
      ),
    );
  }
  return 0;
}
