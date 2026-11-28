import { generateKeys } from "../../pq.js";
import { saveKeyFile } from "../../node.js";
import type { CliConfig } from "../env.js";
import { styleText, type ColorLevel } from "../intro/color.js";
import { formatMark } from "../ui/table.js";

export async function runKeygen(
  config: CliConfig,
  opts: { out?: string; force?: boolean },
  color: ColorLevel,
): Promise<number> {
  const outPath = opts.out ?? config.keysFile;
  const bundle = await generateKeys();
  const saved = await saveKeyFile(outPath, bundle, { force: opts.force });

  if (config.json) {
    process.stdout.write(
      JSON.stringify(
        {
          path: saved,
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
  process.stdout.write(
    `${mark} Generated ML-DSA-87 + ML-KEM-1024 keypair → ${saved} (mode 600)\n`,
  );
  process.stdout.write(
    styleText("  Keep this file secret and never commit it to git.\n", color, "dim"),
  );
  return 0;
}
