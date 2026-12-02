import { SDK_VERSION } from "../constants.js";
import { KageError } from "../errors.js";
import { runDoctor } from "./commands/doctor.js";
import { runHome } from "./commands/home.js";
import { runKeygen } from "./commands/keygen.js";
import { runLeaf } from "./commands/leaf.js";
import { runTask } from "./commands/task.js";
import { runMandate } from "./commands/mandate.js";
import { runRegisterKey } from "./commands/register-key.js";
import { runVerify } from "./commands/verify.js";
import { parseFlags, resolveConfig } from "./env.js";
import { detectColorLevel, styleText, type ColorLevel } from "./intro/color.js";

function printHelp(): void {
  process.stdout.write(`kage v${SDK_VERSION} — Post-quantum rollup SDK & CLI

Usage:
  kage                              Eclipse intro + environment overview
  kage keygen [--out keys.json]     QoreChain account (qor1/0x) + its ML-DSA-87 key + ML-KEM-1024
              [--pq-only]           (PQ keys only, no chain account: local stack / tests)
  kage register-key --keys <file>   Register the ML-DSA-87 and ML-KEM-1024 keys on Diana
  kage doctor [--keys <file>]       Checks; opens/renews the account's EVM window
              [--no-window] [--renew] [--window-blocks n] [--window-txs n] [--window-qor n]
  kage address <qor1…|0x…>          Convert between qor1 and 0x forms
  kage mandate create|show|revoke   Manage spending mandates
  kage verify <receipt.json>        Verify a task receipt (7 checks)

JSON commands (one JSON object on stdin, one on stdout; errors as {"error":{...}}, exit 1):
  kage task open --keys <file>      { envelope }  -> { taskRef, text }
  kage task seal --to <address>     { text }      -> { envelope, taskRef }
                 [--to-keys <file>]               (KEM key from a key file instead of the registry)
  kage leaf sign --keys <file>      { mandateId, recipient, amount, taskRef, next } -> { leaf, agentKey, structHash, digest }

Flags:
  --json                            Machine-readable JSON output
  --quiet, -q                       Suppress non-essential output
  --no-intro                        Skip eclipse animation
  --rpc <url>                       Override EVM RPC URL
  --address <settlement>            Override KageSettlement address
  --keys <file>                     Override keys file path
  --chain-id <id>                   Override chain id (default 9800)
  -h, --help                        Show help
  -v, --version                     Show version
`);
}

function printCommandHeader(cmd: string, color: ColorLevel): void {
  const glyph = styleText("◐", color, "violet");
  const ver = styleText(`v${SDK_VERSION}`, color, "dim");
  process.stdout.write(`${glyph} kage ${cmd} ${ver}\n\n`);
}

const opt = (o: Record<string, string | true>, k: string): string | undefined => (typeof o[k] === "string" ? (o[k] as string) : undefined);

async function main(): Promise<void> {
  const flags = parseFlags(process.argv.slice(2));
  const config = resolveConfig(flags);
  const color = detectColorLevel({ json: config.json });

  if (flags.version) {
    process.stdout.write(`${SDK_VERSION}\n`);
    return;
  }

  if (flags.help) {
    printHelp();
    return;
  }

  const [command, ...rest] = flags.positionals;

  if (!command) {
    await runHome(config);
    return;
  }

  // Machine commands: no header, no colour, JSON only.
  const isJsonCommand = command === "task" || command === "leaf";
  if (!config.json && !config.quiet && !isJsonCommand) {
    printCommandHeader(command, color);
  }

  let code = 0;
  switch (command) {
    case "doctor": {
      const o = flags.options;
      code = await runDoctor(config, color, {
        open: !o["no-window"],
        force: Boolean(o.renew),
        blocks: opt(o, "window-blocks") ? BigInt(opt(o, "window-blocks")!) : undefined,
        maxTxs: opt(o, "window-txs") ? BigInt(opt(o, "window-txs")!) : undefined,
        maxValueQor: opt(o, "window-qor") ? Number(opt(o, "window-qor")) : undefined,
      });
      break;
    }
    case "keygen":
      code = await runKeygen(
        config,
        { out: flags.out, force: flags.force, pqOnly: Boolean(flags.options["pq-only"]) },
        color,
      );
      break;
    case "register-key":
      code = await runRegisterKey(config, color, { kem: !flags.options["no-kem"] });
      break;
    case "address": {
      const { toEvmAddress, toQorAddress } = await import("../node.js");
      const a = rest[0] ?? "";
      const { getAddress } = await import("viem");
      const pair = a.startsWith("qor1") ? { cosmos: a, evm: getAddress(toEvmAddress(a)) } : { cosmos: toQorAddress(a), evm: getAddress(a) };
      process.stdout.write(config.json ? JSON.stringify(pair) + "\n" : `qor1  ${pair.cosmos}\n0x    ${pair.evm}\n`);
      break;
    }
    case "mandate":
      code = await runMandate(rest[0], rest.slice(1), config, color, flags.options);
      break;
    case "task":
      code = await runTask(rest[0], config, {
        to: typeof flags.options.to === "string" ? flags.options.to : undefined,
        toKeys: typeof flags.options["to-keys"] === "string" ? flags.options["to-keys"] : undefined,
      });
      break;
    case "leaf":
      code = await runLeaf(rest[0], config);
      break;
    case "verify":
      code = await runVerify(rest[0], config, color);
      break;
    default:
      process.stderr.write(`Unknown command: ${command}\n\n`);
      printHelp();
      code = 1;
  }

  process.exitCode = code;
}

main().catch((err) => {
  if (err instanceof KageError) {
    process.stderr.write(`Error [${err.code}]: ${err.message}\n`);
    if (err.hint) {
      process.stderr.write(`Hint: ${err.hint}\n`);
    }
  } else {
    process.stderr.write(
      `Error: ${err instanceof Error ? err.message : String(err)}\n`,
    );
  }
  process.exitCode = 1;
});
