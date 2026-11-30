/**
 * Edge cases and error paths of encoding, merkle, checks, seal and receipt that the
 * scenario tests do not reach (stage 3 of `npm run test:all` requires ≥ 90% lines).
 */
import { keccak256, toBytes, toHex } from "viem";
import { beforeAll, describe, expect, it } from "vitest";
import {
  buildBatch,
  buildChallenge,
  buildMandate,
  buildReceipt,
  buildTree,
  checkBatch,
  decodeBatchPayload,
  decodeSignedLeaf,
  encodeBatchPayload,
  encodeRevocationStructHash,
  encodeSignedLeafJson,
  fetchKemPublicKey,
  generateKeys,
  KageNetworkError,
  KageSealError,
  KageValidationError,
  nextLeaf,
  openEnvelope,
  openTask,
  parseBigIntField,
  parseBytesField,
  sealFor,
  sealTask,
  serializeJson,
  signBatch,
  signLeaf,
  signMandate,
  toHexBytes,
  verifyReceipt,
  ZERO_BYTES32,
  type Address,
  type KeyBundle,
  type OnChainBatch,
  type OnChainMandate,
  type ReceiptChainReader,
  type SignedLeaf,
  type SignedMandate,
} from "../src/index.js";

const ASSET: Address = "0x1111111111111111111111111111111111111111";
const A: Address = "0x2222222222222222222222222222222222222222";
const B: Address = "0x3333333333333333333333333333333333333333";
const EVIL: Address = "0x9999999999999999999999999999999999999999";

let user: KeyBundle;
let agent: KeyBundle;
let op: KeyBundle;
let mandate: SignedMandate;
let l1: SignedLeaf;
let l2: SignedLeaf;

beforeAll(async () => {
  [user, agent, op] = await Promise.all([generateKeys(), generateKeys(), generateKeys()]);
  mandate = await signMandate(
    buildMandate({ userKey: user.dsa.publicKey, agentKey: agent.dsa.publicKey, asset: ASSET, recipients: [A, B], perTxCap: 100n, totalCap: 150n, validFrom: 1000n, expiresAt: 2000n }),
    user.dsa.secretKey,
  );
  l1 = await signLeaf(nextLeaf(null, mandate, { recipient: A, amount: 100n, taskRef: keccak256(toBytes("t1")) }), agent.dsa.secretKey);
  l2 = await signLeaf(nextLeaf(l1, mandate, { recipient: B, amount: 40n, taskRef: keccak256(toBytes("t2")) }), agent.dsa.secretKey);
});

describe("encoding edges", () => {
  it("hashes revocations and serializes bigint / bytes", () => {
    const h = encodeRevocationStructHash({ mandateId: mandate.id, revokedAt: 5n });
    expect(h).toMatch(/^0x[0-9a-f]{64}$/);
    expect(h).not.toBe(encodeRevocationStructHash({ mandateId: mandate.id, revokedAt: 6n }));
    expect(serializeJson({ a: 1n, b: new Uint8Array([1, 2]), c: "x" })).toBe('{"a":"1","b":"0x0102","c":"x"}');
  });

  it("parses integer and byte fields in every accepted form", () => {
    expect(parseBigIntField(7n)).toBe(7n);
    expect(parseBigIntField(7)).toBe(7n);
    expect(parseBigIntField("7")).toBe(7n);
    expect(parseBytesField("0x0a0b")).toEqual(new Uint8Array([10, 11]));
    expect(parseBytesField("0a0b")).toEqual(new Uint8Array([10, 11]));
    const u = new Uint8Array([1]);
    expect(parseBytesField(u)).toBe(u);
  });

  it("decodeSignedLeaf round-trips and rejects every malformed field", () => {
    const json = encodeSignedLeafJson(l1);
    expect(decodeSignedLeaf(json).hash).toBe(l1.hash);
    const bad = (patch: Record<string, unknown>) => () => decodeSignedLeaf({ ...json, ...patch });
    expect(() => decodeSignedLeaf(null)).toThrow(KageValidationError);
    expect(() => decodeSignedLeaf("leaf")).toThrow(KageValidationError);
    expect(bad({ mandateId: "0x12" })).toThrow(/mandateId/);
    expect(bad({ recipient: "nope" })).toThrow(/recipient/);
    expect(bad({ seq: "x" })).toThrow(/integers/);
    expect(bad({ seq: "0" })).toThrow(/bounds/);
    expect(bad({ amount: "0" })).toThrow(/bounds/);
    expect(bad({ spentAfter: "1" })).toThrow(/bounds/);
    expect(bad({ agentSig: 5 })).toThrow(/agentSig/);
    expect(bad({ agentSig: "0x1234" })).toThrow(/bytes/);
    expect(bad({ hash: keccak256(toBytes("other")) })).toThrow(/does not match/);
  });

  it("batch payloads round-trip and reject malformed JSON, shapes and keys", () => {
    const keyHex = toHexBytes(agent.dsa.publicKey.bytes);
    const bytes = encodeBatchPayload({ batchNo: 3n, leaves: [l1, l2], agentKeys: { [mandate.id.toUpperCase().replace("0X", "0x")]: keyHex } });
    const back = decodeBatchPayload(bytes);
    expect(back.batchNo).toBe(3n);
    expect(back.leaves.map((l) => l.hash)).toEqual([l1.hash, l2.hash]);
    expect(Object.keys(back.agentKeys)[0]).toBe(mandate.id.toLowerCase());
    const enc = (v: unknown) => new TextEncoder().encode(typeof v === "string" ? v : JSON.stringify(v));
    expect(() => decodeBatchPayload(enc("{not json"))).toThrow(/valid JSON/);
    expect(() => decodeBatchPayload(enc("null"))).toThrow(/object/);
    expect(() => decodeBatchPayload(enc({ leaves: [] }))).toThrow(/missing/);
    expect(() => decodeBatchPayload(enc({ batchNo: "1", leaves: [], agentKeys: { m: 5 } }))).toThrow(/Invalid agent key/);
    expect(() => decodeBatchPayload(enc({ batchNo: "1", leaves: [], agentKeys: { m: "0x1234" } }))).toThrow(/must be/);
    expect(decodeBatchPayload(enc({ batchNo: 1, leaves: [] })).agentKeys).toEqual({});
  });
});

