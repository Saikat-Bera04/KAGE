import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { keccak256, toBytes } from "viem";
import { privateKeyToAccount } from "viem/accounts";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  buildBatch,
  buildMandate,
  createKageClient,
  encodeBatchAad,
  encodeBatchPayload,
  generateKeys,
  nextLeaf,
  sealFor,
  setPqMode,
  signBatch,
  signLeaf,
  signMandate,
  toHexBytes,
  ZERO_BYTES32,
  ciphertextHash,
  type Address,
  type KeyBundle,
} from "@kage/sdk";
import { saveKeyFile } from "@kage/sdk/node";
import { LocalKageChain } from "../../operator/test/local-chain.js";
import type { WatchtowerConfig } from "../src/config.js";
import { startWatchtower, type RunningWatchtower } from "../src/index.js";

const USER_PK =
  "0xac0974bec39a17e36ba4a6b4d238ff944bacb478cbed5efcae784d7bf4f2ff80" as const;
const OP_PK =
  "0x59c6995e998f97a5a0044966f0945389dc9e86dae88c7a8412f4603b6b78690d" as const;
const WT_PK =
  "0x5de4111afa1a4b94908f83103eb1f1706367c2e68ca870fc3fb9a804cdab365a" as const;

const ASSET: Address = "0x1111111111111111111111111111111111111111";
const RECIP_A: Address = "0xA11ce00000000000000000000000000000000001";
const ATTACKER: Address = "0xA77ac40000000000000000000000000000000001";

describe("watchtower local e2e: decrypt, challenge, finalize, alerts", () => {
  let chain: LocalKageChain;
  let tmpDir: string;
  let watchtower: RunningWatchtower;
  let userKeys: KeyBundle;
  let agentKeys: KeyBundle;
  let opKeys: KeyBundle;
  let wtKeys: KeyBundle;

  beforeAll(async () => {
    setPqMode("mock");
    chain = new LocalKageChain();
    const rpcUrl = await chain.start();
    tmpDir = mkdtempSync(join(tmpdir(), "kage-wt-e2e-"));

    userKeys = await generateKeys();
    agentKeys = await generateKeys();
    opKeys = await generateKeys();
    wtKeys = await generateKeys();

    const wtKeysPath = await saveKeyFile(join(tmpDir, "wt.json"), wtKeys, {
      force: true,
    });
    const opAddr = privateKeyToAccount(OP_PK).address;
    const wtAddr = privateKeyToAccount(WT_PK).address;
    chain.setBalance(opAddr, 100n * 10n ** 18n);
    chain.setBalance(wtAddr, 10n * 10n ** 18n);

    const wtConfig: WatchtowerConfig = {
      rpcUrl,
      restUrl: "http://127.0.0.1:0",
      chainId: 9800,
      settlementAddress: chain.settlementAddress,
      deployBlock: 0n,
      keysFile: wtKeysPath,
      privateKey: WT_PK,
      pqMode: "mock",
      port: 0,
      corsOrigin: "*",
      pollMs: 60_000,
      finalize: true,
      dataDir: join(tmpDir, "wt-data"),
      logFormat: "json",
    };
    watchtower = await startWatchtower({ config: wtConfig });
  });

  afterAll(async () => {
    if (watchtower) await watchtower.stop();
    if (chain) await chain.stop();
    if (tmpDir) rmSync(tmpDir, { recursive: true, force: true });
  });

  it("challenges V2 batch and finalizes clean batch after window", async () => {
    const userClient = createKageClient({
      rpcUrl: chain.rpcUrl,
      chainId: 9800,
      settlementAddress: chain.settlementAddress,
      account: privateKeyToAccount(USER_PK),
    });
    const opClient = createKageClient({
      rpcUrl: chain.rpcUrl,
      chainId: 9800,
      settlementAddress: chain.settlementAddress,
      account: privateKeyToAccount(OP_PK),
    });

    await (await opClient.bondOperator(20n * 10n ** 18n)).wait();
    const mandate = await signMandate(
      buildMandate({
        userKey: userKeys.dsa.publicKey,
        agentKey: agentKeys.dsa.publicKey,
        asset: ASSET,
        recipients: [RECIP_A],
        perTxCap: 100n,
        totalCap: 500n,
        validFrom: chain.nowSeconds - 60n,
        expiresAt: chain.nowSeconds + 86_400n,
      }),
      userKeys.dsa.secretKey,
    );
    await (await userClient.registerMandate(mandate)).wait();

    // Batch 1: clean
    const l1 = await signLeaf(
      nextLeaf(null, mandate, {
        recipient: RECIP_A,
        amount: 50n,
        taskRef: keccak256(toBytes("wt-t1")),
      }),
      agentKeys.dsa.secretKey,
    );
    const p1 = encodeBatchPayload({
      batchNo: 1n,
      leaves: [l1],
      agentKeys: { [mandate.id]: toHexBytes(agentKeys.dsa.publicKey.bytes) },
    });
    const env1 = await sealFor(
      [opKeys.kem.publicKey, wtKeys.kem.publicKey],
      p1,
      encodeBatchAad(1n, ZERO_BYTES32),
    );
    const h1 = buildBatch({
      batchNo: 1n,
      prevHeaderHash: ZERO_BYTES32,
      leaves: [l1],
      ciphertextHash: ciphertextHash(env1),
      submittedAt: chain.nowSeconds,
    });
    const b1 = await signBatch(h1, [l1], opKeys.dsa.secretKey);
    await (
      await opClient.submitBatch(b1, {
        operatorKey: opKeys.dsa.publicKey,
        ciphertext: env1.bytes,
      })
    ).wait();

    await watchtower.tick();
    chain.advanceTime(35n);
    await watchtower.tick();
    expect((await userClient.getBatch(1n)).finalized).toBe(true);

    // Batch 2: V2 violation
    const l2 = await signLeaf(
      nextLeaf(l1, mandate, {
        recipient: ATTACKER,
        amount: 30n,
        taskRef: keccak256(toBytes("wt-t2")),
      }),
      agentKeys.dsa.secretKey,
    );
    const p2 = encodeBatchPayload({
      batchNo: 2n,
      leaves: [l2],
      agentKeys: { [mandate.id]: toHexBytes(agentKeys.dsa.publicKey.bytes) },
    });
    const env2 = await sealFor(
      [opKeys.kem.publicKey, wtKeys.kem.publicKey],
      p2,
      encodeBatchAad(2n, b1.headerHash),
    );
    const h2 = buildBatch({
      batchNo: 2n,
      prevHeaderHash: b1.headerHash,
      leaves: [l2],
      ciphertextHash: ciphertextHash(env2),
      submittedAt: chain.nowSeconds,
    });
    const b2 = await signBatch(h2, [l2], opKeys.dsa.secretKey);
    await (
      await opClient.submitBatch(b2, {
        operatorKey: opKeys.dsa.publicKey,
        ciphertext: env2.bytes,
      })
    ).wait();

    await watchtower.tick();
    expect((await userClient.getBatch(2n)).challenged).toBe(true);

    const health = await (
      await fetch(`http://127.0.0.1:${watchtower.port}/health`)
    ).json();
    expect(health.ok).toBe(true);
    expect(health.batchesSeen).toBe(2);
    expect(health.member).toBe(true);
  }, 20_000);
});
