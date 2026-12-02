/**
 * After `forge script script/Deploy.s.sol --broadcast` (and DemoSeed) on Diana: wires the
 * deployment into the repo. Every value comes from files the deploy wrote or from the
 * chain; nothing is invented.
 *
 *   - contracts/deployments/diana.json gains deploy tx hashes (from broadcast/run-latest.json)
 *   - .env: KAGE_SETTLEMENT_ADDRESS, KAGE_DEPLOY_BLOCK (only if unset / placeholder)
 *   - frontend/.env.local: NEXT_PUBLIC_* for live mode (only if unset)
 *   - ABI synced into packages/kage-sdk/src/abi (scripts/sync-abi.mjs)
 *   - DEPLOYMENTS.md regenerated (keeps its "Recorded runs" section)
 */
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { createPublicClient, formatEther, getAddress, http, type Address, type Hex } from "viem";
import { KageSettlementAbi, MockUsdcAbi } from "@kage/sdk";

const ROOT = resolve(import.meta.dirname, "..");
const RPC = "https://evm-testnet.qore.host";
const EXPLORER = "https://explore.qore.network";
const tx = (h: string) => `[${h.slice(0, 10)}…${h.slice(-6)}](${EXPLORER}/tx/${h.startsWith("0x") ? h : h})`;
const addr = (a: string) => `[\`${a}\`](${EXPLORER}/address/${a})`;
const read = <T>(p: string) => JSON.parse(readFileSync(resolve(ROOT, p), "utf8")) as T;

interface Deployment { chainId: number; blockNumber: number; verifier: Address; mockUsdc: Address; kageSettlement: Address; deployTxs?: Record<string, Hex> }
interface Broadcast { transactions: Array<{ hash: Hex; contractName?: string; contractAddress?: Address; transactionType: string; function?: string; arguments?: string[] }>; receipts: Array<{ transactionHash: Hex; blockNumber: Hex; gasUsed: Hex; status: Hex }> }

function ignored(path: string): boolean {
  try {
    execFileSync("git", ["check-ignore", "-q", path], { cwd: ROOT });
    return true;
  } catch {
    return false;
  }
}

/** Sets KEY=value in an env file only when the key is missing or a placeholder. Returns the keys added. */
function fill(file: string, values: Record<string, string>): string[] {
  const path = resolve(ROOT, file);
  let text = existsSync(path) ? readFileSync(path, "utf8") : "";
  const added: string[] = [];
  for (const [k, v] of Object.entries(values)) {
    const re = new RegExp(`^${k}=(.*)$`, "m");
    const m = text.match(re);
    const cur = m?.[1]?.replace(/^"|"$/g, "");
    if (m && cur && !/^0x0{40}$/.test(cur) && cur !== "0" && cur !== "mock") continue;
    const line = `${k}=${/\s/.test(v) ? `"${v}"` : v}`;
    text = m ? text.replace(re, line) : `${text.replace(/\n*$/, "\n")}${line}\n`;
    added.push(k);
  }
  writeFileSync(path, text, { mode: 0o600 });
  return added;
}