describe("merkle edges", () => {
  it("empty trees and out-of-range proofs throw", () => {
    const empty = buildTree([]);
    expect(empty.root).toBe(ZERO_BYTES32);
    expect(() => empty.proof(0)).toThrow(KageValidationError);
    const t = buildTree([l1.hash, l2.hash, keccak256(toBytes("x"))]);
    expect(() => t.proof(3)).toThrow(/out of bounds/);
    expect(() => t.proof(-1)).toThrow(/out of bounds/);
    expect(() => t.proof(0.5)).toThrow(/out of bounds/);
  });
});

describe("checkBatch / buildChallenge edges", () => {
  const batchOf = async (leaves: SignedLeaf[], submittedAt = 1500n) =>
    signBatch(buildBatch({ batchNo: 2n, leaves, ciphertextHash: keccak256(toBytes("ct")), submittedAt }), leaves, op.dsa.secretKey);

  it("flags unknown mandates and V2/V3/V4 in one pass, with Map or lower-case Record lookups", async () => {
    const evil = await signLeaf({ ...nextLeaf(l1, mandate, { recipient: EVIL, amount: 120n, taskRef: keccak256(toBytes("t3")) }) }, agent.dsa.secretKey);
    const stranger = await signLeaf({ ...l1, mandateId: keccak256(toBytes("unknown")) }, agent.dsa.secretKey);
    const batch = await batchOf([l1, evil, stranger]);
    const viaMap = checkBatch(batch, new Map([[mandate.id.toLowerCase() as `0x${string}`, mandate]]));
    const codes = viaMap.map((v) => `${v.leafIndex}:${v.code}`);
    expect(codes).toEqual(expect.arrayContaining(["1:V2", "1:V3", "1:V4", "2:V1"]));
    expect(viaMap.find((v) => v.leafIndex === 2)?.reason).toMatch(/Unknown mandate/);
    const viaRecord = checkBatch(batch, { [mandate.id.toLowerCase()]: mandate });
    expect(viaRecord.map((v) => `${v.leafIndex}:${v.code}`)).toEqual(codes);
  });

  it("uses history (Map and Record) for the previous leaf and revocation", async () => {
    const batch = await batchOf([l2]);
    expect(checkBatch(batch, { [mandate.id]: mandate })).toEqual([expect.objectContaining({ code: "V5" })]);
    expect(checkBatch(batch, { [mandate.id]: mandate }, { lastLeafByMandate: new Map([[mandate.id, l1]]) })).toEqual([]);
    expect(checkBatch(batch, { [mandate.id]: mandate }, { lastLeafByMandate: { [mandate.id.toLowerCase()]: l1 } })).toEqual([]);
    const revokedMap = checkBatch(batch, { [mandate.id]: mandate }, { lastLeafByMandate: { [mandate.id]: l1 }, revokedAtByMandate: new Map([[mandate.id, 1200n]]) });
    expect(revokedMap.map((v) => v.code)).toEqual(["V6"]);
    const revokedRec = checkBatch(batch, { [mandate.id]: mandate }, { lastLeafByMandate: { [mandate.id]: l1 }, revokedAtByMandate: { [mandate.id.toLowerCase()]: 1200n } });
    expect(revokedRec.map((v) => v.code)).toEqual(["V6"]);
  });

  it("builds challenges with a partner leaf and rejects a bad index", async () => {
    const fork = await signLeaf({ ...l1, amount: 99n, spentAfter: 99n }, agent.dsa.secretKey);
    const batch = await batchOf([l1, fork]);
    const v = checkBatch(batch, { [mandate.id]: mandate }).find((x) => x.code === "V5" && x.secondLeafIndex !== undefined);
    expect(v).toBeDefined();
    const args = buildChallenge(v!, batch);
    expect(args.secondLeaf?.hash).toBe(l1.hash);
    expect(args.secondProof).toBeDefined();
    expect(() => buildChallenge({ code: "V2", leafIndex: 9, reason: "x" }, batch)).toThrow(/not found/);
  });
});

