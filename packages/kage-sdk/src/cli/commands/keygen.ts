import { generateKeys, getPqMode } from "../../pq.js";
import { createRoleAccount, saveKeyFile } from "../../node.js";
import type { CliConfig } from "../env.js";
import { styleText, type ColorLevel } from "../intro/color.js";
import { formatMark } from "../ui/table.js";

/**
 * `kage keygen [--out file] [--pq-only] [--force]`
 *
 * Default: a QoreChain role account. A fresh 24-word mnemonic gives one secp256k1
 * account on m/44'/60'/0'/0/0 (its qor1… and 0x… forms) and the account's own
 * ML-DSA-87 key (deriveUnifiedAccount), plus an ML-KEM-1024 key for sealing. The
 * file (mode 600) holds the secrets; only public values are printed.
 *
 * --pq-only (or PQ_MODE=mock): ML-DSA-87 + ML-KEM-1024 only, no chain account
 * (local Anvil stack, tests).
 */
export async function runKeygen(
  config: CliConfig,
  opts: { out?: string; force?: boolean; pqOnly?: boolean },
  color: ColorLevel,
): Promise<number> {
  const outPath = opts.out ?? config.keysFile;
  const pqOnly = opts.pqOnly || getPqMode() === "mock";
  const fresh = await generateKeys();
  const { bundle, account } = pqOnly ? { bundle: fresh, account: undefined } : await createRoleAccount(fresh.kem);
  const saved = await saveKeyFile(outPath, bundle, { force: opts.force, account });

  if (config.json) {
    process.stdout.write(
      JSON.stringify(
        {
          path: saved,
          ...(account ? { evm: account.evm, cosmos: account.cosmos, hdPath: account.hdPath } : {}),
          dsaPublicKeyBytes: bundle.dsa.publicKey.bytes.length,
          kemPublicKeyBytes: bundle.kem.publicKey.bytes.length,
        },
        null,
        2,
      ) + "\n",
    );
    return 0;
  }

  const mark = formatMark("ok", color);
  if (account) {
    process.stdout.write(`${mark} QoreChain account + ML-DSA-87 + ML-KEM-1024 → ${saved} (mode 600)\n`);
    process.stdout.write(`  qor1  ${account.cosmos}\n  0x    ${account.evm}\n`);
  } else {
    process.stdout.write(`${mark} Generated ML-DSA-87 + ML-KEM-1024 keypair → ${saved} (mode 600)\n`);
  }
  process.stdout.write(styleText("  Keep this file secret and never commit it to git.\n", color, "dim"));
  return 0;
}
