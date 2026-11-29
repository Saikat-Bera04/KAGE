import {
  BaseError,
  ContractFunctionRevertedError,
  createPublicClient,
  createWalletClient,
  decodeFunctionData,
  defineChain,
  encodeAbiParameters,
  http,
  parseEventLogs,
  type Account,
  type PublicClient,
  type WalletClient,
} from "viem";
import { KageSettlementAbi } from "./abi/KageSettlement.js";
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

const SUBMIT_BATCH_WITH_CIPHERTEXT_ABI = [
  {
    type: "function",
    name: "submitBatch",
    inputs: [
      {
        name: "header",
        type: "tuple",
        components: [
          { name: "batchNo", type: "uint64" },
          { name: "prevHeaderHash", type: "bytes32" },
          { name: "actionRoot", type: "bytes32" },
          { name: "leafCount", type: "uint32" },
          { name: "ciphertextHash", type: "bytes32" },
          { name: "submittedAt", type: "uint64" },
        ],
      },
      { name: "operatorKey", type: "bytes" },
      { name: "operatorSig", type: "bytes" },
      { name: "ciphertext", type: "bytes" },
    ],
    outputs: [{ name: "headerHash", type: "bytes32" }],
    stateMutability: "nonpayable",
  },
] as const;

export interface TxOptions {
  gasPrice?: bigint;
  nonce?: number;
}

export interface SubmitBatchOptions extends TxOptions {
  operatorKey?: PqPublicKey;
  ciphertext?: Uint8Array;
}

export interface DryRunResult {
  ok: boolean;
  errorName?: string;
  reason?: string;
}

export type SettlementEvent =
  | {
      eventName: "MandateRegistered";
      blockNumber: bigint;
      logIndex: number;
      txHash: Hex;
      mandateId: Hex;
      asset: Address;
    }
  | {
      eventName: "MandateRevoked";
      blockNumber: bigint;
      logIndex: number;
      txHash: Hex;
      mandateId: Hex;
      revokedAt: bigint;
    }
  | {
      eventName: "OperatorBonded";
      blockNumber: bigint;
      logIndex: number;
      txHash: Hex;
      operator: Address;
      amount: bigint;
    }
  | {
      eventName: "BatchSubmitted";
      blockNumber: bigint;
      logIndex: number;
      txHash: Hex;
      batchNo: bigint;
      headerHash: Hex;
      actionRoot: Hex;
      ciphertextHash: Hex;
    }
  | {
      eventName: "CiphertextPosted";
      blockNumber: bigint;
      logIndex: number;
      txHash: Hex;
      batchNo: bigint;
      ciphertextHash: Hex;
      ciphertext: Hex;
    }
  | {
      eventName: "BatchRejected" | "BatchChallenged";
      blockNumber: bigint;
      logIndex: number;
      txHash: Hex;
      batchNo: bigint;
      violationCode: number;
      leafIndex: number;
    }
  | {
      eventName: "OperatorSlashed";
      blockNumber: bigint;
      logIndex: number;
      txHash: Hex;
      operator: Address;
      batchNo: bigint;
      amount: bigint;
    }
  | {
      eventName: "BatchFinalized";
      blockNumber: bigint;
      logIndex: number;
      txHash: Hex;
      batchNo: bigint;
      headerHash: Hex;
    }
  | {
      eventName: "Withdrawn";
      blockNumber: bigint;
      logIndex: number;
      txHash: Hex;
      batchNo: bigint;
      leafHash: Hex;
      recipient: Address;
      amount: bigint;
    };

export interface KageClientConfig {
  rpcUrl?: string;
  settlementAddress: Address;
  chainId?: number;
  account?: Account | Address;
}

export interface OnChainMandate {
  userKey: Hex;
  agentKey: Hex;
  asset: Address;
  recipients: readonly Address[];
  perTxCap: bigint;
  totalCap: bigint;
  validFrom: bigint;
  expiresAt: bigint;
  revokedAt: bigint;
  active: boolean;
}

