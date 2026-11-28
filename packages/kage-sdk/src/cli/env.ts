import { DIANA_DEFAULT_EVM_RPC, DIANA_DEFAULT_REST } from "../constants.js";
import { loadDotEnv } from "../node.js";
import type { Address } from "../types.js";

export interface CliConfig {
  rpcUrl: string;
  restUrl: string;
  settlementAddress?: Address;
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
    else if (!arg.startsWith("-")) flags.positionals.push(arg);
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