async function main(): Promise<void> {
  for (const f of [".env", "frontend/.env.local"]) if (!ignored(f)) throw new Error(`${f} must be git-ignored before writing`);
  const dep = read<Deployment>("contracts/deployments/diana.json");
  // WIRE_RPC_URL: read-only transport override (e.g. a local proxy when DNS is broken);
  // the public RPC above is still what gets written into the files.
  const pub = createPublicClient({ transport: http(process.env.WIRE_RPC_URL || RPC) });

  // Deploy txs from Foundry's broadcast log (public).
  const deployRun = read<Broadcast>("contracts/broadcast/Deploy.s.sol/9800/run-latest.json");
  const deployTxs: Record<string, Hex> = {};
  for (const t of deployRun.transactions) if (t.contractName && t.contractAddress) deployTxs[t.contractName] = t.hash;
  for (const [name, a] of [["KageSettlement", dep.kageSettlement], ["QorePqVerifier", dep.verifier], ["MockUSDC", dep.mockUsdc]] as const) {
    const code = await pub.getCode({ address: a });
    if (!code || code === "0x") throw new Error(`${name} has no code at ${a}`);
  }
  const settlementTx = deployTxs.KageSettlement!;
  const settlementReceipt = await pub.getTransactionReceipt({ hash: settlementTx });
  writeFileSync(resolve(ROOT, "contracts/deployments/diana.json"), JSON.stringify({ ...dep, deployTxs }, null, 2) + "\n");

  const seedRun = existsSync(resolve(ROOT, "contracts/broadcast/DemoSeed.s.sol/9800/run-latest.json"))
    ? read<Broadcast>("contracts/broadcast/DemoSeed.s.sol/9800/run-latest.json")
    : null;

  const env = Object.fromEntries(readFileSync(resolve(ROOT, ".env"), "utf8").split("\n").map((l) => l.match(/^([A-Z0-9_]+)=(.*)$/)).filter(Boolean).map((m) => [m![1]!, m![2]!.replace(/^"|"$/g, "")]));
  const addedEnv = fill(".env", { KAGE_SETTLEMENT_ADDRESS: dep.kageSettlement, KAGE_DEPLOY_BLOCK: String(dep.blockNumber) });
  const addedFe = fill("frontend/.env.local", {
    NEXT_PUBLIC_KAGE_MODE: "live",
    NEXT_PUBLIC_CHAIN_ID: "9800",
    NEXT_PUBLIC_EVM_RPC: RPC,
    NEXT_PUBLIC_SETTLEMENT_ADDRESS: dep.kageSettlement,
    NEXT_PUBLIC_MOCK_USDC_ADDRESS: dep.mockUsdc,
    NEXT_PUBLIC_DEPLOY_BLOCK: String(dep.blockNumber),
    NEXT_PUBLIC_EXPLORER_URL: EXPLORER,
    NEXT_PUBLIC_OPERATOR_URL: "http://localhost:8787",
    NEXT_PUBLIC_WATCHTOWER_URL: "http://localhost:8788",
    NEXT_PUBLIC_AGENT_URL: "http://localhost:8789",
    NEXT_PUBLIC_AGENT_ADDRESS: env.AGENT_ADDRESS ?? "",
    NEXT_PUBLIC_RECIPIENT_LABELS: "0xa11ce00000000000000000000000000000000001=Supplier A,0xb0b0000000000000000000000000000000000002=Supplier B",
  });
  execFileSync(process.execPath, [resolve(ROOT, "scripts/sync-abi.mjs")], { cwd: ROOT, stdio: "inherit" });

  // Settings and balances, read from chain.
  const rd = <T>(fn: string, args: unknown[] = []) => pub.readContract({ address: dep.kageSettlement, abi: KageSettlementAbi, functionName: fn as never, args: args as never }) as Promise<T>;
  const [window, claim, minBond] = await Promise.all([rd<bigint>("challengeWindow"), rd<bigint>("claimPeriod"), rd<bigint>("minBond")]);
  const setup = read<{ roles: Record<string, { cosmos: string; evm: string; registerMlDsa87: string; registerMlKem1024: string; openEvmWindow: string; windowUntilBlock: number }> }>("contracts/deployments/diana-setup.json");
  const wallets = read<{ qorex: Record<string, { label: string; address: string }> }>("config/wallets.json");
  const { qorToEvm } = await import("@qorechain/sdk");
  const usdc = async (a: Address) => pub.readContract({ address: dep.mockUsdc, abi: MockUsdcAbi, functionName: "balanceOf", args: [a] });

  const roleRows: string[] = [];
  for (const [role, r] of Object.entries(setup.roles)) {
    const [q, u] = await Promise.all([pub.getBalance({ address: r.evm as Address }), usdc(r.evm as Address)]);
    roleRows.push(`| ${role} | \`${r.cosmos}\` | ${addr(r.evm)} | ${Number(formatEther(q)).toFixed(2)} | ${Number(u) / 1e6} |`);
  }
  const purpose: Record<string, string> = {
    main: "Reserve (~50 test QOR). Never used by scripts.",
    funder: "Paid the script accounts (40 test QOR). Never used by scripts.",
    dashboardUser: "Connected to the live dashboard; receives 1,000 mUSDC from DemoSeed.",
  };
  const qorexRows: string[] = [];
  for (const [k, w] of Object.entries(wallets.qorex)) {
    const evm = getAddress(qorToEvm(w.address));
    qorexRows.push(`| ${k} (${w.label}) | \`${w.address}\` | ${addr(evm)} | ${purpose[k] ?? ""} |`);
  }
  const setupTxRows = Object.entries(setup.roles).flatMap(([role, r]) => [
    `| ${role} | Register ML-DSA-87 key (MsgRegisterPQCKeyV2, classical) | ${tx(r.registerMlDsa87)} |`,
    `| ${role} | Register ML-KEM-1024 key (MsgRegisterKEMKey, hybrid) | ${tx(r.registerMlKem1024)} |`,
    `| ${role} | Open EVM window until block ${r.windowUntilBlock} (MsgOpenEVMWindow, hybrid) | ${tx(r.openEvmWindow)} |`,
  ]);
  const deployRows = deployRun.transactions.map((t) => `| Deploy.s.sol | ${t.contractName ? `create ${t.contractName}` : `${t.function ?? "call"}`} | ${tx(t.hash)} |`);
  const seedRows = (seedRun?.transactions ?? []).map((t) => `| DemoSeed.s.sol | ${t.function ?? "call"}${t.arguments ? ` (${t.arguments[0]})` : ""} | ${tx(t.hash)} |`);

  const path = resolve(ROOT, "DEPLOYMENTS.md");
  const old = existsSync(path) ? readFileSync(path, "utf8") : "";
  const recorded = old.includes("## Recorded runs") ? old.slice(old.indexOf("## Recorded runs")) : "## Recorded runs\n\nEach `npm run demo:honest`, `demo:attack` and `demo:attacks` on Diana appends a section here (from `cli/src/lib/runlog.ts`) and writes the full log to `cli/runs/`.\n";
  const md = `# Deployments

## Network

| | |
|---|---|
| Network | QoreChain Diana testnet |
| EVM chain id | 9800 |
| Cosmos chain id | \`qorechain-diana\` |
| EVM RPC | \`${RPC}\` |
| REST | \`https://api-testnet.qore.host\` |
| Explorer | <${EXPLORER}> |
| Challenge window | ${window} s · claim period ${claim} s · minimum bond ${formatEther(minBond)} QOR (read from chain) |

## Contracts

Deployed by \`forge script script/Deploy.s.sol --rpc-url ${RPC} --broadcast\` from the deployer account; recorded in [contracts/deployments/diana.json](contracts/deployments/diana.json).

| Contract | Address | Deploy tx | Block |
|---|---|---|---|
| KageSettlement | ${addr(dep.kageSettlement)} | ${tx(settlementTx)} | ${settlementReceipt.blockNumber} |
| QorePqVerifier (calls the ML-DSA-87 \`pqcVerify\` precompile \`0x…0a01\`) | ${addr(dep.verifier)} | ${deployTxs.QorePqVerifier ? tx(deployTxs.QorePqVerifier) : "—"} | |
| MockUSDC (6 decimals, public mint) | ${addr(dep.mockUsdc)} | ${deployTxs.MockUSDC ? tx(deployTxs.MockUSDC) : "—"} | |

## Script accounts

Each from \`kage keygen\` (one BIP-39 mnemonic → secp256k1 on m/44'/60'/0'/0/0 plus the account's ML-DSA-87 key and an ML-KEM-1024 key), stored in \`.keys/\` (git-ignored, mode 600). Testnet keys only. Never reuse these accounts on mainnet.

| Role | qor1 | 0x | QOR | mUSDC |
|---|---|---|---|---|
${roleRows.join("\n")}

## QoreX wallet (public addresses; never used by scripts)

| Account | qor1 | 0x | Purpose |
|---|---|---|---|
${qorexRows.join("\n")}

## Setup transactions

| Account / script | Step | Transaction |
|---|---|---|
${[...setupTxRows, ...deployRows, ...seedRows].join("\n")}

The operator bonds itself (\`bondOperator\`, 20 QOR, with its own ML-DSA-87 key) when it starts with \`AUTO_BOND=1\`; that bond tx is recorded with the first demo run.

${recorded}`;
  writeFileSync(path, md);

  process.stdout.write(`diana.json: deployTxs ${Object.keys(deployTxs).join(", ")}\n`);
  process.stdout.write(`.env filled: ${addedEnv.join(", ") || "(nothing)"}\n`);
  process.stdout.write(`frontend/.env.local filled: ${addedFe.join(", ") || "(nothing)"}\n`);
  process.stdout.write(`DEPLOYMENTS.md written (${setupTxRows.length + deployRows.length + seedRows.length} txs)\n`);
}

main().catch((err) => {
  process.stderr.write(`${err instanceof Error ? err.message : String(err)}\n`);
  process.exitCode = 1;
});