export interface OnChainBatch {
  batchNo: bigint;
  prevHeaderHash: Hex;
  actionRoot: Hex;
  leafCount: number;
  ciphertextHash: Hex;
  submittedAt: bigint;
  headerHash: Hex;
  operator: Address;
  challenged: boolean;
  finalized: boolean;
  challengeDeadline: bigint;
}

export interface WatchCallbacks {
  onBatchSubmitted?: (event: {
    batchNo: bigint;
    headerHash: Hex;
    actionRoot: Hex;
    ciphertextHash: Hex;
    txHash: Hex;
  }) => void;
  onChallenged?: (event: {
    batchNo: bigint;
    violationCode: number;
    leafIndex: number;
    txHash: Hex;
  }) => void;
  onSlashed?: (event: {
    operator: Address;
    batchNo: bigint;
    amount: bigint;
    txHash: Hex;
  }) => void;
  onFinalized?: (event: {
    batchNo: bigint;
    headerHash: Hex;
    txHash: Hex;
  }) => void;
  onWithdrawn?: (event: {
    batchNo: bigint;
    leafHash: Hex;
    recipient: Address;
    amount: bigint;
    txHash: Hex;
  }) => void;
  pollingIntervalMs?: number;
}

const VIOLATION_CODE_TO_UINT8: Record<ViolationCode, number> = {
  V1: 1,
  V2: 2,
  V3: 3,
  V4: 4,
  V5: 5,
  V6: 6,
};

function encodeLeafBytes(leaf: SignedLeaf): Hex {
  return encodeAbiParameters(
    [
      { type: "bytes32" },
      { type: "uint64" },
      { type: "address" },
      { type: "uint256" },
      { type: "uint256" },
      { type: "bytes32" },
      { type: "bytes32" },
      { type: "bytes" },
    ],
    [
      leaf.mandateId,
      leaf.seq,
      leaf.recipient,
      leaf.amount,
      leaf.spentAfter,
      leaf.prevLeafHash,
      leaf.taskRef,
      toHexBytes(leaf.agentSig.bytes),
    ],
  );
}

