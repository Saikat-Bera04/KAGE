import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { keccak256, toBytes } from "viem";
import { afterEach, describe, expect, it } from "vitest";
import {
  buildMandate,
  encodeSignedLeafJson,
  generateKeys,
  nextLeaf,
  setPqMode,
  signLeaf,
  signMandate,
  toHexBytes,
  type Address,
} from "@kage/sdk";
import type { OperatorChain } from "../src/chain.js";
import type { OperatorConfig } from "../src/config.js";
import { createLogger } from "../src/log.js";
import { createOperatorServer } from "../src/server.js";
import { OperatorStore } from "../src/store.js";

const ASSET: Address = "0x1111111111111111111111111111111111111111";
const RECIP: Address = "0x2222222222222222222222222222222222222222";

describe("operator evil demo endpoints", () => {
  let tmpDir = "";
  let closeServer: (() => Promise<void>) | null = null;

  afterEach(async () => {
    if (closeServer) {
      await closeServer();
      closeServer = null;
    }
    if (tmpDir) rmSync(tmpDir, { recursive: true, force: true });
  });

  async function startTestServer(demoMode: boolean) {
    tmpDir = mkdtempSync(join(tmpdir(), "kage-op-evil-"));
    const store = new OperatorStore(tmpDir);
    const config = {
      chainId: 9800,
      port: 0,
      corsOrigin: "*",
      apiToken: "secret-token",
      demoMode,
      receiptsDir: join(tmpDir, "receipts"),
    } as OperatorConfig;
    const chain = {
      operatorAddress: "0x1111111111111111111111111111111111111111",
      client: {
        async getOperatorBond() {
          return { bond: 20n * 10n ** 18n, minBond: 20n * 10n ** 18n };
        },
      },
    } as unknown as OperatorChain;

    const server = createOperatorServer({
      config,
      store,
      chain,
      log: createLogger("operator", "json"),
    });
    await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
    const addr = server.address() as { port: number };
    closeServer = () => new Promise<void>((r) => server.close(() => r()));
    return { baseUrl: `http://127.0.0.1:${addr.port}`, store };
  }

  it("returns 404 for /v1/demo/* when DEMO_MODE=0", async () => {
    const { baseUrl } = await startTestServer(false);
    const res = await fetch(`${baseUrl}/v1/demo/include-unchecked`, {
      method: "POST",
      headers: {
        authorization: "Bearer secret-token",
        "content-type": "application/json",
      },
      body: "{}",
    });
    expect(res.status).toBe(404);
  });

  it("enables one-shot evil modes and reset when DEMO_MODE=1", async () => {
    setPqMode("mock");
    const { baseUrl, store } = await startTestServer(true);
    const user = await generateKeys();
    const agent = await generateKeys();
    const now = BigInt(Math.floor(Date.now() / 1000));
    const mandate = await signMandate(
      buildMandate({
        userKey: user.dsa.publicKey,
        agentKey: agent.dsa.publicKey,
        asset: ASSET,
        recipients: [RECIP],
        perTxCap: 100n,
        totalCap: 500n,
        validFrom: now,
        expiresAt: now + 3600n,
      }),
      user.dsa.secretKey,
    );
    const badLeaf = await signLeaf(
      nextLeaf(null, mandate, {
        recipient: "0xa77AC40000000000000000000000000000000001",
        amount: 90n,
        taskRef: keccak256(toBytes("evil-task")),
      }),
      agent.dsa.secretKey,
    );

    const res = await fetch(`${baseUrl}/v1/demo/include-unchecked`, {
      method: "POST",
      headers: {
        authorization: "Bearer secret-token",
        "content-type": "application/json",
      },
      body: JSON.stringify({
        leaf: encodeSignedLeafJson(badLeaf),
        agentKey: toHexBytes(agent.dsa.publicKey.bytes),
      }),
    });
    expect(res.status).toBe(200);
    expect(store.state.evilNextBatch).toBe("include-unchecked");
    expect(store.state.queue).toHaveLength(1);

    const resetRes = await fetch(`${baseUrl}/v1/demo/reset`, {
      method: "POST",
      headers: {
        authorization: "Bearer secret-token",
        "content-type": "application/json",
      },
      body: "{}",
    });
    expect(resetRes.status).toBe(200);
    expect(store.state.queue).toHaveLength(0);
    expect(store.state.evilNextBatch).toBeNull();
  });
});
