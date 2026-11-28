import {
  BaseError,
  ContractFunctionRevertedError,
  createPublicClient,
  createWalletClient,
  defineChain,
  encodeAbiParameters,
  http,
  type Account,
  type PublicClient,
  type WalletClient,
} from "viem";
import { KageSettlementAbi } from "./abi/KageSettlement.js";
import { qoreExplorerAddressUrl, qoreExplorerTxUrl } from "./adapters/qorechain.js";
import {
  DIANA_CHAIN_ID,
  DIANA_DEFAULT_EVM_RPC,
  EXPLORER_BASE_URL,
} from "./constants.js";
import { toHexBytes } from "./encoding.js";
import { KageTxError, NotReadyError } from "./errors.js";
import type {
  Address,
  ChallengeArgs,
  Hex,
  SignedBatch,
  SignedLeaf,
  SignedMandate,
  SignedRevocation,
  TxResult,
  ViolationCode,
} from "./types.js";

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
  registerMandate(mandate: SignedMandate): Promise<TxResult>;
  revokeMandate(revocation: SignedRevocation): Promise<TxResult>;
  bondOperator(amountWei: bigint): Promise<TxResult>;
  submitBatch(batch: SignedBatch): Promise<TxResult>;
  challengeViolation(args: ChallengeArgs): Promise<TxResult>;
  finalize(batchNo: bigint): Promise<TxResult>;
  withdraw(
    batchNo: bigint,
    leafIndex: number,
    leaf: SignedLeaf,
    proof: Hex[],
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
  ): Promise<TxResult> {
    const { wallet, account } = requireWallet();
    try {
      const { request } = await publicClient.simulateContract({
        address: settlementAddress,
        abi: KageSettlementAbi,
        functionName: fnName as never,
        args: args as never,
        account,
        value,
      });
      const hash = await wallet.writeContract(request);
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

    async submitBatch(batch: SignedBatch): Promise<TxResult> {
      return execWrite("submitBatch", [
        {
          batchNo: batch.header.batchNo,
          prevHeaderHash: batch.header.prevHeaderHash,
          actionRoot: batch.header.actionRoot,
          leafCount: batch.header.leafCount,
          ciphertextHash: batch.header.ciphertextHash,
          submittedAt: batch.header.submittedAt,
        },
        toHexBytes(batch.operatorSig.bytes),
      ]);
    },

    async challengeViolation(args: ChallengeArgs): Promise<TxResult> {
      return execWrite("challengeViolation", [
        args.batchNo,
        VIOLATION_CODE_TO_UINT8[args.violationCode],
        args.leafIndex,
        encodeLeafBytes(args.leaf),
        args.proof,
        args.secondLeaf ? encodeLeafBytes(args.secondLeaf) : "0x",
        args.secondProof ?? [],
      ]);
    },

    async finalize(batchNo: bigint): Promise<TxResult> {
      return execWrite("finalize", [batchNo]);
    },

    async withdraw(
      batchNo: bigint,
      leafIndex: number,
      leaf: SignedLeaf,
      proof: Hex[],
    ): Promise<TxResult> {
      return execWrite("withdraw", [
        batchNo,
        leafIndex,
        encodeLeafBytes(leaf),
        proof,
      ]);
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
        unwatchers.push(
          publicClient.watchContractEvent({
            address: settlementAddress,
            abi: KageSettlementAbi,
            eventName: "BatchChallenged",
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