function decodeRevertReason(err: unknown): string {
  if (err instanceof BaseError) {
    const revertErr = err.walk(
      (e) => e instanceof ContractFunctionRevertedError,
    );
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
  getMandate(mandateId: Hex): Promise<OnChainMandate>;
  getBatch(batchNo: bigint): Promise<OnChainBatch>;
  isLeafPaid(leafHash: Hex): Promise<boolean>;
  challengeWindow(): Promise<bigint>;
  getHead(): Promise<{ batchNo: bigint; headerHash: Hex }>;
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
  dryRunChallenge(args: ChallengeArgs): Promise<DryRunResult>;
  registerMandate(mandate: SignedMandate): Promise<TxResult>;
  revokeMandate(revocation: SignedRevocation): Promise<TxResult>;
  bondOperator(amountWei: bigint): Promise<TxResult>;
  submitBatch(batch: SignedBatch, opts?: SubmitBatchOptions): Promise<TxResult>;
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

  function requireWallet(): { wallet: WalletClient; account: Account | Address } {
    if (!walletClient || !config.account) {
      throw new NotReadyError(
        "No signer account configured on KageClient",
        "Pass `account` to createKageClient() or provide a key file.",
      );
    }
    return { wallet: walletClient, account: config.account };
  }

  async function execWrite(
    fnName: string,
    args: readonly unknown[],
    value?: bigint,
    txOpts?: TxOptions,
    abiOverride?: readonly unknown[],
  ): Promise<TxResult> {
    const { wallet, account } = requireWallet();
    try {
      const { request } = await publicClient.simulateContract({
        address: settlementAddress,
        abi: (abiOverride ?? KageSettlementAbi) as typeof KageSettlementAbi,
        functionName: fnName as never,
        args: args as never,
        account,
        value,
        gasPrice: txOpts?.gasPrice,
        nonce: txOpts?.nonce,
      });
      const hash = await wallet.writeContract(request as never);
      return {
        hash,
        async wait() {
          try {
            const receipt = await publicClient.waitForTransactionReceipt({
              hash,
            });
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
    } catch (err) {
      if (err instanceof KageTxError) throw err;
      throw new KageTxError(
        `Contract call ${fnName} failed: ${decodeRevertReason(err)}`,
        { reason: decodeRevertReason(err) },
      );
    }
  }

  return {
    chainId,
    rpcUrl,
    settlementAddress,
    publicClient,

    async getMandate(mandateId: Hex): Promise<OnChainMandate> {
      const res = await publicClient.readContract({
        address: settlementAddress,
        abi: KageSettlementAbi,
        functionName: "getMandate",
        args: [mandateId],
      });
      return res as OnChainMandate;
    },

    async getBatch(batchNo: bigint): Promise<OnChainBatch> {
      const res = await publicClient.readContract({
        address: settlementAddress,
        abi: KageSettlementAbi,
        functionName: "getBatch",
        args: [batchNo],
      });
      return res as OnChainBatch;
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
      try {
        const latest = await publicClient.readContract({
          address: settlementAddress,
          abi: KageSettlementAbi,
          functionName: "latestBatchNo",
        });
        if (latest === 0n) {
          return { batchNo: 0n, headerHash: ZERO_BYTES32 };
        }
        const b = await this.getBatch(latest);
        return { batchNo: b.batchNo, headerHash: b.headerHash };
      } catch {
        const latestBlock = await publicClient.getBlockNumber();
        const logs = await publicClient.getLogs({
          address: settlementAddress,
          fromBlock: 0n,
          toBlock: latestBlock,
        });
        const parsed = parseEventLogs({
          abi: KageSettlementAbi,
          logs,
        });
        let maxNo = 0n;
        let maxHash: Hex = ZERO_BYTES32;
        for (const ev of parsed) {
          if (ev.eventName === "BatchSubmitted" && ev.args.batchNo > maxNo) {
            maxNo = ev.args.batchNo;
            maxHash = ev.args.headerHash;
          }
        }
        return { batchNo: maxNo, headerHash: maxHash };
      }
    },

    async getOperatorBond(
      operator: Address,
    ): Promise<{ bond: bigint; minBond: bigint }> {
      let minBond = 20n * 10n ** 18n;
      try {
        minBond = await publicClient.readContract({
          address: settlementAddress,
          abi: KageSettlementAbi,
          functionName: "minBond",
        });
      } catch {
        // default 20 QOR
      }
      try {
        const bond = await publicClient.readContract({
          address: settlementAddress,
          abi: KageSettlementAbi,
          functionName: "operatorBond",
          args: [operator],
        });
        return { bond, minBond };
      } catch {
        return { bond: 0n, minBond };
      }
    },

    async getBatchCiphertext(
      batchNo: bigint,
      opts?: { fromBlock?: bigint; toBlock?: bigint },
    ): Promise<Uint8Array | null> {
      const toBlock = opts?.toBlock ?? (await publicClient.getBlockNumber());
      const fromBlock = opts?.fromBlock ?? 0n;
      const logs = await publicClient.getLogs({
        address: settlementAddress,
        fromBlock,
        toBlock,
      });
      const parsed = parseEventLogs({
        abi: KageSettlementAbi,
        logs,
      });
      for (const ev of parsed) {
        if (
          ev.eventName === "CiphertextPosted" &&
          ev.args.batchNo === batchNo
        ) {
          return parseBytesField(ev.args.ciphertext);
        }
      }
      for (const ev of parsed) {
        if (
          ev.eventName === "BatchSubmitted" &&
          ev.args.batchNo === batchNo &&
          ev.transactionHash
        ) {
          const tx = await publicClient.getTransaction({
            hash: ev.transactionHash,
          });
          try {
            const decoded = decodeFunctionData({
              abi: SUBMIT_BATCH_WITH_CIPHERTEXT_ABI,
              data: tx.input,
            });
            if (decoded.functionName === "submitBatch") {
              const ct = decoded.args[3];
              return parseBytesField(ct);
            }
          } catch {
            // 2-arg submitBatch has no ciphertext in calldata
          }
        }
      }
      return null;
    },

    async scanEvents(opts: {
      fromBlock: bigint;
      toBlock?: bigint;
      chunkSize?: bigint;
    }): Promise<SettlementEvent[]> {
      const endBlock = opts.toBlock ?? (await publicClient.getBlockNumber());
      const chunkSize = opts.chunkSize ?? 2000n;
      const out: SettlementEvent[] = [];

      if (opts.fromBlock > endBlock) {
        return out;
      }

      for (let start = opts.fromBlock; start <= endBlock; start += chunkSize) {
        const stop =
          start + chunkSize - 1n < endBlock
            ? start + chunkSize - 1n
            : endBlock;
        const logs = await publicClient.getLogs({
          address: settlementAddress,
          fromBlock: start,
          toBlock: stop,
        });
        const parsed = parseEventLogs({
          abi: KageSettlementAbi,
          logs,
        });
        for (const ev of parsed) {
          const base = {
            blockNumber: ev.blockNumber ?? 0n,
            logIndex: Number(ev.logIndex ?? 0),
            txHash: (ev.transactionHash ?? ZERO_BYTES32) as Hex,
          };
          if (ev.eventName === "MandateRegistered") {
            out.push({
              ...base,
              eventName: "MandateRegistered",
              mandateId: ev.args.mandateId,
              asset: ev.args.asset,
            });
          } else if (ev.eventName === "MandateRevoked") {
            out.push({
              ...base,
              eventName: "MandateRevoked",
              mandateId: ev.args.mandateId,
              revokedAt: ev.args.revokedAt,
            });
          } else if (ev.eventName === "OperatorBonded") {
            out.push({
              ...base,
              eventName: "OperatorBonded",
              operator: ev.args.operator,
              amount: ev.args.amount,
            });
          } else if (ev.eventName === "BatchSubmitted") {
            out.push({
              ...base,
              eventName: "BatchSubmitted",
              batchNo: ev.args.batchNo,
              headerHash: ev.args.headerHash,
              actionRoot: ev.args.actionRoot,
              ciphertextHash: ev.args.ciphertextHash,
            });
          } else if (ev.eventName === "CiphertextPosted") {
            out.push({
              ...base,
              eventName: "CiphertextPosted",
              batchNo: ev.args.batchNo,
              ciphertextHash: ev.args.ciphertextHash,
              ciphertext: ev.args.ciphertext,
            });
          } else if (
            ev.eventName === "BatchRejected" ||
            ev.eventName === "BatchChallenged"
          ) {
            out.push({
              ...base,
              eventName: ev.eventName,
              batchNo: ev.args.batchNo,
              violationCode: ev.args.violationCode,
              leafIndex: ev.args.leafIndex,
            });
          } else if (ev.eventName === "OperatorSlashed") {
            out.push({
              ...base,
              eventName: "OperatorSlashed",
              operator: ev.args.operator,
              batchNo: ev.args.batchNo,
              amount: ev.args.amount,
            });
          } else if (ev.eventName === "BatchFinalized") {
            out.push({
              ...base,
              eventName: "BatchFinalized",
              batchNo: ev.args.batchNo,
              headerHash: ev.args.headerHash,
            });
          } else if (ev.eventName === "Withdrawn") {
            out.push({
              ...base,
              eventName: "Withdrawn",
              batchNo: ev.args.batchNo,
              leafHash: ev.args.leafHash,
              recipient: ev.args.recipient,
              amount: ev.args.amount,
            });
          }
        }
      }

      out.sort((a, b) => {
        if (a.blockNumber !== b.blockNumber) {
          return a.blockNumber < b.blockNumber ? -1 : 1;
        }
        return a.logIndex - b.logIndex;
      });
      return out;
    },

    async dryRunChallenge(args: ChallengeArgs): Promise<DryRunResult> {
      try {
        await publicClient.simulateContract({
          address: settlementAddress,
          abi: KageSettlementAbi,
          functionName: "challengeViolation",
          args: [
            args.batchNo,
            VIOLATION_CODE_TO_UINT8[args.violationCode],
            args.leafIndex,
            encodeLeafBytes(args.leaf),
            args.proof,
            args.secondLeaf ? encodeLeafBytes(args.secondLeaf) : "0x",
            args.secondProof ?? [],
          ],
          account: config.account,
        });
        return { ok: true };
      } catch (err) {
        let errorName: string | undefined;
        if (err instanceof BaseError) {
          const revertErr = err.walk(
            (e) => e instanceof ContractFunctionRevertedError,
          );
          if (revertErr instanceof ContractFunctionRevertedError) {
            errorName = revertErr.data?.errorName;
          }
        }
        return {
          ok: false,
          errorName,
          reason: decodeRevertReason(err),
        };
      }
    },

    async registerMandate(mandate: SignedMandate): Promise<TxResult> {
      return execWrite("registerMandate", [
        {
          userKey: toHexBytes(mandate.userKey.bytes),
          agentKey: toHexBytes(mandate.agentKey.bytes),
          asset: mandate.asset,
          recipients: mandate.recipients,
          perTxCap: mandate.perTxCap,
          totalCap: mandate.totalCap,
          validFrom: mandate.validFrom,
          expiresAt: mandate.expiresAt,
        },
        toHexBytes(mandate.userSig.bytes),
      ]);
    },

    async revokeMandate(revocation: SignedRevocation): Promise<TxResult> {
      return execWrite("revokeMandate", [
        revocation.mandateId,
        revocation.revokedAt,
        toHexBytes(revocation.userSig.bytes),
      ]);
    },

    async bondOperator(amountWei: bigint): Promise<TxResult> {
      return execWrite("bondOperator", [], amountWei);
    },

    async submitBatch(
      batch: SignedBatch,
      opts?: SubmitBatchOptions,
    ): Promise<TxResult> {
      const headerArg = {
        batchNo: batch.header.batchNo,
        prevHeaderHash: batch.header.prevHeaderHash,
        actionRoot: batch.header.actionRoot,
        leafCount: batch.header.leafCount,
        ciphertextHash: batch.header.ciphertextHash,
        submittedAt: batch.header.submittedAt,
      };
      if (opts?.operatorKey && opts?.ciphertext) {
        try {
          return await execWrite(
            "submitBatch",
            [
              headerArg,
              toHexBytes(opts.operatorKey.bytes),
              toHexBytes(batch.operatorSig.bytes),
              toHexBytes(opts.ciphertext),
            ],
            undefined,
            opts,
            SUBMIT_BATCH_WITH_CIPHERTEXT_ABI,
          );
        } catch (err) {
          const msg = err instanceof Error ? err.message : String(err);
          // Fallback to 2-arg submitBatch only if contract selector mismatch
          if (
            msg.includes("does not exist") ||
            msg.includes("unrecognized") ||
            msg.includes("selector")
          ) {
            return execWrite(
              "submitBatch",
              [headerArg, toHexBytes(batch.operatorSig.bytes)],
              undefined,
              opts,
            );
          }
          throw err;
        }
      }
      return execWrite(
        "submitBatch",
        [headerArg, toHexBytes(batch.operatorSig.bytes)],
        undefined,
        opts,
      );
    },

    async challengeViolation(
      args: ChallengeArgs,
      txOpts?: TxOptions,
    ): Promise<TxResult> {
      return execWrite(
        "challengeViolation",
        [
          args.batchNo,
          VIOLATION_CODE_TO_UINT8[args.violationCode],
          args.leafIndex,
          encodeLeafBytes(args.leaf),
          args.proof,
          args.secondLeaf ? encodeLeafBytes(args.secondLeaf) : "0x",
          args.secondProof ?? [],
        ],
        undefined,
        txOpts,
      );
    },

    async finalize(batchNo: bigint, txOpts?: TxOptions): Promise<TxResult> {
      return execWrite("finalize", [batchNo], undefined, txOpts);
    },

    async withdraw(
      batchNo: bigint,
      leafIndex: number,
      leaf: SignedLeaf,
      proof: Hex[],
      txOpts?: TxOptions,
    ): Promise<TxResult> {
      return execWrite(
        "withdraw",
        [batchNo, leafIndex, encodeLeafBytes(leaf), proof],
        undefined,
        txOpts,
      );
    },

    async reclaim(mandateId: Hex): Promise<TxResult> {
      return execWrite("reclaim", [mandateId]);
    },

    watch(callbacks: WatchCallbacks): () => void {
      const unwatchers: Array<() => void> = [];
      const pollingInterval = callbacks.pollingIntervalMs ?? 4000;

      if (callbacks.onBatchSubmitted) {
        unwatchers.push(
          publicClient.watchContractEvent({
            address: settlementAddress,
            abi: KageSettlementAbi,
            eventName: "BatchSubmitted",
            pollingInterval,
            onLogs(logs) {
              for (const log of logs) {
                const args = log.args;
                if (
                  args.batchNo !== undefined &&
                  args.headerHash &&
                  args.actionRoot &&
                  args.ciphertextHash
                ) {
                  callbacks.onBatchSubmitted?.({
                    batchNo: args.batchNo,
                    headerHash: args.headerHash,
                    actionRoot: args.actionRoot,
                    ciphertextHash: args.ciphertextHash,
                    txHash: log.transactionHash,
                  });
                }
              }
            },
          }),
        );
      }

      if (callbacks.onChallenged) {
        for (const eventName of ["BatchChallenged", "BatchRejected"] as const) {
          unwatchers.push(
            publicClient.watchContractEvent({
              address: settlementAddress,
              abi: KageSettlementAbi,
              eventName,
              pollingInterval,
              onLogs(logs) {
                for (const log of logs) {
                  const args = log.args;
                  if (
                    args.batchNo !== undefined &&
                    args.violationCode !== undefined &&
                    args.leafIndex !== undefined
                  ) {
                    callbacks.onChallenged?.({
                      batchNo: args.batchNo,
                      violationCode: args.violationCode,
                      leafIndex: args.leafIndex,
                      txHash: log.transactionHash,
                    });
                  }
                }
              },
            }),
          );
        }
      }

      if (callbacks.onSlashed) {
        unwatchers.push(
          publicClient.watchContractEvent({
            address: settlementAddress,
            abi: KageSettlementAbi,
            eventName: "OperatorSlashed",
            pollingInterval,
            onLogs(logs) {
              for (const log of logs) {
                const args = log.args;
                if (
                  args.operator &&
                  args.batchNo !== undefined &&
                  args.amount !== undefined
                ) {
                  callbacks.onSlashed?.({
                    operator: args.operator,
                    batchNo: args.batchNo,
                    amount: args.amount,
                    txHash: log.transactionHash,
                  });
                }
              }
            },
          }),
        );
      }

      if (callbacks.onFinalized) {
        unwatchers.push(
          publicClient.watchContractEvent({
            address: settlementAddress,
            abi: KageSettlementAbi,
            eventName: "BatchFinalized",
            pollingInterval,
            onLogs(logs) {
              for (const log of logs) {
                const args = log.args;
                if (args.batchNo !== undefined && args.headerHash) {
                  callbacks.onFinalized?.({
                    batchNo: args.batchNo,
                    headerHash: args.headerHash,
                    txHash: log.transactionHash,
                  });
                }
              }
            },
          }),
        );
      }

      if (callbacks.onWithdrawn) {
        unwatchers.push(
          publicClient.watchContractEvent({
            address: settlementAddress,
            abi: KageSettlementAbi,
            eventName: "Withdrawn",
            pollingInterval,
            onLogs(logs) {
              for (const log of logs) {
                const args = log.args;
                if (
                  args.batchNo !== undefined &&
                  args.leafHash &&
                  args.recipient &&
                  args.amount !== undefined
                ) {
                  callbacks.onWithdrawn?.({
                    batchNo: args.batchNo,
                    leafHash: args.leafHash,
                    recipient: args.recipient,
                    amount: args.amount,
                    txHash: log.transactionHash,
                  });
                }
              }
            },
          }),
        );
      }

      return () => {
        for (const unwatch of unwatchers) {
          unwatch();
        }
      };
    },
  };
}
