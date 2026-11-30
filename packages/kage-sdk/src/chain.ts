import {
  BaseError,
  ContractFunctionRevertedError,
  createPublicClient,
  createWalletClient,
  decodeFunctionData,
  defineChain,
  http,
  keccak256,
  parseEventLogs,
  type Account,
  type PublicClient,
  type WalletClient,
} from "viem";
import { KageSettlementAbi } from "./abi/KageSettlement.js";
import { MockUsdcAbi } from "./abi/MockUSDC.js";
import {
  qoreExplorerAddressUrl,
  qoreExplorerTxUrl,
  qoreToEvmAddress,
  qoreToQorAddress,
} from "./adapters/qorechain.js";
import {
  DIANA_CHAIN_ID,
  DIANA_DEFAULT_EVM_RPC,
  EXPLORER_BASE_URL,
  ZERO_ADDRESS,
  ZERO_BYTES32,
} from "./constants.js";
import { parseBytesField, toHexBytes } from "./encoding.js";
import { KageTxError, NotReadyError } from "./errors.js";
import type {
  Address,
  ChallengeArgs,
  Hex,
  PqPublicKey,
  SignedBatch,
  SignedLeaf,
  SignedMandate,
  SignedRevocation,
  TxResult,
  ViolationCode,
} from "./types.js";

export { qoreToEvmAddress, qoreToQorAddress };

export interface TxOptions {
  gasPrice?: bigint;
  nonce?: number;
}

export interface SubmitBatchOptions extends TxOptions {
  /** The operator's ML-DSA-87 public key (must hash to the bonded operatorKeyHash). */
  operatorKey: PqPublicKey;
  /** The sealed batch payload; keccak256(ciphertext) must equal header.ciphertextHash. */
  ciphertext: Uint8Array;
}

export interface DryRunResult {
  ok: boolean;
  errorName?: string;
  reason?: string;
}

interface EventBase {
  blockNumber: bigint;
  logIndex: number;
  txHash: Hex;
}

/** Contract events, decoded from the compiled KageSettlement ABI. */
export type SettlementEvent =
  | (EventBase & {
      eventName: "MandateRegistered";
      mandateId: Hex;
      user: Address;
      asset: Address;
      totalCap: bigint;
      expiresAt: bigint;
    })
  | (EventBase & { eventName: "MandateRevoked"; mandateId: Hex; revokedAt: bigint })
  | (EventBase & { eventName: "OperatorBonded"; operator: Address; amount: bigint })
  | (EventBase & {
      eventName: "BatchSubmitted";
      batchNo: bigint;
      headerHash: Hex;
      actionRoot: Hex;
      ciphertextHash: Hex;
      leafCount: number;
      windowEndsAt: bigint;
    })
  | (EventBase & {
      eventName: "CiphertextPosted";
      batchNo: bigint;
      /** keccak256 of the posted ciphertext (computed client-side). */
      ciphertextHash: Hex;
      ciphertext: Hex;
    })
  | (EventBase & {
      eventName: "BatchRejected";
      batchNo: bigint;
      /** 1..6 for V1..V6 (the contract enum is 0-based; this is converted). */
      violationCode: number;
      leafHash: Hex;
      challenger: Address;
    })
  | (EventBase & {
      eventName: "OperatorSlashed";
      operator: Address;
      toChallenger: bigint;
      toUser: bigint;
      /** toChallenger + toUser. */
      amount: bigint;
      /** First batch rejected in the same transaction (0n if not found). */
      batchNo: bigint;
    })
  | (EventBase & { eventName: "BatchFinalized"; batchNo: bigint })
  | (EventBase & {
      eventName: "Withdrawn";
      batchNo: bigint;
      leafHash: Hex;
      recipient: Address;
      amount: bigint;
    })
  | (EventBase & { eventName: "Reclaimed"; mandateId: Hex; amount: bigint });

export interface KageClientConfig {
  rpcUrl?: string;
  settlementAddress: Address;
  chainId?: number;
  account?: Account | Address;
  /** First block to search when locating a mandate's registration tx (default 0). */
  deployBlock?: bigint;
  /** Max block range per eth_getLogs request (default 10,000). */
  logChunkSize?: bigint;
}

