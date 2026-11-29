import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { keccak256, toBytes } from "viem";
import { privateKeyToAccount } from "viem/accounts";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  buildMandate,
  createKageClient,
  encodeSignedLeafJson,
  generateKeys,
  nextLeaf,
  parseBigIntField,
  setPqMode,
  signLeaf,
  signMandate,
  toHexBytes,
  verifyReceipt,
  type Address,
  type KeyBundle,
  type Receipt,
} from "@kage/sdk";
import { saveKeyFile } from "@kage/sdk/node";
import type { OperatorConfig } from "../src/config.js";
import { startOperator, type RunningOperator } from "../src/index.js";
import type { WatchtowerConfig } from "../../watchtower/src/config.js";
import {
  startWatchtower,
  type RunningWatchtower,
} from "../../watchtower/src/index.js";
import { LocalKageChain } from "./local-chain.js";

const USER_PK =
  "0xac0974bec39a17e36ba4a6b4d238ff944bacb478cbed5efcae784d7bf4f2ff80" as const;
const OP_PK =
  "0x59c6995e998f97a5a0044966f0945389dc9e86dae88c7a8412f4603b6b78690d" as const;
const WT_PK =
  "0x5de4111afa1a4b94908f83103eb1f1706367c2e68ca870fc3fb9a804cdab365a" as const;

const ASSET: Address = "0x1111111111111111111111111111111111111111";
const SUPPLIER_A: Address = "0xA11ce00000000000000000000000000000000001";
const SUPPLIER_B: Address = "0xB0b0000000000000000000000000000000000002";
const ATTACKER: Address = "0xA77ac40000000000000000000000000000000001";

