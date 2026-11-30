import { DIANA_CHAIN_ID, DIANA_DEFAULT_EVM_RPC, DIANA_DEFAULT_REST } from "../constants.js";
import { loadDotEnv } from "../node.js";
import type { Address } from "../types.js";

export interface CliConfig {
  rpcUrl: string;
  restUrl: string;
  chainId: number;
  settlementAddress?: Address;
  /** EVM signer for on-chain writes (e.g. `mandate create --register`). Never logged. */
  privateKey?: string;
  keysFile: string;
  accountAddress?: string;
  json: boolean;
  quiet: boolean;
  noIntro: boolean;
}

export interface GlobalFlags {
  json: boolean;
  quiet: boolean;
  noIntro: boolean;
  help: boolean;
  version: boolean;
  rpc?: string;
  address?: string;
  keys?: string;
  rest?: string;
  out?: string;
  force: boolean;
  positionals: string[];
  /** Any other `--name value` / `--flag` options, keyed by name without dashes. */
  options: Record<string, string | true>;
}

export function parseFlags(argv: string[]): GlobalFlags {
  const flags: GlobalFlags = {
    json: false,
    quiet: false,
    noIntro: false,
    help: false,
    version: false,
    force: false,
    positionals: [],
    options: {},
  };

  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i]!;
    if (arg === "--json") flags.json = true;
    else if (arg === "--quiet" || arg === "-q") flags.quiet = true;
    else if (arg === "--no-intro") flags.noIntro = true;
    else if (arg === "--help" || arg === "-h") flags.help = true;
    else if (arg === "--version" || arg === "-v") flags.version = true;
    else if (arg === "--force") flags.force = true;
    else if (arg === "--rpc" && argv[i + 1]) flags.rpc = argv[++i];
    else if (arg === "--address" && argv[i + 1]) flags.address = argv[++i];
    else if (arg === "--keys" && argv[i + 1]) flags.keys = argv[++i];
    else if (arg === "--rest" && argv[i + 1]) flags.rest = argv[++i];
    else if (arg === "--out" && argv[i + 1]) flags.out = argv[++i];
    else if (arg.startsWith("--")) {
      const name = arg.slice(2);
      const next = argv[i + 1];
      if (next !== undefined && !next.startsWith("--")) {
        flags.options[name] = next;
        i++;
      } else {
        flags.options[name] = true;
      }
    } else if (!arg.startsWith("-")) flags.positionals.push(arg);
  }

  return flags;
}

export function resolveConfig(flags: GlobalFlags): CliConfig {
  const dotEnv = loadDotEnv();
  const env = (key: string): string | undefined =>
    process.env[key] ?? dotEnv[key];

  return {
    rpcUrl: flags.rpc ?? env("KAGE_RPC_URL") ?? DIANA_DEFAULT_EVM_RPC,
    restUrl: flags.rest ?? env("KAGE_REST_URL") ?? DIANA_DEFAULT_REST,
    chainId: Number(
      (typeof flags.options["chain-id"] === "string" ? flags.options["chain-id"] : undefined) ??
        env("KAGE_CHAIN_ID") ??
        DIANA_CHAIN_ID,
    ),
    privateKey: env("KAGE_PRIVATE_KEY"),
    settlementAddress: (flags.address ?? env("KAGE_SETTLEMENT_ADDRESS")) as
      | Address
      | undefined,
    keysFile: flags.keys ?? env("KAGE_KEYS_FILE") ?? "./keys.json",
    accountAddress: env("KAGE_ACCOUNT_ADDRESS"),
    json: flags.json,
    quiet: flags.quiet,
    noIntro: flags.noIntro,
  };
}