export interface OnChainMandate {
  /** EVM address that registered (and funded) the mandate; zero if unregistered. */
  user: Address;
  /** Full ML-DSA-87 user key, recovered from the registration calldata ("0x" if unknown). */
  userKey: Hex;
  /** Full ML-DSA-87 agent key, recovered from the registration calldata ("0x" if unknown). */
  agentKey: Hex;
  userKeyHash: Hex;
  agentKeyHash: Hex;
  asset: Address;
  recipients: readonly Address[];
  perTxCap: bigint;
  totalCap: bigint;
  validFrom: bigint;
  expiresAt: bigint;
  revokedAt: bigint;
  deposited: bigint;
  paid: bigint;
  reclaimed: boolean;
  /** Registered, not revoked, not reclaimed. */
  active: boolean;
  registerTxHash?: Hex;
}

export type BatchStatus = "none" | "pending" | "final" | "rejected";

export interface OnChainBatch {
  batchNo: bigint;
  /** headerHash of batchNo - 1 (zero for batch 1); not stored on chain. */
  prevHeaderHash: Hex;
  actionRoot: Hex;
  leafCount: number;
  ciphertextHash: Hex;
  submittedAt: bigint;
  headerHash: Hex;
  windowEndsAt: bigint;
  status: BatchStatus;
  /** Currently bonded operator (the contract has a single operator slot). */
  operator: Address;
  challenged: boolean;
  finalized: boolean;
  /** Alias of windowEndsAt. */
  challengeDeadline: bigint;
}

export interface OperatorInfo {
  operator: Address;
  operatorKeyHash: Hex;
  bond: bigint;
  minBond: bigint;
}

export interface WatchCallbacks {
  onEvent?: (event: SettlementEvent) => void;
  onBatchSubmitted?: (event: Extract<SettlementEvent, { eventName: "BatchSubmitted" }>) => void;
  onChallenged?: (event: Extract<SettlementEvent, { eventName: "BatchRejected" }>) => void;
  onSlashed?: (event: Extract<SettlementEvent, { eventName: "OperatorSlashed" }>) => void;
  onFinalized?: (event: Extract<SettlementEvent, { eventName: "BatchFinalized" }>) => void;
  onWithdrawn?: (event: Extract<SettlementEvent, { eventName: "Withdrawn" }>) => void;
  onError?: (err: unknown) => void;
  pollingIntervalMs?: number;
  fromBlock?: bigint;
}

const VIOLATION_TO_ENUM: Record<ViolationCode, number> = {
  V1: 0,
  V2: 1,
  V3: 2,
  V4: 3,
  V5: 4,
  V6: 5,
};

const STATUS_FROM_ENUM: BatchStatus[] = ["none", "pending", "final", "rejected"];

interface LeafInputArg {
  mandateId: Hex;
  seq: bigint;
  recipient: Address;
  amount: bigint;
  spentAfter: bigint;
  prevLeafHash: Hex;
  taskRef: Hex;
  agentSig: Hex;
  agentKey: Hex;
}

function toLeafInput(leaf: SignedLeaf, agentKey: Hex): LeafInputArg {
  return {
    mandateId: leaf.mandateId,
    seq: leaf.seq,
    recipient: leaf.recipient,
    amount: leaf.amount,
    spentAfter: leaf.spentAfter,
    prevLeafHash: leaf.prevLeafHash,
    taskRef: leaf.taskRef,
    agentSig: toHexBytes(leaf.agentSig.bytes),
    agentKey,
  };
}

function revertErrorName(err: unknown): string | undefined {
  if (err instanceof BaseError) {
    const revertErr = err.walk((e) => e instanceof ContractFunctionRevertedError);
    if (revertErr instanceof ContractFunctionRevertedError) {
      return revertErr.data?.errorName;
    }
  }
  return undefined;
}

export function decodeRevertReason(err: unknown): string {
  if (err instanceof BaseError) {
    const revertErr = err.walk((e) => e instanceof ContractFunctionRevertedError);
    if (revertErr instanceof ContractFunctionRevertedError) {
      return revertErr.data?.errorName ?? revertErr.shortMessage;
    }
    return err.shortMessage;
  }
  return err instanceof Error ? err.message : String(err);
}

