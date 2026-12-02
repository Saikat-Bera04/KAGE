import { spawnSync } from "node:child_process";
import { resolve } from "node:path";
import { formatEther, type Address } from "viem";
import { privateKeyToAccount } from "viem/accounts";
import {
  buildMandate,
  createKageClient,
  fromHexBytes,
  setPqMode,
  signMandate,
  type Hex,
  type KageClient,
  type SignedMandate,
} from "@kage/sdk";
import { loadKeyFile } from "@kage/sdk/node";
import { REPO_ROOT, txLink, type DemoEnv } from "./env.js";
import { fmtUnits, narrate, short } from "./narrate.js";
import type { RunLog } from "./runlog.js";
import { agentApi, operatorApi, watchtowerApi, ServiceError } from "./services.js";

export const DECIMALS = 6;
export const units = (n: number | bigint) => BigInt(n) * 10n ** BigInt(DECIMALS);
const KAGE_BIN = resolve(REPO_ROOT, "packages/kage-sdk/dist/cli/index.js");

export interface Ctx {
  env: DemoEnv;
  user: KageClient;
  userAddress: Address;
  operator: ReturnType<typeof operatorApi>;
  watchtower: ReturnType<typeof watchtowerApi>;
  agent: ReturnType<typeof agentApi>;
}

export function makeCtx(env: DemoEnv): Ctx {
  setPqMode(env.pqMode);
  const account = privateKeyToAccount(env.userPrivateKey);
  return {
    env,
    user: createKageClient({
      rpcUrl: env.rpcUrl,
      chainId: env.chainId,
      settlementAddress: env.settlement,
      account,
      deployBlock: env.deployBlock,
    }),
    userAddress: account.address,
    operator: operatorApi(env.operatorUrl, env.operatorToken),
    watchtower: watchtowerApi(env.watchtowerUrl),
    agent: agentApi(env.agentUrl),
  };
}

/** Runs the `kage` CLI (built SDK). JSON commands return the parsed object. */
export function kage(args: string[], input: unknown, env: DemoEnv): Record<string, unknown> {
  const res = spawnSync(process.execPath, [KAGE_BIN, ...args], {
    input: input === undefined ? "" : JSON.stringify(input),
    encoding: "utf8",
    cwd: REPO_ROOT,
    env: {
      ...process.env,
      NO_COLOR: "1",
      KAGE_RPC_URL: env.rpcUrl,
      KAGE_REST_URL: env.restUrl,
      KAGE_CHAIN_ID: String(env.chainId),
      KAGE_SETTLEMENT_ADDRESS: env.settlement,
      PQ_MODE: env.pqMode,
    },
  });
  if (res.error) throw new Error(`kage CLI not runnable: ${res.error.message} (run npm run build)`);
  const last = res.stdout.trim().split("\n").pop() ?? "";
  const out = JSON.parse(last || "{}") as Record<string, unknown>;
  const err = out.error as { code: string; message: string; hint?: string } | undefined;
  if (err) throw new Error(`kage ${args[0]} ${args[1] ?? ""}: ${err.code} ${err.message}${err.hint ? ` (${err.hint})` : ""}`);
  return out;
}

