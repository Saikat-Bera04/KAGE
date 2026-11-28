import { describe, expect, it } from "vitest";
import {
  ciphertextHash,
  generateKeys,
  KageSealError,
  openEnvelope,
  openTask,
  sealFor,
  sealTask,
} from "../src/index.js";

describe("seal (ML-KEM-1024 + AES-256-GCM)", () => {
  it("round-trips for 3 members and rejects non-member, tamper, and wrong aad", async () => {
    const m1 = await generateKeys();
    const m2 = await generateKeys();
    const m3 = await generateKeys();
    const outsider = await generateKeys();

    const plaintext = new TextEncoder().encode("confidential batch payload");
    const aad = new TextEncoder().encode("batch-1-header-hash");

    const env = await sealFor(
      [m1.kem.publicKey, m2.kem.publicKey, m3.kem.publicKey],
      plaintext,
      aad,
    );

    expect(ciphertextHash(env)).toMatch(/^0x[0-9a-f]{64}$/);

    // All 3 members can open
    for (const member of [m1, m2, m3]) {
      const opened = await openEnvelope(env, member.kem.secretKey, aad);
      expect(opened).toEqual(plaintext);
    }

    // Non-member fails with KageSealError
    await expect(
      openEnvelope(env, outsider.kem.secretKey, aad),
    ).rejects.toThrow(KageSealError);

    // Wrong AAD fails
    await expect(
      openEnvelope(env, m1.kem.secretKey, new TextEncoder().encode("wrong-aad")),
    ).rejects.toThrow(KageSealError);

    // Flipping one ciphertext byte fails
    const tampered = new Uint8Array(env.bytes);
    tampered[tampered.length - 5]! ^= 0xff;
    await expect(
      openEnvelope({ ...env, bytes: tampered }, m1.kem.secretKey, aad),
    ).rejects.toThrow(KageSealError);
  });

  it("sealTask / openTask round-trips text", async () => {
    const agent = await generateKeys();
    const env = await sealTask("Pay vendor 42 QOR", agent.kem.publicKey);
    const text = await openTask(env, agent.kem.secretKey);
    expect(text).toBe("Pay vendor 42 QOR");
  });
});