describe("local e2e: operator + watchtower", () => {
  let chain: LocalKageChain;
  let rpcUrl: string;
  let tmpDir: string;
  let operator: RunningOperator;
  let watchtower: RunningWatchtower;
  let userKeys: KeyBundle;
  let agentKeys: KeyBundle;
  let opKeys: KeyBundle;
  let wtKeys: KeyBundle;
  let userClient: ReturnType<typeof createKageClient>;

  beforeAll(async () => {
    setPqMode("mock");
    chain = new LocalKageChain();
    rpcUrl = await chain.start();
    tmpDir = mkdtempSync(join(tmpdir(), "kage-e2e-"));

    userKeys = await generateKeys();
    agentKeys = await generateKeys();
    opKeys = await generateKeys();
    wtKeys = await generateKeys();

    const opKeysPath = await saveKeyFile(join(tmpDir, "op.json"), opKeys, {
      force: true,
    });
    const wtKeysPath = await saveKeyFile(join(tmpDir, "wt.json"), wtKeys, {
      force: true,
    });

    const opAddr = privateKeyToAccount(OP_PK).address;
    const wtAddr = privateKeyToAccount(WT_PK).address;
    const userAddr = privateKeyToAccount(USER_PK).address;

    chain.setBalance(opAddr, 100n * 10n ** 18n);
    chain.setBalance(wtAddr, 10n * 10n ** 18n);
    chain.setBalance(userAddr, 100n * 10n ** 18n);

    // Bond operator with 20 QOR
    const opChainClient = createKageClient({
      rpcUrl,
      chainId: 9800,
      settlementAddress: chain.settlementAddress,
      account: privateKeyToAccount(OP_PK),
    });
    await (await opChainClient.bondOperator(20n * 10n ** 18n)).wait();

    userClient = createKageClient({
      rpcUrl,
      chainId: 9800,
      settlementAddress: chain.settlementAddress,
      account: privateKeyToAccount(USER_PK),
    });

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

    const opConfig: OperatorConfig = {
      rpcUrl,
      restUrl: "http://127.0.0.1:0",
      chainId: 9800,
      settlementAddress: chain.settlementAddress,
      deployBlock: 0n,
      keysFile: opKeysPath,
      privateKey: OP_PK,
      watchtowerAddress: wtAddr,
      pqMode: "mock",
      port: 0,
      corsOrigin: "*",
      apiToken: "e2e-token",
      batchIntervalMs: 10,
      batchMaxLeaves: 8,
      maxPayloadBytes: 24_000,
      demoMode: true,
      receiptsDir: join(tmpDir, "receipts"),
      dataDir: join(tmpDir, "op-data"),
      logFormat: "json",
    };
    const extraKem = new Map([[wtAddr.toLowerCase(), wtKeys.kem.publicKey]]);
    operator = await startOperator({ config: opConfig, extraKemKeys: extraKem });
  });

  afterAll(async () => {
    if (operator) await operator.stop();
    if (watchtower) await watchtower.stop();
    if (chain) await chain.stop();
    if (tmpDir) rmSync(tmpDir, { recursive: true, force: true });
  });

  it("runs honest settlement -> 7/7 receipt, V2 attack -> slash, and V5 replay", async () => {
    const baseUrl = `http://127.0.0.1:${operator.port}`;
    const wtUrl = `http://127.0.0.1:${watchtower.port}`;
    const agentKeyHex = toHexBytes(agentKeys.dsa.publicKey.bytes);

    // 1. Register demo mandate
    const mandate = await signMandate(
      buildMandate({
        userKey: userKeys.dsa.publicKey,
        agentKey: agentKeys.dsa.publicKey,
        asset: ASSET,
        recipients: [SUPPLIER_A, SUPPLIER_B],
        perTxCap: 250n,
        totalCap: 500n,
        validFrom: chain.nowSeconds - 60n,
        expiresAt: chain.nowSeconds + 86_400n,
      }),
      userKeys.dsa.secretKey,
    );
    await (await userClient.registerMandate(mandate)).wait();

    // 1. Honest run: post Supplier A 180 and Supplier B 220
    const task1Ref = keccak256(toBytes("honest-november-task"));
    const l1 = await signLeaf(
      nextLeaf(null, mandate, {
        recipient: SUPPLIER_A,
        amount: 180n,
        taskRef: task1Ref,
      }),
      agentKeys.dsa.secretKey,
    );
    const l2 = await signLeaf(
      nextLeaf(l1, mandate, {
        recipient: SUPPLIER_B,
        amount: 220n,
        taskRef: task1Ref,
      }),
      agentKeys.dsa.secretKey,
    );

    for (const leaf of [l1, l2]) {
      const res = await fetch(`${baseUrl}/v1/actions`, {
        method: "POST",
        headers: {
          authorization: "Bearer e2e-token",
          "content-type": "application/json",
        },
        body: JSON.stringify({
          leaf: encodeSignedLeafJson(leaf),
          agentKey: agentKeyHex,
        }),
      });
      expect(res.status).toBe(202);
    }

    await new Promise((r) => setTimeout(r, 25));
    await operator.tickBatcher();
    await watchtower.tick();

    const batch1 = await userClient.getBatch(1n);
    expect(batch1.batchNo).toBe(1n);
    expect(batch1.challenged).toBe(false);

    // Advance chain past 30s challenge window
    chain.advanceTime(35n);
    await watchtower.tick();
    await operator.pollEvents();

    const batch1Final = await userClient.getBatch(1n);
    expect(batch1Final.finalized).toBe(true);
    expect(chain.getRecipientPayout(SUPPLIER_A)).toBe(180n);
    expect(chain.getRecipientPayout(SUPPLIER_B)).toBe(220n);

    // Verify receipt passes 7/7
    const receiptRes = await fetch(`${baseUrl}/v1/receipts/${task1Ref}`);
    expect(receiptRes.status).toBe(200);
    const rawReceipt = (await receiptRes.json()) as Receipt & { batchNo: string };
    const verified = await verifyReceipt(
      { ...rawReceipt, batchNo: parseBigIntField(rawReceipt.batchNo) },
      userClient,
      { nowSeconds: chain.nowSeconds },
    );
    expect(verified.checks.every((c) => c.ok === true)).toBe(true);

    // 2. Attack run: V2 unapproved recipient 0xA77ac4...
    const attackLeaf = await signLeaf(
      nextLeaf(l2, mandate, {
        recipient: ATTACKER,
        amount: 90n,
        taskRef: keccak256(toBytes("attack-task")),
      }),
      agentKeys.dsa.secretKey,
    );
    const intakeReject = await fetch(`${baseUrl}/v1/actions`, {
      method: "POST",
      headers: {
        authorization: "Bearer e2e-token",
        "content-type": "application/json",
      },
      body: JSON.stringify({
        leaf: encodeSignedLeafJson(attackLeaf),
        agentKey: agentKeyHex,
      }),
    });
    expect(intakeReject.status).toBe(422);
    const rejectJson = (await intakeReject.json()) as { error: { code: string } };
    expect(rejectJson.error.code).toBe("V2");

    // Enable evil include-unchecked and cut batch #2
    const evilRes = await fetch(`${baseUrl}/v1/demo/include-unchecked`, {
      method: "POST",
      headers: {
        authorization: "Bearer e2e-token",
        "content-type": "application/json",
      },
      body: "{}",
    });
    expect(evilRes.status).toBe(200);

    const wtBefore = await chain.dispatch("eth_getBalance", [
      watchtower.address,
    ]);
    const userBefore = await chain.dispatch("eth_getBalance", [
      privateKeyToAccount(USER_PK).address,
    ]);

    await new Promise((r) => setTimeout(r, 25));
    await operator.tickBatcher();
    await watchtower.tick();
    await operator.pollEvents();

    const batch2 = await userClient.getBatch(2n);
    expect(batch2.challenged).toBe(true);
    expect(operator.store.state.stopped).toBe(true);
    expect(chain.getRecipientPayout(ATTACKER)).toBe(0n);

    // Bond split 10 QOR to watchtower, 10 QOR to user
    const wtAfter = await chain.dispatch("eth_getBalance", [
      watchtower.address,
    ]);
    const userAfter = await chain.dispatch("eth_getBalance", [
      privateKeyToAccount(USER_PK).address,
    ]);
    expect(BigInt(wtAfter as string) - BigInt(wtBefore as string)).toBe(
      10n * 10n ** 18n,
    );
    expect(BigInt(userAfter as string) - BigInt(userBefore as string)).toBe(
      10n * 10n ** 18n,
    );

    const alertsRes = await fetch(`${wtUrl}/v1/alerts`);
    const alertsJson = (await alertsRes.json()) as {
      alerts: Array<{ kind: string; violation?: string }>;
    };
    expect(
      alertsJson.alerts.some(
        (a) => a.kind === "breach-proven" && a.violation === "V2",
      ),
    ).toBe(true);

    // 3. Replay run: re-bond operator, trigger /v1/demo/replay -> watchtower proves V5
    const opChainClient = createKageClient({
      rpcUrl,
      chainId: 9800,
      settlementAddress: chain.settlementAddress,
      account: privateKeyToAccount(OP_PK),
    });
    await (await opChainClient.bondOperator(20n * 10n ** 18n)).wait();

    const replayRes = await fetch(`${baseUrl}/v1/demo/replay`, {
      method: "POST",
      headers: {
        authorization: "Bearer e2e-token",
        "content-type": "application/json",
      },
      body: "{}",
    });
    expect(replayRes.status).toBe(200);

    await new Promise((r) => setTimeout(r, 25));
    await operator.tickBatcher();
    await watchtower.tick();
    await operator.pollEvents();

    const batch3 = await userClient.getBatch(3n);
    expect(batch3.challenged).toBe(true);

    const alertsRes2 = await fetch(`${wtUrl}/v1/alerts`);
    const alertsJson2 = (await alertsRes2.json()) as {
      alerts: Array<{ kind: string; violation?: string; batchNo: number }>;
    };
    expect(
      alertsJson2.alerts.some(
        (a) =>
          a.kind === "breach-proven" &&
          a.violation === "V5" &&
          a.batchNo === 3,
      ),
    ).toBe(true);

    // Verify receipt file exists on disk
    const diskReceipt = readFileSync(
      join(tmpDir, "receipts", `${task1Ref}.json`),
      "utf8",
    );
    expect(JSON.parse(diskReceipt).taskRef).toBe(task1Ref);
  }, 30_000);
});
