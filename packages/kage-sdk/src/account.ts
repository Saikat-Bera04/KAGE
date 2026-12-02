/**
 * QoreChain accounts for Kage's script roles (deployer, operator, watchtower, agent,
 * user): one BIP-39 mnemonic → a unified eth-native account (secp256k1 on
 * m/44'/60'/0'/0/0, i.e. the same account as qor1… and 0x…) plus its deterministic
 * ML-DSA-87 key, which is the key Kage signs with and the one registered on chain.
 *
 * Follows qorechain/build-before-qday workshop-2/01-qday-vault/scripts/window.ts:
 * - PQC key registration: signProofOfPossession + buildRegisterPqcKeyMsg, signed
 *   "classical" (the one message the chain accepts with the ECDSA key alone);
 * - EVM window: openEvmWindowMsg, signed "hybrid" (secp256k1 + ML-DSA-87);
 * - account number / sequence from REST /cosmos/auth/v1beta1/accounts/<qor1>;
 * - EthNativeSigner over a StargateClient transport, fee 100000 uqor / 800000 gas.
 * ML-KEM-1024 registration (msg.pqc.registerKemKey, hybrid) as in workshop-3/01-qoreseal.
 *
 * Node only (exported from "@kage/sdk/node").
 */
import { StargateClient } from "@cosmjs/stargate";
import {
  buildRegisterPqcKeyMsg,
  deriveUnifiedAccount,
  EthNativeSigner,
  evmToQor,
  fetchEvmWindow,
  fetchKemKey,
  fetchPqcStatus,
  generateMnemonic,
  getNetwork,
  isRegisteredPqcKey,
  KEM_ALGORITHM_ML_KEM_1024,
  msg,
  openEvmWindowMsg,
  qorToEvm,
  signProofOfPossession,
  type UnifiedAccount,
} from "@qorechain/sdk";
import type { EncodeObject } from "@cosmjs/proto-signing";
import { KageNetworkError, KageValidationError } from "./errors.js";
import type { Address, KeyBundle } from "./types.js";

export const ROLE_HD_PATH = "m/44'/60'/0'/0/0";

/** Diana's native-lane settings, from the SDK's network preset (as window.ts does). */
export function nativeNetwork(overrides: { rest?: string; rpc?: string } = {}): { chainId: string; rest: string; rpc: string } {
  const n = getNetwork("testnet");
  return {
    chainId: n.chainId,
    rest: overrides.rest ?? (process.env.KAGE_REST_URL || n.endpoints.rest),
    rpc: overrides.rpc ?? (process.env.KAGE_TM_RPC_URL || n.endpoints.rpc),
  };
}

/** Native-lane fee used by the official example: hybrid txs are large. */
export const NATIVE_FEE = { amount: [{ denom: "uqor", amount: "100000" }], gas: "800000" };

export interface RoleAccountInfo {
  /** BIP-39 mnemonic (secret). */
  mnemonic: string;
  hdPath: string;
  evm: Address;
  cosmos: string;
}

/** A new role account: mnemonic → unified account; the ML-DSA-87 key is the account's own. */
export async function createRoleAccount(kem: KeyBundle["kem"]): Promise<{ bundle: KeyBundle; account: RoleAccountInfo }> {
  const mnemonic = generateMnemonic(256);
  const acc = await deriveUnifiedAccount(mnemonic, 0);
  const bundle: KeyBundle = {
    dsa: {
      publicKey: { alg: "ML-DSA-87", bytes: acc.pqc.publicKey },
      secretKey: { alg: "ML-DSA-87", bytes: acc.pqc.secretKey, publicKey: acc.pqc.publicKey },
    },
    kem,
  };
  return { bundle, account: { mnemonic, hdPath: ROLE_HD_PATH, evm: acc.evm as Address, cosmos: acc.cosmos } };
}

/** Re-derives the unified account from a key file's mnemonic and checks it matches the file. */
export async function unifiedAccountFor(info: RoleAccountInfo, dsaPublicKey: Uint8Array): Promise<UnifiedAccount> {
  const acc = await deriveUnifiedAccount(info.mnemonic, 0);
  if (acc.evm.toLowerCase() !== info.evm.toLowerCase() || acc.cosmos !== info.cosmos) {
    throw new KageValidationError("Key file account does not match its mnemonic", "account");
  }
  if (Buffer.compare(Buffer.from(acc.pqc.publicKey), Buffer.from(dsaPublicKey)) !== 0) {
    throw new KageValidationError("Key file ML-DSA-87 key is not the account's derived key", "dsa");
  }
  return acc;
}

export function toEvmAddress(qor: string): Address {
  return qorToEvm(qor) as Address;
}

export function toQorAddress(evm: string): string {
  return evmToQor(evm);
}

/** account_number / sequence over REST, exactly like window.ts's accountSequence(). */
export async function accountSequence(rest: string, address: string): Promise<{ accountNumber: bigint; sequence: bigint }> {
  const res = await fetch(`${rest.replace(/\/$/, "")}/cosmos/auth/v1beta1/accounts/${address}`);
  if (res.status === 404) throw new KageNetworkError(`${address} does not exist on chain yet: send it some QOR first`);
  if (!res.ok) throw new KageNetworkError(`account query failed: HTTP ${res.status}`);
  const body = (await res.json()) as { account?: { base_account?: { account_number?: string; sequence?: string }; account_number?: string; sequence?: string } };
  const a = body.account?.base_account ?? body.account ?? {};
  return { accountNumber: BigInt(a.account_number ?? "0"), sequence: BigInt(a.sequence ?? "0") };
}

