import { encodeAbiParameters, hexToBytes, keccak256, toBytes } from "viem";
import { describe, expect, it } from "vitest";
import {
  buildBatch,
  buildMandate,
  decodeBatchPayload,
  decodeSignedLeaf,
  encodeBatchAad,
  encodeBatchPayload,
  encodeSignedLeafJson,
  generateKeys,
  ML_DSA_87_SIGNATURE_LENGTH,
  mockSign,
  mockVerify,
  nextLeaf,
  setPqMode,
  sign,
  signLeaf,
  signMandate,
  toHexBytes,
  verify,
  verifyLeafSig,
  type Address,
} from "../src/index.js";

const ASSET: Address = "0x1111111111111111111111111111111111111111";
const RECIP: Address = "0x2222222222222222222222222222222222222222";

describe("mock PQ signer and payload codecs", () => {
  it("mockSign produces exact 4627-byte MockPqVerifier format", async () => {
    const keys = await generateKeys();
    const digest = keccak256(toBytes("hello-mock-pq"));
    const sig = mockSign(digest, keys.dsa.publicKey);

    expect(sig.bytes.length).toBe(ML_DSA_87_SIGNATURE_LENGTH);

    const expectedTag = hexToBytes(
      keccak256(
        encodeAbiParameters(
          [{ type: "bytes32" }, { type: "bytes32" }],
          [keccak256(keys.dsa.publicKey.bytes), digest],
        ),
      ),
    );
    expect(sig.bytes.slice(0, 32)).toEqual(expectedTag);
    expect(sig.bytes.slice(32).every((b) => b === 0)).toBe(true);
    expect(mockVerify(digest, sig, keys.dsa.publicKey)).toBe(true);

    const other = await generateKeys();
    expect(mockVerify(digest, sig, other.dsa.publicKey)).toBe(false);
  });

  it("sign/verify switch to mock mode when PQ_MODE=mock", async () => {
    const keys = await generateKeys();
    const digest = keccak256(toBytes("mode-switch"));
    setPqMode("mock");
    try {
      const sig = sign(digest, keys.dsa.secretKey);
      expect(verify(digest, sig, keys.dsa.publicKey)).toBe(true);
      expect(mockVerify(digest, sig, keys.dsa.publicKey)).toBe(true);
    } finally {
      setPqMode("real");
    }
  });

  it("round-trips SignedLeafJSON and BatchPayload", async () => {
    const user = await generateKeys();
    const agent = await generateKeys();
    const m = await signMandate(
      buildMandate({
        userKey: user.dsa.publicKey,
        agentKey: agent.dsa.publicKey,
        asset: ASSET,
        recipients: [RECIP],
        perTxCap: 100n,
        totalCap: 500n,
        validFrom: 1000n,
        expiresAt: 2000n,
      }),
      user.dsa.secretKey,
    );

    const leaf = await signLeaf(
      nextLeaf(null, m, {
        recipient: RECIP,
        amount: 50n,
        taskRef: keccak256(toBytes("task-1")),
      }),
      agent.dsa.secretKey,
    );

    const json = encodeSignedLeafJson(leaf);
    const decoded = decodeSignedLeaf(json);
    expect(decoded.hash).toBe(leaf.hash);
    expect(verifyLeafSig(decoded, agent.dsa.publicKey)).toBe(true);

    const payloadBytes = encodeBatchPayload({
      batchNo: 1n,
      leaves: [decoded],
      agentKeys: { [m.id]: toHexBytes(agent.dsa.publicKey.bytes) },
    });
    const decodedPayload = decodeBatchPayload(payloadBytes);
    expect(decodedPayload.batchNo).toBe(1n);
    expect(decodedPayload.leaves).toHaveLength(1);
    expect(decodedPayload.agentKeys[m.id.toLowerCase()]?.bytes).toEqual(
      agent.dsa.publicKey.bytes,
    );

    const aad = encodeBatchAad(1n, keccak256(toBytes("prev")));
    expect(aad.length).toBe(64);
  });
});