describe("seal edges", () => {
  it("rejects empty member lists and wrong key sizes", async () => {
    await expect(sealFor([], new Uint8Array([1]), new Uint8Array())).rejects.toThrow(KageSealError);
    await expect(sealFor([{ alg: "ML-KEM-1024", bytes: new Uint8Array(10) }], new Uint8Array([1]), new Uint8Array())).rejects.toThrow(/public key length/);
    const env = await sealTask("hello", agent.kem.publicKey);
    await expect(openEnvelope(env, new Uint8Array(10), new Uint8Array())).rejects.toThrow(/secret key length/);
  });

  it("opens with raw secret-key bytes and refuses a non-member with KageSealError", async () => {
    const env = await sealTask("pay A 1", agent.kem.publicKey);
    expect(await openTask(env, agent.kem.secretKey.bytes)).toBe("pay A 1");
    expect(await openTask(env.bytes, agent.kem.secretKey)).toBe("pay A 1");
    const stranger = await generateKeys();
    await expect(openTask(env, stranger.kem.secretKey)).rejects.toBeInstanceOf(KageSealError);
    await expect(openTask(env, stranger.kem.secretKey.bytes)).rejects.toBeInstanceOf(KageSealError);
  });

  it("fetchKemPublicKey: registered, missing, malformed and network-down answers", async () => {
    const pk = agent.kem.publicKey.bytes;
    const answer = (status: number, body: unknown) => async () => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
    const registered = { found: true, key: { address: "qor1abc", algorithm_id: 2, algorithm_name: "mlkem1024", public_key: Buffer.from(pk).toString("base64"), registered_height: "7" } };
    const got = await fetchKemPublicKey("0x1234567890123456789012345678901234567890", { restUrl: "http://rest", fetch: answer(200, registered) as typeof fetch });
    expect(got?.bytes).toEqual(pk);
    expect(await fetchKemPublicKey("0x1234567890123456789012345678901234567890", { restUrl: "http://rest", fetch: answer(200, { found: false }) as typeof fetch })).toBeNull();
    const short = { ...registered, key: { ...registered.key, public_key: Buffer.from(pk.slice(0, 10)).toString("base64") } };
    const shortRes = await fetchKemPublicKey("0x1234567890123456789012345678901234567890", { restUrl: "http://rest", fetch: answer(200, short) as typeof fetch }).catch((e: unknown) => e);
    expect(shortRes === null || shortRes instanceof KageNetworkError).toBe(true);
    const down = (async () => {
      throw new Error("ECONNREFUSED");
    }) as typeof fetch;
    await expect(fetchKemPublicKey("0x1234567890123456789012345678901234567890", { restUrl: "http://rest", fetch: down })).rejects.toBeInstanceOf(KageNetworkError);
  });
});

