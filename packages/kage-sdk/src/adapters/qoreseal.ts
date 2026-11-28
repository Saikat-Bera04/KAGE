import {
  generateSealKeys,
  seal,
  open,
  parseEnvelope,
  ML_KEM_1024_PUBLIC_KEY_LENGTH,
  ML_KEM_1024_SECRET_KEY_LENGTH,
  X25519_KEY_LENGTH,
  QoreSealError,
  isQoreSealError,
  type SealKeyPair,
  type SealRecipient,
  type ParsedEnvelope,
} from "@qorechain/qoreseal";

export {
  ML_KEM_1024_PUBLIC_KEY_LENGTH,
  ML_KEM_1024_SECRET_KEY_LENGTH,
  QoreSealError,
  isQoreSealError,
  type SealKeyPair,
  type SealRecipient,
  type ParsedEnvelope,
};

export function qoreSealGenerateKeys(): SealKeyPair {
  return generateSealKeys();
}

export function qoreSealEncrypt(args: {
  chainId: string;
  purpose: string;
  recipients: SealRecipient[];
  plaintext: Uint8Array;
  aad?: Uint8Array;
}): Uint8Array {
  return seal({
    chainId: args.chainId,
    purpose: args.purpose,
    recipients: args.recipients,
    plaintext: args.plaintext,
    aad: args.aad,
    mode: "mlkem",
    anonymous: true,
  });
}

export function qoreSealDecrypt(args: {
  chainId: string;
  purpose: string;
  envelope: Uint8Array;
  mlkemSecretKey: Uint8Array;
  mlkemPublicKey?: Uint8Array;
  aad?: Uint8Array;
}): Uint8Array {
  const dummyKeys: SealKeyPair = {
    seed: new Uint8Array(32),
    mlkemPublicKey:
      args.mlkemPublicKey ?? new Uint8Array(ML_KEM_1024_PUBLIC_KEY_LENGTH),
    mlkemSecretKey: args.mlkemSecretKey,
    x25519PublicKey: new Uint8Array(X25519_KEY_LENGTH),
    x25519SecretKey: new Uint8Array(X25519_KEY_LENGTH),
  };

  return open({
    chainId: args.chainId,
    purpose: args.purpose,
    envelope: args.envelope,
    keys: dummyKeys,
    aad: args.aad,
  });
}

export function qoreSealParseEnvelope(envelope: Uint8Array): ParsedEnvelope {
  return parseEnvelope(envelope);
}