export function explorerTx(hash: Hex): string {
  return qoreExplorerTxUrl(EXPLORER_BASE_URL, hash);
}

export function explorerAddress(addr: Address): string {
  return qoreExplorerAddressUrl(EXPLORER_BASE_URL, addr);
}

export interface KageClient {
  readonly chainId: number;
  readonly rpcUrl: string;
  readonly settlementAddress: Address;
  readonly publicClient: PublicClient;
  /** The signer's EVM address, if an account is configured. */
  readonly accountAddress?: Address;
  getMandate(mandateId: Hex): Promise<OnChainMandate>;
  getBatch(batchNo: bigint): Promise<OnChainBatch>;
  isLeafPaid(leafHash: Hex): Promise<boolean>;
  challengeWindow(): Promise<bigint>;
  getHead(): Promise<{ batchNo: bigint; headerHash: Hex }>;
  getOperatorInfo(): Promise<OperatorInfo>;
  getOperatorBond(operator: Address): Promise<{ bond: bigint; minBond: bigint }>;
  getBatchCiphertext(
    batchNo: bigint,
    opts?: { fromBlock?: bigint; toBlock?: bigint },
  ): Promise<Uint8Array | null>;
  scanEvents(opts: {
    fromBlock: bigint;
    toBlock?: bigint;
    chunkSize?: bigint;
  }): Promise<SettlementEvent[]>;
  getChainTime(): Promise<bigint>;
  tokenBalance(asset: Address, owner: Address): Promise<bigint>;
  /** MockUSDC only: public test-token mint. */
  mintMockToken(asset: Address, to: Address, amount: bigint): Promise<TxResult>;
  dryRunChallenge(args: ChallengeArgs): Promise<DryRunResult>;
  /** Approves `totalCap` of the asset if needed, then registers + funds the mandate. */
  registerMandate(mandate: SignedMandate, opts?: { approve?: boolean }): Promise<TxResult>;
  revokeMandate(revocation: SignedRevocation, userKey: PqPublicKey): Promise<TxResult>;
  bondOperator(amountWei: bigint, operatorKey: PqPublicKey): Promise<TxResult>;
  submitBatch(batch: SignedBatch, opts: SubmitBatchOptions): Promise<TxResult>;
  challengeViolation(args: ChallengeArgs, txOpts?: TxOptions): Promise<TxResult>;
  finalize(batchNo: bigint, txOpts?: TxOptions): Promise<TxResult>;
  withdraw(
    batchNo: bigint,
    leafIndex: number,
    leaf: SignedLeaf,
    proof: Hex[],
    txOpts?: TxOptions,
  ): Promise<TxResult>;
  reclaim(mandateId: Hex): Promise<TxResult>;
  watch(callbacks: WatchCallbacks): () => void;
}

