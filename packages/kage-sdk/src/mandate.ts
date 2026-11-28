import { isAddress } from "viem";
import {
  MAX_MANDATE_RECIPIENTS,
  ML_DSA_87_PUBLIC_KEY_LENGTH,
} from "./constants.js";
import {
  encodeMandateStructHash,
  encodeRevocationStructHash,
  signingDigest,
  type SigningDomain,
} from "./encoding.js";
import { KageValidationError } from "./errors.js";
import { sign, verify } from "./pq.js";
import type {
  Hex,
  Mandate,
  MandateInput,
  PqSecretKey,
  Revocation,
  SignedMandate,
  SignedRevocation,
} from "./types.js";

export function buildMandate(input: MandateInput): Mandate {
  if (input.userKey.bytes.length !== ML_DSA_87_PUBLIC_KEY_LENGTH) {
    throw new KageValidationError(
      `userKey must be ${ML_DSA_87_PUBLIC_KEY_LENGTH} bytes`,
      "userKey",
    );
  }
  if (input.agentKey.bytes.length !== ML_DSA_87_PUBLIC_KEY_LENGTH) {
    throw new KageValidationError(
      `agentKey must be ${ML_DSA_87_PUBLIC_KEY_LENGTH} bytes`,
      "agentKey",
    );
  }
  if (!isAddress(input.asset)) {
    throw new KageValidationError("asset must be a valid EVM address", "asset");
  }
  if (
    input.recipients.length === 0 ||
    input.recipients.length > MAX_MANDATE_RECIPIENTS
  ) {
    throw new KageValidationError(
      `recipients must contain 1 to ${MAX_MANDATE_RECIPIENTS} addresses`,
      "recipients",
    );
  }

  const seen = new Set<string>();
  for (const recipient of input.recipients) {
    if (!isAddress(recipient)) {
      throw new KageValidationError(
        `Invalid recipient address: ${recipient}`,
        "recipients",
      );
    }
    const lower = recipient.toLowerCase();
    if (seen.has(lower)) {
      throw new KageValidationError(
        `Duplicate recipient address: ${recipient}`,
        "recipients",
      );
    }
    seen.add(lower);
  }

  if (input.perTxCap <= 0n) {
    throw new KageValidationError("perTxCap must be greater than 0", "perTxCap");
  }
  if (input.totalCap <= 0n) {
    throw new KageValidationError("totalCap must be greater than 0", "totalCap");
  }
  if (input.perTxCap > input.totalCap) {
    throw new KageValidationError(
      "perTxCap cannot exceed totalCap",
      "perTxCap",
    );
  }
  if (input.expiresAt <= input.validFrom) {
    throw new KageValidationError(
      "expiresAt must be greater than validFrom",
      "expiresAt",
    );
  }

  return {
    userKey: input.userKey,
    agentKey: input.agentKey,
    asset: input.asset,
    recipients: [...input.recipients],
    perTxCap: input.perTxCap,
    totalCap: input.totalCap,
    validFrom: input.validFrom,
    expiresAt: input.expiresAt,
  };
}

export function hashMandate(mandate: Mandate): Hex {
  return encodeMandateStructHash(mandate);
}

export async function signMandate(
  mandate: Mandate,
  userSecretKey: PqSecretKey | Uint8Array,
  domain?: SigningDomain,
): Promise<SignedMandate> {
  const id = hashMandate(mandate);
  const digest = signingDigest(id, domain);
  const userSig = sign(digest, userSecretKey);
  return {
    ...mandate,
    id,
    userSig,
  };
}

export async function verifyMandate(
  signedMandate: SignedMandate,
  domain?: SigningDomain,
): Promise<boolean> {
  const expectedId = hashMandate(signedMandate);
  if (expectedId !== signedMandate.id) {
    return false;
  }
  const digest = signingDigest(signedMandate.id, domain);
  return verify(digest, signedMandate.userSig, signedMandate.userKey);
}

export function buildRevocation(mandateId: Hex, at: bigint): Revocation {
  if (at <= 0n) {
    throw new KageValidationError("revokedAt must be greater than 0", "revokedAt");
  }
  return {
    mandateId,
    revokedAt: at,
  };
}

export async function signRevocation(
  revocation: Revocation,
  userSecretKey: PqSecretKey | Uint8Array,
  domain?: SigningDomain,
): Promise<SignedRevocation> {
  const structHash = encodeRevocationStructHash(revocation);
  const digest = signingDigest(structHash, domain);
  const userSig = sign(digest, userSecretKey);
  return {
    ...revocation,
    userSig,
  };
}

export async function verifyRevocation(
  signedRevocation: SignedRevocation,
  mandate: Mandate,
  domain?: SigningDomain,
): Promise<boolean> {
  const structHash = encodeRevocationStructHash(signedRevocation);
  const digest = signingDigest(structHash, domain);
  return verify(digest, signedRevocation.userSig, mandate.userKey);
}