describe("verifyReceipt edges", () => {
  const onChainMandate: OnChainMandate = {
    userKey: "0x01", agentKey: "0x01", asset: ASSET, recipients: [A, B], perTxCap: 100n, totalCap: 150n, validFrom: 1000n, expiresAt: 2000n,
    revokedAt: 0n, active: true, user: A, userKeyHash: ZERO_BYTES32, agentKeyHash: ZERO_BYTES32, deposited: 150n, paid: 0n, reclaimed: false,
  };

  async function fixture() {
    const header = buildBatch({ batchNo: 1n, leaves: [l1], ciphertextHash: keccak256(toBytes("ct")), submittedAt: 1200n });
    const batch = await signBatch(header, [l1], op.dsa.secretKey);
    const receipt = buildReceipt(l1.taskRef, batch, { mandateId: mandate.id, mandate: keccak256(toBytes("m")), batch: keccak256(toBytes("b")), finalize: keccak256(toBytes("f")), withdrawals: [keccak256(toBytes("w"))] });
    const onChainBatch: OnChainBatch = {
      batchNo: 1n, prevHeaderHash: ZERO_BYTES32, actionRoot: header.actionRoot, leafCount: 1, ciphertextHash: header.ciphertextHash, submittedAt: 1200n,
      headerHash: batch.headerHash, operator: A, challenged: false, finalized: true, challengeDeadline: 1300n, windowEndsAt: 1300n, status: "final",
    };
    return { batch, receipt, onChainBatch };
  }

  const reader = (o: Partial<ReceiptChainReader>, m: OnChainMandate, b: OnChainBatch): ReceiptChainReader => ({
    getMandate: o.getMandate ?? (async () => m),
    getBatch: o.getBatch ?? (async () => b),
    isLeafPaid: o.isLeafPaid ?? (async () => true),
  });

  it("verifies the user's ML-DSA-87 mandate signature when given the mandate", async () => {
    const { receipt, onChainBatch } = await fixture();
    const ok = await verifyReceipt(receipt, reader({}, onChainMandate, onChainBatch), { mandate, nowSeconds: 1500n });
    expect(ok.checks[0]).toMatchObject({ ok: true, detail: expect.stringMatching(/ML-DSA-87/) });
    const forged = { ...mandate, userSig: { ...mandate.userSig, bytes: mandate.userSig.bytes.map((x, i) => (i === 40 ? x ^ 1 : x)) } };
    const bad = await verifyReceipt(receipt, reader({}, onChainMandate, onChainBatch), { mandate: forged as SignedMandate });
    expect(bad.checks[0]?.ok).toBe(false);
  });

  it("reports chain errors per check instead of throwing", async () => {
    const { receipt, onChainBatch } = await fixture();
    const boom = async () => {
      throw new Error("rpc down");
    };
    const r = await verifyReceipt(receipt, reader({ getMandate: boom, getBatch: boom, isLeafPaid: boom }, onChainMandate, onChainBatch));
    expect(r.checks.map((c) => c.ok)).toEqual([false, false, false, false, false, false, false]);
    expect(r.checks[0]?.detail).toBe("rpc down");
    expect(r.checks[6]?.detail).toBe("rpc down");
  });

  it("fails cleanly on an empty receipt, a zero ciphertext hash, an open window and a matching expected hash", async () => {
    const { receipt, onChainBatch, batch } = await fixture();
    const empty = await verifyReceipt({ ...receipt, leafHashes: [] }, reader({}, onChainMandate, onChainBatch));
    expect(empty.checks[2]).toMatchObject({ ok: false, detail: "Receipt has no leaf hashes" });
    expect(empty.checks[6]).toMatchObject({ ok: false, detail: "No leaves to verify" });
    const zero = await verifyReceipt(receipt, reader({}, onChainMandate, { ...onChainBatch, ciphertextHash: ZERO_BYTES32 }));
    expect(zero.checks[3]).toMatchObject({ ok: false, detail: "On-chain ciphertextHash is zero" });
    const open = await verifyReceipt(receipt, reader({}, onChainMandate, { ...onChainBatch, finalized: false, status: "pending" }), { nowSeconds: 1250n });
    expect(open.checks[4]?.ok).toBe(false);
    expect(open.checks[4]?.detail).toMatch(/open until/);
    const match = await verifyReceipt(receipt, reader({}, onChainMandate, onChainBatch), { batch, nowSeconds: 1500n });
    expect(match.checks[3]).toMatchObject({ ok: true, detail: expect.stringMatching(/matches/) });
    const userKeyEmpty = await verifyReceipt(receipt, reader({}, { ...onChainMandate, userKey: "0x" }, onChainBatch));
    expect(userKeyEmpty.checks[0]?.ok).toBe(false);
    const partlyPaid = await verifyReceipt({ ...receipt, leafHashes: [l1.hash, l2.hash] }, reader({ isLeafPaid: async (h) => h === l1.hash }, onChainMandate, onChainBatch));
    expect(partlyPaid.checks[6]?.detail).toBe("1/2 leaf withdrawals paid");
    expect(toHex(1)).toBe("0x1");
  });

  it("turns a throw while reading any batch field into a failed check", async () => {
    const { receipt, onChainBatch } = await fixture();
    for (const field of ["actionRoot", "ciphertextHash", "challenged", "finalized"] as const) {
      const trap = { ...onChainBatch };
      Object.defineProperty(trap, field, { get() { throw new Error(`bad ${field}`); } });
      const r = await verifyReceipt(receipt, reader({}, onChainMandate, trap as OnChainBatch), { nowSeconds: 1500n });
      expect(r.checks.some((c) => c.ok === false && c.detail === `bad ${field}`)).toBe(true);
    }
  });
});