export function createKageClient(config: KageClientConfig): KageClient {
  const chainId = config.chainId ?? DIANA_CHAIN_ID;
  const rpcUrl = config.rpcUrl ?? DIANA_DEFAULT_EVM_RPC;
  const settlementAddress = config.settlementAddress;
  const deployBlock = config.deployBlock ?? 0n;
  const logChunkSize = config.logChunkSize ?? 10_000n;

  const chain = defineChain({
    id: chainId,
    name: "QoreChain Diana",
    nativeCurrency: { name: "QOR", symbol: "QOR", decimals: 18 },
    rpcUrls: { default: { http: [rpcUrl] } },
    blockExplorers: {
      default: { name: "Qore Explorer", url: EXPLORER_BASE_URL },
    },
  });

  const publicClient: PublicClient = createPublicClient({
    chain,
    transport: http(rpcUrl),
  });

  const walletClient: WalletClient | null = config.account
    ? createWalletClient({
        account: config.account,
        chain,
        transport: http(rpcUrl),
      })
    : null;

  const accountAddress: Address | undefined = config.account
    ? typeof config.account === "string"
      ? config.account
      : config.account.address
    : undefined;

  /** mandateId -> registration tx hash, learned from scanned events. */
  const mandateTx = new Map<string, Hex>();
  /** mandateId -> full keys recovered from calldata (immutable once registered). */
  const mandateKeys = new Map<string, { userKey: Hex; agentKey: Hex; txHash: Hex }>();

  function requireWallet(): { wallet: WalletClient; account: Account | Address } {
    if (!walletClient || !config.account) {
      throw new NotReadyError(
        "No signer account configured on KageClient",
        "Pass `account` to createKageClient() or provide a key file.",
      );
    }
    return { wallet: walletClient, account: config.account };
  }

  async function latestBlock(): Promise<bigint> {
    return publicClient.getBlockNumber({ cacheTime: 0 });
  }

  function wrapTx(hash: Hex): TxResult {
    return {
      hash,
      async wait() {
        try {
          const receipt = await publicClient.waitForTransactionReceipt({ hash });
          if (receipt.status === "reverted") {
            throw new KageTxError(`Transaction ${hash} reverted`, {
              txHash: hash,
              reason: "reverted",
            });
          }
          return {
            transactionHash: receipt.transactionHash,
            blockNumber: receipt.blockNumber,
            status: receipt.status,
          };
        } catch (err) {
          if (err instanceof KageTxError) throw err;
          throw new KageTxError(
            `Transaction ${hash} failed: ${decodeRevertReason(err)}`,
            { txHash: hash, reason: decodeRevertReason(err) },
          );
        }
      },
    };
  }

  async function execWrite(
    fnName: string,
    args: readonly unknown[],
    value?: bigint,
    txOpts?: TxOptions,
    target: { address: Address; abi: readonly unknown[] } = {
      address: settlementAddress,
      abi: KageSettlementAbi,
    },
  ): Promise<TxResult> {
    const { wallet, account } = requireWallet();
    try {
      const { request } = await publicClient.simulateContract({
        address: target.address,
        abi: target.abi as typeof KageSettlementAbi,
        functionName: fnName as never,
        args: args as never,
        account,
        value,
        gasPrice: txOpts?.gasPrice,
        nonce: txOpts?.nonce,
      } as never);
      const hash = await wallet.writeContract(request as never);
      return wrapTx(hash);
    } catch (err) {
      if (err instanceof KageTxError) throw err;
      const reason = decodeRevertReason(err);
      throw new KageTxError(`Contract call ${fnName} failed: ${reason}`, { reason });
    }
  }

  async function readRawBatch(batchNo: bigint) {
    return publicClient.readContract({
      address: settlementAddress,
      abi: KageSettlementAbi,
      functionName: "getBatch",
      args: [batchNo],
    });
  }

  async function readOperatorInfo(): Promise<OperatorInfo> {
    const [info, minBond] = await Promise.all([
      publicClient.readContract({
        address: settlementAddress,
        abi: KageSettlementAbi,
        functionName: "operatorInfo",
      }),
      publicClient.readContract({
        address: settlementAddress,
        abi: KageSettlementAbi,
        functionName: "minBond",
      }),
    ]);
    return {
      operator: info[0],
      operatorKeyHash: info[1],
      bond: info[2],
      minBond,
    };
  }

  /** Finds the tx that registered `mandateId` by its indexed event topic. */
  async function findMandateTx(mandateId: Hex): Promise<Hex | null> {
    const known = mandateTx.get(mandateId.toLowerCase());
    if (known) return known;
    const end = await latestBlock();
    // Search newest-first: demo mandates are usually recent.
    for (let stop = end; stop >= deployBlock; stop -= logChunkSize) {
      const start =
        stop - logChunkSize + 1n > deployBlock ? stop - logChunkSize + 1n : deployBlock;
      const logs = await publicClient.getContractEvents({
        address: settlementAddress,
        abi: KageSettlementAbi,
        eventName: "MandateRegistered",
        args: { id: mandateId },
        fromBlock: start,
        toBlock: stop,
      });
      const hit = logs[logs.length - 1];
      if (hit?.transactionHash) {
        mandateTx.set(mandateId.toLowerCase(), hit.transactionHash);
        return hit.transactionHash;
      }
      if (start === deployBlock) break;
    }
    return null;
  }

  async function recoverMandateKeys(
    mandateId: Hex,
    userKeyHash: Hex,
    agentKeyHash: Hex,
  ): Promise<{ userKey: Hex; agentKey: Hex; txHash: Hex } | null> {
    const cached = mandateKeys.get(mandateId.toLowerCase());
    if (cached) return cached;
    const txHash = await findMandateTx(mandateId);
    if (!txHash) return null;
    const tx = await publicClient.getTransaction({ hash: txHash });
    try {
      const decoded = decodeFunctionData({ abi: KageSettlementAbi, data: tx.input });
      if (decoded.functionName !== "registerMandate") return null;
      const [, userKey, agentKey] = decoded.args;
      if (
        keccak256(userKey).toLowerCase() !== userKeyHash.toLowerCase() ||
        keccak256(agentKey).toLowerCase() !== agentKeyHash.toLowerCase()
      ) {
        return null;
      }
      const entry = { userKey, agentKey, txHash };
      mandateKeys.set(mandateId.toLowerCase(), entry);
      return entry;
    } catch {
      // Registered through a contract wallet / multicall: calldata is not a direct call.
      return null;
    }
  }

  async function agentKeyFor(mandateId: Hex, provided?: PqPublicKey): Promise<Hex> {
    if (provided) return toHexBytes(provided.bytes);
    const m = await client.getMandate(mandateId);
    return m.agentKey;
  }

  async function encodeChallenge(args: ChallengeArgs) {
    const leafKey = await agentKeyFor(args.leaf.mandateId, args.agentKey);
    const leaf = toLeafInput(args.leaf, leafKey);
    let second = {
      present: false,
      batchNo: 0n,
      leaf: toLeafInput(args.leaf, leafKey),
      proof: [] as Hex[],
    };
    if (args.secondLeaf) {
      const secondKey = await agentKeyFor(
        args.secondLeaf.mandateId,
        args.secondAgentKey ?? args.agentKey,
      );
      second = {
        present: true,
        batchNo: args.secondBatchNo ?? args.batchNo,
        leaf: toLeafInput(args.secondLeaf, secondKey),
        proof: args.secondProof ?? [],
      };
    }
    return [args.batchNo, VIOLATION_TO_ENUM[args.violationCode], leaf, args.proof, second] as const;
  }

  function parseLogs(logs: Parameters<typeof parseEventLogs>[0]["logs"]): SettlementEvent[] {
    const parsed = parseEventLogs({ abi: KageSettlementAbi, logs });
    const out: SettlementEvent[] = [];
    const firstRejectedByTx = new Map<string, bigint>();
    for (const ev of parsed) {
      const base: EventBase = {
        blockNumber: ev.blockNumber ?? 0n,
        logIndex: Number(ev.logIndex ?? 0),
        txHash: (ev.transactionHash ?? ZERO_BYTES32) as Hex,
      };
      switch (ev.eventName) {
        case "MandateRegistered":
          mandateTx.set(ev.args.id.toLowerCase(), base.txHash);
          out.push({
            ...base,
            eventName: "MandateRegistered",
            mandateId: ev.args.id,
            user: ev.args.user,
            asset: ev.args.asset,
            totalCap: ev.args.totalCap,
            expiresAt: ev.args.expiresAt,
          });
          break;
        case "MandateRevoked":
          out.push({
            ...base,
            eventName: "MandateRevoked",
            mandateId: ev.args.id,
            revokedAt: ev.args.revokedAt,
          });
          break;
        case "OperatorBonded":
          out.push({
            ...base,
            eventName: "OperatorBonded",
            operator: ev.args.operator,
            amount: ev.args.bond,
          });
          break;
        case "BatchSubmitted":
          out.push({
            ...base,
            eventName: "BatchSubmitted",
            batchNo: ev.args.batchNo,
            headerHash: ev.args.headerHash,
            actionRoot: ev.args.actionRoot,
            ciphertextHash: ev.args.ciphertextHash,
            leafCount: Number(ev.args.leafCount),
            windowEndsAt: ev.args.windowEndsAt,
          });
          break;
        case "CiphertextPosted":
          out.push({
            ...base,
            eventName: "CiphertextPosted",
            batchNo: ev.args.batchNo,
            ciphertextHash: keccak256(ev.args.ciphertext),
            ciphertext: ev.args.ciphertext,
          });
          break;
        case "BatchRejected":
          if (!firstRejectedByTx.has(base.txHash)) {
            firstRejectedByTx.set(base.txHash, ev.args.batchNo);
          }
          out.push({
            ...base,
            eventName: "BatchRejected",
            batchNo: ev.args.batchNo,
            violationCode: Number(ev.args.code) + 1,
            leafHash: ev.args.leafHash,
            challenger: ev.args.challenger,
          });
          break;
        case "OperatorSlashed":
          out.push({
            ...base,
            eventName: "OperatorSlashed",
            operator: ev.args.operator,
            toChallenger: ev.args.toChallenger,
            toUser: ev.args.toUser,
            amount: ev.args.toChallenger + ev.args.toUser,
            batchNo: firstRejectedByTx.get(base.txHash) ?? 0n,
          });
          break;
        case "BatchFinalized":
          out.push({ ...base, eventName: "BatchFinalized", batchNo: ev.args.batchNo });
          break;
        case "Withdrawn":
          out.push({
            ...base,
            eventName: "Withdrawn",
            batchNo: ev.args.batchNo,
            leafHash: ev.args.leafHash,
            recipient: ev.args.recipient,
            amount: ev.args.amount,
          });
          break;
        case "Reclaimed":
          out.push({
            ...base,
            eventName: "Reclaimed",
            mandateId: ev.args.id,
            amount: ev.args.amount,
          });
          break;
      }
    }
    return out;
  }

  const client: KageClient = {
    chainId,
    rpcUrl,
    settlementAddress,
    publicClient,
    accountAddress,

    async getMandate(mandateId: Hex): Promise<OnChainMandate> {
      const m = await publicClient.readContract({
        address: settlementAddress,
        abi: KageSettlementAbi,
        functionName: "getMandate",
        args: [mandateId],
      });
      const registered = m.user !== ZERO_ADDRESS;
      const keys = registered
        ? await recoverMandateKeys(mandateId, m.userKeyHash, m.agentKeyHash)
        : null;
      return {
        user: m.user,
        userKey: keys?.userKey ?? "0x",
        agentKey: keys?.agentKey ?? "0x",
        userKeyHash: m.userKeyHash,
        agentKeyHash: m.agentKeyHash,
        asset: m.asset,
        recipients: m.recipients,
        perTxCap: m.perTxCap,
        totalCap: m.totalCap,
        validFrom: m.validFrom,
        expiresAt: m.expiresAt,
        revokedAt: m.revokedAt,
        deposited: m.deposited,
        paid: m.paid,
        reclaimed: m.reclaimed,
        active: registered && m.revokedAt === 0n && !m.reclaimed,
        registerTxHash: keys?.txHash,
      };
    },

    async getBatch(batchNo: bigint): Promise<OnChainBatch> {
      const [b, prev, info] = await Promise.all([
        readRawBatch(batchNo),
        batchNo > 1n ? readRawBatch(batchNo - 1n) : Promise.resolve(null),
        readOperatorInfo().catch(() => null),
      ]);
      const status = STATUS_FROM_ENUM[b.status] ?? "none";
      return {
        batchNo,
        prevHeaderHash: prev ? prev.headerHash : ZERO_BYTES32,
        actionRoot: b.actionRoot,
        leafCount: Number(b.leafCount),
        ciphertextHash: b.ciphertextHash,
        submittedAt: b.submittedAt,
        headerHash: b.headerHash,
        windowEndsAt: b.windowEndsAt,
        status,
        operator: info?.operator ?? ZERO_ADDRESS,
        challenged: status === "rejected",
        finalized: status === "final",
        challengeDeadline: b.windowEndsAt,
      };
    },

    async isLeafPaid(leafHash: Hex): Promise<boolean> {
      return publicClient.readContract({
        address: settlementAddress,
        abi: KageSettlementAbi,
        functionName: "isLeafPaid",
        args: [leafHash],
      });
    },

    async challengeWindow(): Promise<bigint> {
      return publicClient.readContract({
        address: settlementAddress,
        abi: KageSettlementAbi,
        functionName: "challengeWindow",
      });
    },

    async getHead(): Promise<{ batchNo: bigint; headerHash: Hex }> {
      const [batchNo, headerHash] = await Promise.all([
        publicClient.readContract({
          address: settlementAddress,
          abi: KageSettlementAbi,
          functionName: "headBatchNo",
        }),
        publicClient.readContract({
          address: settlementAddress,
          abi: KageSettlementAbi,
          functionName: "headHeaderHash",
        }),
      ]);
      return { batchNo, headerHash };
    },

    getOperatorInfo: readOperatorInfo,

    async getOperatorBond(operator: Address): Promise<{ bond: bigint; minBond: bigint }> {
      const info = await readOperatorInfo();
      const isCurrent = info.operator.toLowerCase() === operator.toLowerCase();
      return { bond: isCurrent ? info.bond : 0n, minBond: info.minBond };
    },

    async getBatchCiphertext(batchNo, opts) {
      const toBlock = opts?.toBlock ?? (await latestBlock());
      const fromBlock = opts?.fromBlock ?? deployBlock;
      const logs = await publicClient.getContractEvents({
        address: settlementAddress,
        abi: KageSettlementAbi,
        eventName: "CiphertextPosted",
        args: { batchNo },
        fromBlock,
        toBlock,
      });
      if (logs.length === 0) return null;
      // Batch numbers are reused after a rejection: prefer the payload that matches
      // the batch currently stored on chain.
      let expected: string | null = null;
      try {
        expected = (await readRawBatch(batchNo)).ciphertextHash.toLowerCase();
      } catch {
        expected = null;
      }
      for (let i = logs.length - 1; i >= 0; i--) {
        const ct = logs[i]!.args.ciphertext;
        if (!ct) continue;
        if (!expected || keccak256(ct).toLowerCase() === expected) {
          return parseBytesField(ct);
        }
      }
      const last = logs[logs.length - 1]!.args.ciphertext;
      return last ? parseBytesField(last) : null;
    },

    async scanEvents(opts) {
      const endBlock = opts.toBlock ?? (await latestBlock());
      const chunkSize = opts.chunkSize ?? logChunkSize;
      const out: SettlementEvent[] = [];
      if (opts.fromBlock > endBlock) return out;
      for (let start = opts.fromBlock; start <= endBlock; start += chunkSize) {
        const stop = start + chunkSize - 1n < endBlock ? start + chunkSize - 1n : endBlock;
        const logs = await publicClient.getLogs({
          address: settlementAddress,
          fromBlock: start,
          toBlock: stop,
        });
        out.push(...parseLogs(logs));
      }
      out.sort((a, b) =>
        a.blockNumber !== b.blockNumber
          ? a.blockNumber < b.blockNumber
            ? -1
            : 1
          : a.logIndex - b.logIndex,
      );
      return out;
    },

    async getChainTime(): Promise<bigint> {
      const block = await publicClient.getBlock({ blockTag: "latest" });
      return block.timestamp;
    },

    async tokenBalance(asset: Address, owner: Address): Promise<bigint> {
      return publicClient.readContract({
        address: asset,
        abi: MockUsdcAbi,
        functionName: "balanceOf",
        args: [owner],
      });
    },

    async mintMockToken(asset: Address, to: Address, amount: bigint): Promise<TxResult> {
      return execWrite("mint", [to, amount], undefined, undefined, {
        address: asset,
        abi: MockUsdcAbi,
      });
    },

    async dryRunChallenge(args: ChallengeArgs): Promise<DryRunResult> {
      try {
        await publicClient.simulateContract({
          address: settlementAddress,
          abi: KageSettlementAbi,
          functionName: "challengeViolation",
          args: (await encodeChallenge(args)) as never,
          account: config.account,
        });
        return { ok: true };
      } catch (err) {
        return { ok: false, errorName: revertErrorName(err), reason: decodeRevertReason(err) };
      }
    },

    async registerMandate(
      mandate: SignedMandate,
      opts?: { approve?: boolean },
    ): Promise<TxResult> {
      const { account } = requireWallet();
      const owner = typeof account === "string" ? account : account.address;
      if (opts?.approve !== false) {
        const allowance = await publicClient.readContract({
          address: mandate.asset,
          abi: MockUsdcAbi,
          functionName: "allowance",
          args: [owner, settlementAddress],
        });
        if (allowance < mandate.totalCap) {
          const approveTx = await execWrite(
            "approve",
            [settlementAddress, mandate.totalCap],
            undefined,
            undefined,
            { address: mandate.asset, abi: MockUsdcAbi },
          );
          await approveTx.wait();
        }
      }
      const tx = await execWrite("registerMandate", [
        {
          asset: mandate.asset,
          recipients: mandate.recipients,
          perTxCap: mandate.perTxCap,
          totalCap: mandate.totalCap,
          validFrom: mandate.validFrom,
          expiresAt: mandate.expiresAt,
        },
        toHexBytes(mandate.userKey.bytes),
        toHexBytes(mandate.agentKey.bytes),
        toHexBytes(mandate.userSig.bytes),
      ]);
      mandateTx.set(mandate.id.toLowerCase(), tx.hash);
      return tx;
    },

    async revokeMandate(revocation: SignedRevocation, userKey: PqPublicKey): Promise<TxResult> {
      return execWrite("revokeMandate", [
        revocation.mandateId,
        revocation.revokedAt,
        toHexBytes(userKey.bytes),
        toHexBytes(revocation.userSig.bytes),
      ]);
    },

    async bondOperator(amountWei: bigint, operatorKey: PqPublicKey): Promise<TxResult> {
      return execWrite("bondOperator", [toHexBytes(operatorKey.bytes)], amountWei);
    },

    async submitBatch(batch: SignedBatch, opts: SubmitBatchOptions): Promise<TxResult> {
      if (!opts?.operatorKey || !opts?.ciphertext) {
        throw new NotReadyError(
          "submitBatch requires operatorKey and ciphertext",
          "Pass { operatorKey, ciphertext } from the sealed batch.",
        );
      }
      return execWrite(
        "submitBatch",
        [
          {
            batchNo: batch.header.batchNo,
            prevHeaderHash: batch.header.prevHeaderHash,
            actionRoot: batch.header.actionRoot,
            leafCount: batch.header.leafCount,
            ciphertextHash: batch.header.ciphertextHash,
            submittedAt: batch.header.submittedAt,
          },
          toHexBytes(opts.operatorKey.bytes),
          toHexBytes(batch.operatorSig.bytes),
          toHexBytes(opts.ciphertext),
        ],
        undefined,
        opts,
      );
    },

    async challengeViolation(args: ChallengeArgs, txOpts?: TxOptions): Promise<TxResult> {
      return execWrite("challengeViolation", await encodeChallenge(args), undefined, txOpts);
    },

    async finalize(batchNo: bigint, txOpts?: TxOptions): Promise<TxResult> {
      return execWrite("finalize", [batchNo], undefined, txOpts);
    },

    async withdraw(batchNo, _leafIndex, leaf, proof, txOpts) {
      const agentKey = await agentKeyFor(leaf.mandateId);
      return execWrite(
        "withdraw",
        [batchNo, toLeafInput(leaf, agentKey), proof],
        undefined,
        txOpts,
      );
    },

    async reclaim(mandateId: Hex): Promise<TxResult> {
      return execWrite("reclaim", [mandateId]);
    },

    watch(callbacks: WatchCallbacks): () => void {
      const interval = callbacks.pollingIntervalMs ?? 4000;
      let next: bigint | null = callbacks.fromBlock ?? null;
      let stopped = false;
      let busy = false;
      const poll = async () => {
        if (busy || stopped) return;
        busy = true;
        try {
          const head = await latestBlock();
          if (next === null) next = head + 1n;
          if (next <= head) {
            const events = await client.scanEvents({ fromBlock: next, toBlock: head });
            next = head + 1n;
            for (const ev of events) {
              callbacks.onEvent?.(ev);
              if (ev.eventName === "BatchSubmitted") callbacks.onBatchSubmitted?.(ev);
              else if (ev.eventName === "BatchRejected") callbacks.onChallenged?.(ev);
              else if (ev.eventName === "OperatorSlashed") callbacks.onSlashed?.(ev);
              else if (ev.eventName === "BatchFinalized") callbacks.onFinalized?.(ev);
              else if (ev.eventName === "Withdrawn") callbacks.onWithdrawn?.(ev);
            }
          }
        } catch (err) {
          callbacks.onError?.(err);
        } finally {
          busy = false;
        }
      };
      const timer = setInterval(() => void poll(), interval);
      void poll();
      return () => {
        stopped = true;
        clearInterval(timer);
      };
    },
  };

  return client;
}