export interface NativeTxResult {
  txHash: string;
  height?: number;
}

/** Signs and broadcasts native-lane messages; throws unless the chain answers code 0. */
export async function broadcastNative(
  acc: UnifiedAccount,
  mode: "classical" | "hybrid",
  messages: EncodeObject[],
  net = nativeNetwork(),
): Promise<NativeTxResult> {
  const { accountNumber, sequence } = await accountSequence(net.rest, acc.cosmos);
  const signer = new EthNativeSigner(acc, { signMode: mode, rest: net.rest });
  const transport = await StargateClient.connect(net.rpc);
  try {
    const res = await signer.signAndBroadcast(transport, { chainId: net.chainId, accountNumber, sequence, fee: NATIVE_FEE, messages });
    if (res.code !== 0) throw new KageNetworkError(`tx ${res.transactionHash} refused (code ${res.code}): ${res.rawLog ?? ""}`.trim());
    return { txHash: res.transactionHash, height: res.height };
  } finally {
    transport.disconnect();
  }
}

export interface RegisterResult {
  status: "registered" | "already-registered";
  txHash?: string;
}

/** Registers the account's ML-DSA-87 key (idempotent). */
export async function registerPqcKey(acc: UnifiedAccount, net = nativeNetwork()): Promise<RegisterResult> {
  const status = await fetchPqcStatus({ rest: net.rest, address: acc.cosmos });
  if (status.registered) {
    const mine = isRegisteredPqcKey(status, acc.pqc.publicKey);
    if (mine === false) throw new KageValidationError(`${acc.cosmos} already has a DIFFERENT ML-DSA-87 key registered`, "dsa");
    return { status: "already-registered" };
  }
  const proofOfPossession = signProofOfPossession({ chainId: net.chainId, account: acc.cosmos, keypair: acc.pqc });
  const m = buildRegisterPqcKeyMsg(acc.cosmos, { pqcKeypair: acc.pqc, proofOfPossession });
  const res = await broadcastNative(acc, "classical", [m], net);
  return { status: "registered", txHash: res.txHash };
}

/** Registers the role's ML-KEM-1024 key so others can seal to it (idempotent). */
export async function registerKemKey(acc: UnifiedAccount, kemPublicKey: Uint8Array, net = nativeNetwork()): Promise<RegisterResult> {
  const existing = await fetchKemKey({ rest: net.rest, address: acc.cosmos });
  if (existing.found && existing.key && Buffer.compare(Buffer.from(existing.key.publicKey), Buffer.from(kemPublicKey)) === 0) {
    return { status: "already-registered" };
  }
  const m = msg.pqc.registerKemKey({ sender: acc.cosmos, algorithmId: KEM_ALGORITHM_ML_KEM_1024, publicKey: kemPublicKey });
  const res = await broadcastNative(acc, "hybrid", [m], net);
  return { status: "registered", txHash: res.txHash };
}

export interface WindowParams {
  blocks: bigint;
  maxTxs: bigint;
  /** uqor: value plus the max fee of every admitted tx. */
  maxValue: bigint;
}

export interface WindowResult {
  opened: boolean;
  txHash?: string;
  live: boolean;
  expiryHeight: bigint;
  remainingTxs: bigint;
  remainingValueUqor: bigint;
}

/**
 * Opens an EVM authorisation window unless a live one already has at least
 * `minRemaining` blocks / txs left. Broadcasting advances the account's EVM nonce, so
 * callers should wait a few seconds before the next EVM tx (as the example's README says).
 */
export async function ensureWindow(
  acc: UnifiedAccount,
  params: WindowParams,
  opts: { net?: ReturnType<typeof nativeNetwork>; currentHeight: bigint; minBlocks?: bigint; minTxs?: bigint; force?: boolean },
): Promise<WindowResult> {
  const net = opts.net ?? nativeNetwork();
  const read = async () => fetchEvmWindow({ rest: net.rest, address: acc.cosmos });
  const w = await read();
  const remainingBlocks = w.found ? w.expiryHeight - opts.currentHeight : 0n;
  const remainingTxs = w.found ? w.maxTxs - w.usedTxs : 0n;
  if (!opts.force && w.found && w.live && remainingBlocks >= (opts.minBlocks ?? 1n) && remainingTxs >= (opts.minTxs ?? 1n)) {
    return { opened: false, live: true, expiryHeight: w.expiryHeight, remainingTxs, remainingValueUqor: w.maxValue - w.usedValue };
  }
  const m = openEvmWindowMsg({ sender: acc.cosmos, blocks: params.blocks, maxTxs: params.maxTxs, maxValue: params.maxValue });
  const res = await broadcastNative(acc, "hybrid", [m], net);
  let after = await read();
  for (let i = 0; i < 10 && !(after.found && after.live); i++) {
    await new Promise((r) => setTimeout(r, 1500));
    after = await read();
  }
  return {
    opened: true,
    txHash: res.txHash,
    live: after.found && after.live,
    expiryHeight: after.expiryHeight,
    remainingTxs: after.maxTxs - after.usedTxs,
    remainingValueUqor: after.maxValue - after.usedValue,
  };
}
