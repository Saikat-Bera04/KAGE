import { spawn, type ChildProcess } from "node:child_process";
import { readFileSync } from "node:fs";
import { createServer } from "node:net";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import {
  createPublicClient,
  createWalletClient,
  http,
  type Abi,
  type Address,
  type Hex,
  type PublicClient,
} from "viem";
import { privateKeyToAccount } from "viem/accounts";
import { MockUsdcAbi } from "@kage/sdk";

/**
 * Real-contract local chain for tests and `--network local` demos: starts Anvil
 * (chain id 9800, so signing domains match Diana's) and deploys the compiled
 * MockPqVerifier, MockUSDC and KageSettlement from contracts/out.
 *
 * MockPqVerifier checks `sig[0:32] == keccak256(abi.encode(keccak256(pubKey), digest))`,
 * which is exactly what `@kage/sdk` produces with PQ_MODE=mock.
 */

const here = dirname(fileURLToPath(import.meta.url));
const CONTRACTS_OUT = resolve(here, "../../contracts/out");

/** Anvil's well-known dev keys (mnemonic "test test ... junk"). Local use only. */
export const ANVIL_KEYS = {
  user: "0xac0974bec39a17e36ba4a6b4d238ff944bacb478cbed5efcae784d7bf4f2ff80",
  operator: "0x59c6995e998f97a5a0044966f0945389dc9e86dae88c7a8412f4603b6b78690d",
  watchtower: "0x5de4111afa1a4b94908f83103eb1f1706367c2e68ca870fc3fb9a804cdab365a",
  agent: "0x7c852118294e51e653712a81e05800f419141751be58f605c371e15141b007a6",
  deployer: "0x2a871d0798f97d79848a013d4936a73bf4cc922c825d33c1cf7073dff6d409c6",
} as const satisfies Record<string, Hex>;

function artifact(name: string): { abi: Abi; bytecode: Hex } {
  const path = resolve(CONTRACTS_OUT, `${name}.sol`, `${name}.json`);
  let raw: { abi: Abi; bytecode: { object: Hex } };
  try {
    raw = JSON.parse(readFileSync(path, "utf8"));
  } catch {
    throw new Error(`Missing ${path}. Run \`forge build\` in contracts/ first.`);
  }
  return { abi: raw.abi, bytecode: raw.bytecode.object };
}

async function freePort(): Promise<number> {
  return new Promise((resolvePort, reject) => {
    const srv = createServer();
    srv.once("error", reject);
    srv.listen(0, "127.0.0.1", () => {
      const addr = srv.address();
      const port = typeof addr === "object" && addr ? addr.port : 0;
      srv.close(() => resolvePort(port));
    });
  });
}

export interface AnvilDeployment {
  rpcUrl: string;
  chainId: number;
  settlement: Address;
  mockUsdc: Address;
  verifier: Address;
  deployBlock: bigint;
}

export class AnvilKageChain {
  rpcUrl = "";
  settlementAddress: Address = "0x0000000000000000000000000000000000000000";
  usdcAddress: Address = "0x0000000000000000000000000000000000000000";
  verifierAddress: Address = "0x0000000000000000000000000000000000000000";
  deployBlock = 0n;
  private proc: ChildProcess | null = null;
  private pub: PublicClient | null = null;

  constructor(
    private readonly opts: {
      challengeWindow?: bigint;
      claimPeriod?: bigint;
      port?: number;
      /** Mine a block every N seconds (like a real chain); default: automine only. */
      blockTime?: number;
    } = {},
  ) {}

  get publicClient(): PublicClient {
    if (!this.pub) throw new Error("AnvilKageChain not started");
    return this.pub;
  }