export async function preflight(ctx: Ctx, opts: { minUsdc: bigint; log: RunLog }): Promise<{ agentKey: Hex }> {
  const { env } = ctx;
  narrate.step("Checks");

  if (env.network === "local") {
    narrate.info("kage doctor skipped on --network local (Anvil has no QoreChain REST API)");
  } else {
    const res = spawnSync(process.execPath, [KAGE_BIN, "doctor", "--json"], {
      encoding: "utf8",
      cwd: REPO_ROOT,
      env: { ...process.env, KAGE_SETTLEMENT_ADDRESS: env.settlement, KAGE_RPC_URL: env.rpcUrl },
    });
    const checks = (JSON.parse(res.stdout || "{}").checks ?? []) as Array<{ name: string; ok: boolean; detail: string; fix?: string }>;
    const failed = checks.filter((c) => !c.ok);
    if (failed.length) narrate.fail(`kage doctor: ${failed.map((c) => `${c.name} (${c.fix ?? c.detail})`).join("; ")}`);
    narrate.ok(`kage doctor: ${checks.length}/${checks.length} checks pass`);
  }

  const chainId = await ctx.user.publicClient.getChainId();
  if (chainId !== env.chainId) narrate.fail(`RPC chain id ${chainId}, expected ${env.chainId}`);
  const code = await ctx.user.publicClient.getCode({ address: env.settlement });
  if (!code || code === "0x") narrate.fail(`No contract code at ${env.settlement}`);
  narrate.ok(`KageSettlement ${env.settlement} on chain ${chainId}`);

  for (const [name, fn] of [
    ["Operator", () => ctx.operator.health()],
    ["Watchtower", () => ctx.watchtower.health()],
  ] as const) {
    try {
      await fn();
      narrate.ok(`${name} /health OK`);
    } catch (err) {
      narrate.fail(err instanceof ServiceError ? err.message : `${name} unreachable`);
    }
  }
  let agentKey: Hex;
  try {
    const h = await ctx.agent.health();
    if (!h.agentKey) narrate.fail("Agent /health has no agentKey (is AGENT_KEYS_FILE readable?)");
    agentKey = h.agentKey as Hex;
    narrate.ok(`Agent /health OK · provider ${h.provider}${h.model ? ` (${h.model})` : ""} · kage ${h.kageCli}`);
  } catch (err) {
    narrate.fail(err instanceof Error ? err.message : "Agent unreachable");
  }

  let info = await ctx.user.getOperatorInfo();
  if (info.bond < info.minBond) {
    narrate.warn(`Operator bond is ${formatEther(info.bond)} QOR (slashed or unbonded); asking the operator to re-bond`);
    const res = await ctx.operator.demo<{ bonded: boolean }>("rebond");
    narrate.ok(`Operator re-bonded (${res.bonded ? "new bond tx" : "already bonded"})`);
    info = await ctx.user.getOperatorInfo();
  }
  if (info.bond < info.minBond) narrate.fail(`Operator bond ${formatEther(info.bond)} QOR < ${formatEther(info.minBond)} QOR`);
  narrate.ok(`Operator ${short(info.operator)} bonded ${formatEther(info.bond)} QOR`);

  const bal = await ctx.user.tokenBalance(env.asset, ctx.userAddress);
  if (bal < opts.minUsdc) {
    const tx = await ctx.user.mintMockToken(env.asset, ctx.userAddress, opts.minUsdc - bal + units(500));
    await tx.wait();
    opts.log.tx("Mint mock USDC to demo user", tx.hash);
    narrate.ok(`Minted mock USDC to the demo user · ${txLink(env, tx.hash)}`);
  }
  const after = await ctx.user.tokenBalance(env.asset, ctx.userAddress);
  narrate.ok(`Demo user ${short(ctx.userAddress)} holds ${fmtUnits(after)} mUSDC`);
  return { agentKey: agentKey! };
}

export async function registerDemoMandate(
  ctx: Ctx,
  agentKey: Hex,
  log: RunLog,
): Promise<SignedMandate> {
  const { env } = ctx;
  narrate.step("Register the demo mandate: Supplier A + Supplier B, 250 per payment, 500 total, 24 h");
  const userKeys = await loadKeyFile(env.userKeysFile);
  const now = await ctx.user.getChainTime();
  const mandate = await signMandate(
    buildMandate({
      userKey: userKeys.dsa.publicKey,
      agentKey: { alg: "ML-DSA-87", bytes: fromHexBytes(agentKey) },
      asset: env.asset,
      recipients: [env.supplierA, env.supplierB],
      perTxCap: units(250),
      totalCap: units(500),
      validFrom: now - 60n,
      expiresAt: now + 86_400n,
    }),
    userKeys.dsa.secretKey,
    { chainId: env.chainId, settlementAddress: env.settlement },
  );
  narrate.info(`ML-DSA-87 signed by the user (${userKeys.dsa.publicKey.bytes.length}-byte key)`);
  const tx = await ctx.user.registerMandate(mandate);
  await tx.wait();
  log.tx("Mandate registered (approve + deposit 500)", tx.hash);
  log.fact("mandateId", mandate.id);
  narrate.ok(`Mandate ${short(mandate.id, 8)} registered · ${txLink(env, tx.hash)}`);
  return mandate;
}

export function sealTaskToAgent(ctx: Ctx, text: string): { envelope: Hex; taskRef: Hex } {
  const { env } = ctx;
  const args = env.agentAddress
    ? ["task", "seal", "--to", env.agentAddress]
    : ["task", "seal", "--to-keys", env.agentKeysFile];
  try {
    return kage(args, { text }, env) as { envelope: Hex; taskRef: Hex };
  } catch (err) {
    if (!env.agentAddress) throw err;
    narrate.warn(`Agent KEM key not found in the QoreChain registry; sealing to the agent's key file instead`);
    return kage(["task", "seal", "--to-keys", env.agentKeysFile], { text }, env) as { envelope: Hex; taskRef: Hex };
  }
}
