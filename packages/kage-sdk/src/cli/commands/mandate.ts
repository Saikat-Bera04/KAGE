import { readFile, writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import { getAddress, isAddress, isHex, parseUnits } from "viem";
import { privateKeyToAccount } from "viem/accounts";
import { createKageClient, explorerTx } from "../../chain.js";
import { fromHexBytes, serializeJson } from "../../encoding.js";
import { KageValidationError } from "../../errors.js";
import { buildMandate, buildRevocation, signMandate, signRevocation } from "../../mandate.js";
import { loadKeyFile, type SerializedKeyFile } from "../../node.js";
import type { Address, Hex, PqPublicKey } from "../../types.js";
import type { CliConfig } from "../env.js";
import { styleText, type ColorLevel } from "../intro/color.js";
import { formatKvRows, formatMark } from "../ui/table.js";
import { cliSigningDomain } from "./leaf.js";

type Options = Record<string, string | true>;

const CREATE_USAGE = `Usage: kage mandate create --asset <0x…> --recipients <0xA,0xB> \\
         --per-tx-cap <amount> --total-cap <amount> (--agent-url <url> | --agent-key-file <file> | --agent-key 0x…) \\
         [--decimals 6] [--expires-in 86400] [--register] [--out mandate.json]
  Amounts are in whole token units (scaled by --decimals). --register approves the
  total cap and calls registerMandate with KAGE_PRIVATE_KEY (the EVM signer).`;

function opt(options: Options, name: string): string | undefined {
  const v = options[name];
  return typeof v === "string" ? v : undefined;
}

function need(options: Options, name: string): string {
  const v = opt(options, name);
  if (!v) throw new KageValidationError(`--${name} is required\n${CREATE_USAGE}`, name);
  return v;
}

async function readAgentKey(options: Options): Promise<PqPublicKey> {
  const hex = opt(options, "agent-key");
  if (hex) {
    if (!isHex(hex)) throw new KageValidationError("--agent-key must be 0x hex", "agent-key");
    return { alg: "ML-DSA-87", bytes: fromHexBytes(hex) };
  }
  const url = opt(options, "agent-url");
  if (url) {
    // The agent advertises its public ML-DSA-87 key on /health.
    const res = await fetch(`${url.replace(/\/$/, "")}/health`);
    const body = (await res.json()) as { agentKey?: string };
    if (!body.agentKey || !isHex(body.agentKey)) {
      throw new KageValidationError(`${url}/health did not return an agentKey`, "agent-url");
    }
    return { alg: "ML-DSA-87", bytes: fromHexBytes(body.agentKey) };
  }
  const file = need(options, "agent-key-file");
  const raw = JSON.parse(await readFile(resolve(file), "utf8")) as Partial<SerializedKeyFile>;
  if (!raw.dsa?.publicKey) {
    throw new KageValidationError(`${file} has no dsa.publicKey`, "agent-key-file");
  }
  return { alg: "ML-DSA-87", bytes: fromHexBytes(raw.dsa.publicKey) };
}

function parseAddress(raw: string, field: string): Address {
  const v = raw.trim();
  if (!isAddress(v, { strict: false })) {
    throw new KageValidationError(`Invalid address for --${field}: ${v}`, field);
  }
  return getAddress(v) as Address;
}

async function runCreate(config: CliConfig, color: ColorLevel, options: Options): Promise<number> {
  const keys = await loadKeyFile(config.keysFile);
  const domain = cliSigningDomain(config);
  const decimals = Number(opt(options, "decimals") ?? "6");
  const asset = parseAddress(need(options, "asset"), "asset");
  const recipients = need(options, "recipients")
    .split(",")
    .filter((s) => s.trim())
    .map((r) => parseAddress(r, "recipients"));
  const perTxCap = parseUnits(need(options, "per-tx-cap"), decimals);
  const totalCap = parseUnits(need(options, "total-cap"), decimals);
  const now = BigInt(Math.floor(Date.now() / 1000));
  const validFrom = BigInt(opt(options, "valid-from") ?? String(now - 60n));
  const expiresAt = opt(options, "expires-at")
    ? BigInt(opt(options, "expires-at")!)
    : now + BigInt(opt(options, "expires-in") ?? "86400");

  const mandate = buildMandate({
    userKey: keys.dsa.publicKey,
    agentKey: await readAgentKey(options),
    asset,
    recipients,
    perTxCap,
    totalCap,
    validFrom,
    expiresAt,
  });
  const signed = await signMandate(mandate, keys.dsa.secretKey, domain);

  const out = opt(options, "out");
  if (out) await writeFile(resolve(out), serializeJson(signed, 2) + "\n");

  let txHash: Hex | undefined;
  if (options.register) {
    if (!config.privateKey || !/^0x[0-9a-fA-F]{64}$/.test(config.privateKey)) {
      throw new KageValidationError(
        "KAGE_PRIVATE_KEY (EVM signer, 0x + 64 hex) is required for --register",
        "KAGE_PRIVATE_KEY",
      );
    }
    const client = createKageClient({
      rpcUrl: config.rpcUrl,
      chainId: config.chainId,
      settlementAddress: domain.settlementAddress!,
      account: privateKeyToAccount(config.privateKey as Hex),
    });
    const balance = await client.tokenBalance(asset, client.accountAddress!);
    if (balance < totalCap) {
      throw new KageValidationError(
        `${client.accountAddress} holds ${balance} base units of ${asset}, below the total cap ${totalCap}`,
        "total-cap",
        "Fund the account first (MockUSDC has a public mint on Diana).",
      );
    }
    const tx = await client.registerMandate(signed);
    await tx.wait();
    txHash = tx.hash;
  }

  if (config.json) {
    process.stdout.write(
      serializeJson({ mandateId: signed.id, txHash: txHash ?? null, mandate: signed }) + "\n",
    );
  } else {
    process.stdout.write(`${formatMark("ok", color)} Signed mandate ${signed.id}\n`);
    if (txHash) {
      process.stdout.write(
        `${formatMark("ok", color)} Registered and funded · ${styleText(explorerTx(txHash), color, "dim")}\n`,
      );
    } else {
      process.stdout.write(
        styleText("  Not registered (pass --register to approve + deposit on chain).\n", color, "dim"),
      );
    }
  }
  return 0;
}

export async function runMandate(
  subcommand: string | undefined,
  args: string[],
  config: CliConfig,
  color: ColorLevel,
  options: Options = {},
): Promise<number> {
  if (subcommand === "create") {
    return runCreate(config, color, options);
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
      chainId: config.chainId,
      settlementAddress: config.settlementAddress,
    });
    const m = await client.getMandate(id);
    if (config.json) {
      process.stdout.write(serializeJson(m, 2) + "\n");
    } else {
      const rows = formatKvRows(
        [
          { key: "Mandate ID", value: id },
          { key: "User", value: m.user },
          { key: "Asset", value: m.asset },
          { key: "Recipients", value: m.recipients.join(", ") },
          { key: "Per-tx cap", value: m.perTxCap.toString() },
          { key: "Total cap", value: m.totalCap.toString() },
          { key: "Paid", value: m.paid.toString() },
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
      process.stderr.write("Usage: kage mandate revoke <mandateId> [--submit]\n");
      return 1;
    }
    const keys = await loadKeyFile(config.keysFile);
    const domain = cliSigningDomain(config);
    const rev = buildRevocation(id, BigInt(Math.floor(Date.now() / 1000)) - 5n);
    const signedRev = await signRevocation(rev, keys.dsa.secretKey, domain);
    let txHash: Hex | undefined;
    if (options.submit) {
      if (!config.privateKey) {
        throw new KageValidationError("KAGE_PRIVATE_KEY is required for --submit", "KAGE_PRIVATE_KEY");
      }
      const client = createKageClient({
        rpcUrl: config.rpcUrl,
        chainId: config.chainId,
        settlementAddress: domain.settlementAddress!,
        account: privateKeyToAccount(config.privateKey as Hex),
      });
      const tx = await client.revokeMandate(signedRev, keys.dsa.publicKey);
      await tx.wait();
      txHash = tx.hash;
    }
    if (config.json) {
      process.stdout.write(serializeJson({ revocation: signedRev, txHash: txHash ?? null }, 2) + "\n");
    } else {
      process.stdout.write(`${formatMark("ok", color)} Signed revocation for ${id}\n`);
      if (txHash) process.stdout.write(`  Explorer: ${explorerTx(txHash)}\n`);
    }
    return 0;
  }

  process.stderr.write(`${CREATE_USAGE}\n       kage mandate show <id> | revoke <id> [--submit]\n`);
  return 1;
}