  async start(): Promise<string> {
    const port = this.opts.port ?? (await freePort());
    this.rpcUrl = `http://127.0.0.1:${port}`;
    this.proc = spawn(
      "anvil",
      [
        "--port",
        String(port),
        "--chain-id",
        "9800",
        "--silent",
        "--code-size-limit",
        "100000",
        ...(this.opts.blockTime ? ["--block-time", String(this.opts.blockTime)] : []),
      ],
      { stdio: ["ignore", "ignore", "pipe"] },
    );
    let stderr = "";
    this.proc.stderr?.on("data", (d) => (stderr += String(d)));
    this.proc.on("error", (err) => {
      stderr += `\n${err.message}`;
    });

    this.pub = createPublicClient({ transport: http(this.rpcUrl) });
    const deadline = Date.now() + 15_000;
    for (;;) {
      try {
        await this.pub.getChainId();
        break;
      } catch {
        if (Date.now() > deadline || this.proc.exitCode !== null) {
          throw new Error(
            `anvil did not start on ${this.rpcUrl}. Is Foundry installed? ${stderr.trim()}`,
          );
        }
        await new Promise((r) => setTimeout(r, 150));
      }
    }
    await this.deploy();
    return this.rpcUrl;
  }

  private async deploy(): Promise<void> {
    const account = privateKeyToAccount(ANVIL_KEYS.deployer);
    const wallet = createWalletClient({ account, transport: http(this.rpcUrl) });
    const chain = { id: 9800, name: "anvil-9800", nativeCurrency: { name: "QOR", symbol: "QOR", decimals: 18 }, rpcUrls: { default: { http: [this.rpcUrl] } } } as const;

    const deployOne = async (name: string, args: unknown[] = []): Promise<Address> => {
      const { abi, bytecode } = artifact(name);
      const hash = await wallet.deployContract({ abi, bytecode, args, chain, account });
      const receipt = await this.publicClient.waitForTransactionReceipt({ hash });
      if (!receipt.contractAddress) throw new Error(`Deploying ${name} failed`);
      return receipt.contractAddress;
    };

    this.deployBlock = await this.publicClient.getBlockNumber({ cacheTime: 0 });
    this.verifierAddress = await deployOne("MockPqVerifier");
    this.usdcAddress = await deployOne("MockUSDC");
    this.settlementAddress = await deployOne("KageSettlement", [
      this.verifierAddress,
      this.opts.challengeWindow ?? 30n,
      this.opts.claimPeriod ?? 600n,
      20n * 10n ** 18n,
    ]);
  }

  deployment(): AnvilDeployment {
    return {
      rpcUrl: this.rpcUrl,
      chainId: 9800,
      settlement: this.settlementAddress,
      mockUsdc: this.usdcAddress,
      verifier: this.verifierAddress,
      deployBlock: this.deployBlock,
    };
  }

  /** Same signing domain the contract computes: (block.chainid, address(this)). */
  domain(): { chainId: number; settlementAddress: Address } {
    return { chainId: 9800, settlementAddress: this.settlementAddress };
  }

  async now(): Promise<bigint> {
    const block = await this.publicClient.getBlock({ blockTag: "latest" });
    return block.timestamp;
  }

  async advanceTime(seconds: bigint): Promise<void> {
    await this.publicClient.request({
      method: "evm_increaseTime" as never,
      params: [Number(seconds)] as never,
    });
    await this.publicClient.request({ method: "evm_mine" as never, params: [] as never });
  }

  async setBalance(address: Address, wei: bigint): Promise<void> {
    await this.publicClient.request({
      method: "anvil_setBalance" as never,
      params: [address, `0x${wei.toString(16)}`] as never,
    });
  }

  async nativeBalance(address: Address): Promise<bigint> {
    return this.publicClient.getBalance({ address });
  }

  async tokenBalance(address: Address): Promise<bigint> {
    return this.publicClient.readContract({
      address: this.usdcAddress,
      abi: MockUsdcAbi,
      functionName: "balanceOf",
      args: [address],
    });
  }

  async stop(): Promise<void> {
    if (!this.proc) return;
    const proc = this.proc;
    this.proc = null;
    await new Promise<void>((resolveStop) => {
      proc.once("exit", () => resolveStop());
      proc.kill("SIGTERM");
      setTimeout(() => resolveStop(), 2000);
    });
  }
}
