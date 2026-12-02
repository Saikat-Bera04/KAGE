import { EXPLORER_BASE_URL } from "../../constants.js";
import { loadKeyFile, loadKeyFileAccount, nativeNetwork, registerKemKey, registerPqcKey, unifiedAccountFor } from "../../node.js";
import type { CliConfig } from "../env.js";
import { styleText, type ColorLevel } from "../intro/color.js";
import { formatMark } from "../ui/table.js";

const txLink = (hash: string) => `${EXPLORER_BASE_URL}/tx/${hash}`;

/**
 * `kage register-key --keys <role.json>`
 *
 * Registers the role account's ML-DSA-87 key (MsgRegisterPQCKeyV2 with a proof of
 * possession, signed classically) and its ML-KEM-1024 key (MsgRegisterKEMKey, signed
 * hybrid). Both are skipped when already registered. The account must hold some QOR.
 */
export async function runRegisterKey(config: CliConfig, color: ColorLevel, opts: { kem?: boolean } = {}): Promise<number> {
  const keys = await loadKeyFile(config.keysFile);
  const info = await loadKeyFileAccount(config.keysFile);
  const out = (o: Record<string, unknown>) => process.stdout.write(JSON.stringify(o) + "\n");
  if (!info) {
    const message = `${config.keysFile} has no QoreChain account (a --pq-only key file). Create a role key with: kage keygen --out <file>`;
    if (config.json) out({ error: { code: "NO_ACCOUNT", message } });
    else process.stdout.write(`${formatMark("fail", color)} ${message}\n`);
    return 1;
  }
  const acc = await unifiedAccountFor(info, keys.dsa.publicKey.bytes);
  const net = nativeNetwork({ rest: config.restUrl });
  const results: Record<string, unknown> = { cosmos: acc.cosmos, evm: acc.evm };

  try {
    const dsa = await registerPqcKey(acc, net);
    results.dsa = { ...dsa, ...(dsa.txHash ? { url: txLink(dsa.txHash) } : {}) };
    if (!config.json) {
      process.stdout.write(
        `${formatMark("ok", color)} ML-DSA-87 key ${dsa.status === "registered" ? "registered" : "already registered"} for ${acc.cosmos}\n`,
      );
      if (dsa.txHash) process.stdout.write(`  ${styleText(txLink(dsa.txHash), color, "dim")}\n`);
    }
    if (opts.kem !== false) {
      // A hybrid tx right after the registration: give the chain a block to see the key.
      if (dsa.txHash) await new Promise((r) => setTimeout(r, 4000));
      const kem = await registerKemKey(acc, keys.kem.publicKey.bytes, net);
      results.kem = { ...kem, ...(kem.txHash ? { url: txLink(kem.txHash) } : {}) };
      if (!config.json) {
        process.stdout.write(`${formatMark("ok", color)} ML-KEM-1024 key ${kem.status === "registered" ? "registered" : "already registered"}\n`);
        if (kem.txHash) process.stdout.write(`  ${styleText(txLink(kem.txHash), color, "dim")}\n`);
      }
    }
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    if (config.json) out({ ...results, error: { code: "REGISTER_FAILED", message } });
    else process.stdout.write(`${formatMark("fail", color)} ${message}\n`);
    return 1;
  }
  if (config.json) out(results);
  return 0;
}
