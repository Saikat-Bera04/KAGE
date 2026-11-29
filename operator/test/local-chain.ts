import { createServer, type Server } from "node:http";
import {
  decodeAbiParameters,
  decodeFunctionData,
  encodeAbiParameters,
  encodeEventTopics,
  encodeFunctionResult,
  keccak256,
  parseTransaction,
  recoverTransactionAddress,
  toHex,
  type Address,
  type Hex,
} from "viem";
import {
  buildMandate,
  checkV2,
  checkV3,
  checkV4,
  checkV5,
  checkV6,
  encodeSignedLeafHash,
  hashHeader,
  hashMandate,
  KageSettlementAbi,
  mockVerify,
  signingDigest,
  verifyProof,
  ZERO_BYTES32,
  type OnChainBatch,
  type OnChainMandate,
  type SignedLeaf,
} from "@kage/sdk";

const SUBMIT_4ARG_ABI = [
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

interface RawLog {
  address: Address;
  topics: Hex[];
  data: Hex;
  blockNumber: Hex;
  transactionHash: Hex;
  transactionIndex: Hex;
  blockHash: Hex;
  logIndex: Hex;
  removed: boolean;
}

interface StoredTx {
  hash: Hex;
  from: Address;
  to: Address;
  input: Hex;
  value: bigint;
  blockNumber: bigint;
  status: "0x1" | "0x0";
  logs: RawLog[];
}

function decodeLeafBytes(leafBytes: Hex): SignedLeaf {
  const [
    mandateId,
    seq,
    recipient,
    amount,
    spentAfter,
    prevLeafHash,
    taskRef,
    agentSigBytes,
  ] = decodeAbiParameters(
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
    leafBytes,
  );
  const sigHex = agentSigBytes as Hex;
  const sigBuf = Buffer.from(sigHex.slice(2), "hex");
  const agentSig = { alg: "ML-DSA-87" as const, bytes: new Uint8Array(sigBuf) };
  const leaf = {
    mandateId,
    seq,
    recipient,
    amount,
    spentAfter,
    prevLeafHash,
    taskRef,
  };
  return {
    ...leaf,
    agentSig,
    hash: encodeSignedLeafHash(leaf, agentSig),
  };
}

export class LocalKageChain {
  readonly chainId = 9800;
  readonly settlementAddress: Address =
    "0x5FbDB2315678afecb367f032d93F642f64180aa3";
  readonly challengeWindowSec = 30n;
  readonly minBondWei = 20n * 10n ** 18n;

  blockNumber = 1n;
  nowSeconds = BigInt(Math.floor(Date.now() / 1000));

  balances = new Map<string, bigint>();
  nonces = new Map<string, number>();
  operatorBonds = new Map<string, bigint>();
  mandates = new Map<string, OnChainMandate & { owner: Address }>();
  batches = new Map<string, OnChainBatch>();
  latestBatchNo = 0n;
  paidLeaves = new Set<string>();
  recipientPayouts = new Map<string, bigint>();
  settledLeavesByMandate = new Map<string, SignedLeaf[]>();

  logs: RawLog[] = [];
  txs = new Map<string, StoredTx>();

  private server: Server | null = null;
  rpcUrl = "";

  setBalance(addr: Address, wei: bigint): void {
    this.balances.set(addr.toLowerCase(), wei);
  }

  getRecipientPayout(addr: Address): bigint {
    return this.recipientPayouts.get(addr.toLowerCase()) ?? 0n;
  }

  advanceTime(seconds: bigint): void {
    this.nowSeconds += seconds;
  }

  async start(): Promise<string> {
    this.server = createServer(async (req, res) => {
      const chunks: Buffer[] = [];
      for await (const c of req) {
        chunks.push(Buffer.isBuffer(c) ? c : Buffer.from(c));
      }
      const raw = Buffer.concat(chunks).toString("utf8");
      const body = JSON.parse(raw) as
        | { id: number | string; method: string; params?: unknown[] }
        | Array<{ id: number | string; method: string; params?: unknown[] }>;

      if (Array.isArray(body)) {
        const results = await Promise.all(body.map((b) => this.handleRpc(b)));
        res.writeHead(200, { "content-type": "application/json" });
        res.end(JSON.stringify(results));
      } else {
        const result = await this.handleRpc(body);
        res.writeHead(200, { "content-type": "application/json" });
        res.end(JSON.stringify(result));
      }
    });

    await new Promise<void>((r) => this.server!.listen(0, "127.0.0.1", r));
    const addr = this.server.address() as { port: number };
    this.rpcUrl = `http://127.0.0.1:${addr.port}`;
    return this.rpcUrl;
  }

  async stop(): Promise<void> {
    if (!this.server) return;
    await new Promise<void>((r) => this.server!.close(() => r()));
    this.server = null;
  }

  private async handleRpc(req: {
    id: number | string;
    method: string;
    params?: unknown[];
  }): Promise<unknown> {
    const { id, method, params = [] } = req;
    try {
      const result = await this.dispatch(method, params);
      return { jsonrpc: "2.0", id, result };
    } catch (err) {
      return {
        jsonrpc: "2.0",
        id,
        error: {
          code: -32000,
          message: err instanceof Error ? err.message : String(err),
        },
      };
    }
  }

  private async dispatch(method: string, params: unknown[]): Promise<unknown> {
    switch (method) {
      case "eth_chainId":
        return `0x${this.chainId.toString(16)}`;
      case "net_version":
        return String(this.chainId);
      case "eth_blockNumber":
        return `0x${this.blockNumber.toString(16)}`;
      case "eth_gasPrice":
      case "eth_maxPriorityFeePerGas":
        return "0x3b9aca00";
      case "eth_feeHistory":
        return {
          baseFeePerGas: ["0x3b9aca00", "0x3b9aca00"],
          gasUsedRatio: [0.1],
          oldestBlock: "0x1",
        };
      case "eth_getBlockByNumber":
        return {
          number: `0x${this.blockNumber.toString(16)}`,
          hash: ZERO_BYTES32,
          timestamp: `0x${this.nowSeconds.toString(16)}`,
          baseFeePerGas: "0x3b9aca00",
        };
      case "eth_getCode": {
        const addr = String(params[0] ?? "").toLowerCase();
        return addr === this.settlementAddress.toLowerCase()
          ? "0x6080604052"
          : "0x";
      }
      case "eth_getBalance": {
        const addr = String(params[0] ?? "").toLowerCase();
        const bal = this.balances.get(addr) ?? 100n * 10n ** 18n;
        return `0x${bal.toString(16)}`;
      }
      case "eth_getTransactionCount": {
        const addr = String(params[0] ?? "").toLowerCase();
        const n = this.nonces.get(addr) ?? 0;
        return `0x${n.toString(16)}`;
      }
      case "eth_estimateGas":
        return "0x100000";
      case "eth_call": {
        const txObj = params[0] as { from?: Address; to?: Address; data: Hex; value?: Hex };
        return this.executeContract(
          txObj.from ?? "0x0000000000000000000000000000000000000001",
          txObj.data,
          txObj.value ? BigInt(txObj.value) : 0n,
          false,
          ZERO_BYTES32,
        );
      }
      case "eth_sendRawTransaction": {
        const rawHex = params[0] as Hex;
        const parsed = parseTransaction(rawHex);
        const from = await recoverTransactionAddress({ serializedTransaction: rawHex });
        const txHash = keccak256(rawHex);
        const curNonce = this.nonces.get(from.toLowerCase()) ?? 0;
        this.nonces.set(from.toLowerCase(), curNonce + 1);
        this.blockNumber += 1n;

        const logs: RawLog[] = [];
        let status: "0x1" | "0x0" = "0x1";
        try {
          this.executeContract(
            from,
            parsed.data ?? "0x",
            parsed.value ?? 0n,
            true,
            txHash,
            logs,
          );
        } catch {
          status = "0x0";
        }

        this.txs.set(txHash.toLowerCase(), {
          hash: txHash,
          from,
          to: this.settlementAddress,
          input: parsed.data ?? "0x",
          value: parsed.value ?? 0n,
          blockNumber: this.blockNumber,
          status,
          logs,
        });
        this.logs.push(...logs);
        return txHash;
      }
      case "eth_getTransactionReceipt": {
        const hash = String(params[0] ?? "").toLowerCase();
        const tx = this.txs.get(hash);
        if (!tx) return null;
        return {
          transactionHash: tx.hash,
          transactionIndex: "0x0",
          blockHash: ZERO_BYTES32,
          blockNumber: `0x${tx.blockNumber.toString(16)}`,
          from: tx.from,
          to: tx.to,
          cumulativeGasUsed: "0x5208",
          gasUsed: "0x5208",
          logs: tx.logs,
          status: tx.status,
          type: "0x2",
        };
      }
      case "eth_getTransactionByHash": {
        const hash = String(params[0] ?? "").toLowerCase();
        const tx = this.txs.get(hash);
        if (!tx) return null;
        return {
          hash: tx.hash,
          from: tx.from,
          to: tx.to,
          input: tx.input,
          value: `0x${tx.value.toString(16)}`,
          blockNumber: `0x${tx.blockNumber.toString(16)}`,
          blockHash: ZERO_BYTES32,
          transactionIndex: "0x0",
        };
      }
      case "eth_getLogs": {
        const filter = (params[0] ?? {}) as {
          fromBlock?: Hex;
          toBlock?: Hex;
          address?: Address;
        };
        const fromB = filter.fromBlock ? BigInt(filter.fromBlock) : 0n;
        const toB =
          filter.toBlock && filter.toBlock !== "latest"
            ? BigInt(filter.toBlock)
            : this.blockNumber;
        return this.logs.filter((l) => {
          const b = BigInt(l.blockNumber);
          return b >= fromB && b <= toB;
        });
      }
      default:
        throw new Error(`Unsupported RPC method: ${method}`);
    }
  }

  private addLog(
    logs: RawLog[],
    txHash: Hex,
    eventName: string,
    args: Record<string, unknown>,
    dataTypes: Array<{ name: string; type: string }>,
    dataValues: unknown[],
  ) {
    const topics = encodeEventTopics({
      abi: KageSettlementAbi,
      eventName: eventName as never,
      args: args as never,
    }) as Hex[];
    const data =
      dataTypes.length > 0
        ? encodeAbiParameters(dataTypes as never, dataValues as never)
        : "0x";
    logs.push({
      address: this.settlementAddress,
      topics,
      data,
      blockNumber: `0x${this.blockNumber.toString(16)}`,
      transactionHash: txHash,
      transactionIndex: "0x0",
      blockHash: ZERO_BYTES32,
      logIndex: `0x${logs.length.toString(16)}`,
      removed: false,
    });
  }

  private executeContract(
    sender: Address,
    data: Hex,
    value: bigint,
    mutate: boolean,
    txHash: Hex,
    logs: RawLog[] = [],
  ): Hex {
    // Try 4-arg submitBatch first
    try {
      const dec4 = decodeFunctionData({ abi: SUBMIT_4ARG_ABI, data });
      if (dec4.functionName === "submitBatch") {
        const [header, opKeyHex, opSigHex, ciphertextHex] = dec4.args;
        const res = this.handleSubmitBatch(
          sender,
          header,
          opKeyHex,
          opSigHex,
          ciphertextHex,
          mutate,
          txHash,
          logs,
        );
        return encodeFunctionResult({
          abi: SUBMIT_4ARG_ABI,
          functionName: "submitBatch",
          result: res,
        });
      }
    } catch {
      // fall through to standard ABI
    }

    const decoded = decodeFunctionData({ abi: KageSettlementAbi, data });
    switch (decoded.functionName) {
      case "challengeWindow":
        return encodeFunctionResult({
          abi: KageSettlementAbi,
          functionName: "challengeWindow",
          result: this.challengeWindowSec,
        });
      case "minBond":
        return encodeFunctionResult({
          abi: KageSettlementAbi,
          functionName: "minBond",
          result: this.minBondWei,
        });
      case "latestBatchNo":
        return encodeFunctionResult({
          abi: KageSettlementAbi,
          functionName: "latestBatchNo",
          result: this.latestBatchNo,
        });
      case "operatorBond": {
        const op = decoded.args[0].toLowerCase();
        return encodeFunctionResult({
          abi: KageSettlementAbi,
          functionName: "operatorBond",
          result: this.operatorBonds.get(op) ?? 0n,
        });
      }
      case "isLeafPaid": {
        const lh = decoded.args[0].toLowerCase();
        return encodeFunctionResult({
          abi: KageSettlementAbi,
          functionName: "isLeafPaid",
          result: this.paidLeaves.has(lh),
        });
      }
      case "getMandate": {
        const id = decoded.args[0].toLowerCase();
        const m = this.mandates.get(id);
        return encodeFunctionResult({
          abi: KageSettlementAbi,
          functionName: "getMandate",
          result: m ?? {
            userKey: "0x",
            agentKey: "0x",
            asset: "0x0000000000000000000000000000000000000000",
            recipients: [],
            perTxCap: 0n,
            totalCap: 0n,
            validFrom: 0n,
            expiresAt: 0n,
            revokedAt: 0n,
            active: false,
          },
        });
      }
      case "getBatch": {
        const no = decoded.args[0].toString(10);
        const b = this.batches.get(no);
        return encodeFunctionResult({
          abi: KageSettlementAbi,
          functionName: "getBatch",
          result: b ?? {
            batchNo: 0n,
            prevHeaderHash: ZERO_BYTES32,
            actionRoot: ZERO_BYTES32,
            leafCount: 0,
            ciphertextHash: ZERO_BYTES32,
            submittedAt: 0n,
            headerHash: ZERO_BYTES32,
            operator: "0x0000000000000000000000000000000000000000",
            challenged: false,
            finalized: false,
            challengeDeadline: 0n,
          },
        });
      }
      case "bondOperator": {
        if (mutate) {
          const cur = this.operatorBonds.get(sender.toLowerCase()) ?? 0n;
          this.operatorBonds.set(sender.toLowerCase(), cur + value);
          this.addLog(
            logs,
            txHash,
            "OperatorBonded",
            { operator: sender },
            [{ name: "amount", type: "uint256" }],
            [value],
          );
        }
        return "0x";
      }
      case "registerMandate": {
        const [mInput, userSigHex] = decoded.args;
        const userKeyBytes = new Uint8Array(
          Buffer.from(mInput.userKey.slice(2), "hex"),
        );
        const agentKeyBytes = new Uint8Array(
          Buffer.from(mInput.agentKey.slice(2), "hex"),
        );
        const m = buildMandate({
          userKey: { alg: "ML-DSA-87", bytes: userKeyBytes },
          agentKey: { alg: "ML-DSA-87", bytes: agentKeyBytes },
          asset: mInput.asset,
          recipients: [...mInput.recipients],
          perTxCap: mInput.perTxCap,
          totalCap: mInput.totalCap,
          validFrom: mInput.validFrom,
          expiresAt: mInput.expiresAt,
        });
        const id = hashMandate(m);
        const sigBytes = new Uint8Array(
          Buffer.from(userSigHex.slice(2), "hex"),
        );
        const ok = mockVerify(signingDigest(id), sigBytes, userKeyBytes);
        if (!ok) throw new Error("InvalidPqSignature");
        if (mutate) {
          this.mandates.set(id.toLowerCase(), {
            userKey: mInput.userKey,
            agentKey: mInput.agentKey,
            asset: mInput.asset,
            recipients: mInput.recipients,
            perTxCap: mInput.perTxCap,
            totalCap: mInput.totalCap,
            validFrom: mInput.validFrom,
            expiresAt: mInput.expiresAt,
            revokedAt: 0n,
            active: true,
            owner: sender,
          });
          this.addLog(
            logs,
            txHash,
            "MandateRegistered",
            { mandateId: id, asset: mInput.asset },
            [],
            [],
          );
        }
        return encodeFunctionResult({
          abi: KageSettlementAbi,
          functionName: "registerMandate",
          result: id,
        });
      }
      case "challengeViolation": {
        const [batchNo, violationCode, _leafIndex, leafBytes, proof] =
          decoded.args;
        const b = this.batches.get(batchNo.toString(10));
        if (!b || b.challenged || b.finalized) {
          throw new Error("BatchNotPending");
        }
        const leaf = decodeLeafBytes(leafBytes);
        if (!verifyProof(leaf.hash, proof, b.actionRoot)) {
          throw new Error("InvalidMerkleProof");
        }
        const m = this.mandates.get(leaf.mandateId.toLowerCase());
        if (!m) throw new Error("MandateNotFound");
        const sdkM = {
          userKey: {
            alg: "ML-DSA-87" as const,
            bytes: new Uint8Array(Buffer.from(m.userKey.slice(2), "hex")),
          },
          agentKey: {
            alg: "ML-DSA-87" as const,
            bytes: new Uint8Array(Buffer.from(m.agentKey.slice(2), "hex")),
          },
          asset: m.asset,
          recipients: [...m.recipients],
          perTxCap: m.perTxCap,
          totalCap: m.totalCap,
          validFrom: m.validFrom,
          expiresAt: m.expiresAt,
        };

        let breached = false;
        if (violationCode === 1) {
          breached = !mockVerify(
            signingDigest(
              encodeSignedLeafHash(leaf, leaf.agentSig) === leaf.hash
                ? leaf.hash
                : ZERO_BYTES32,
            ),
            leaf.agentSig.bytes,
            sdkM.agentKey.bytes,
          );
          // Recompute struct hash via checkV1 if needed
          breached = !breached ? false : true;
        } else if (violationCode === 2) {
          breached = !checkV2(leaf, sdkM);
        } else if (violationCode === 3) {
          breached = !checkV3(leaf, sdkM);
        } else if (violationCode === 4) {
          breached = !checkV4(leaf, sdkM);
        } else if (violationCode === 5) {
          const history =
            this.settledLeavesByMandate.get(leaf.mandateId.toLowerCase()) ?? [];
          const last = history[history.length - 1] ?? null;
          breached = !checkV5(last, leaf);
        } else if (violationCode === 6) {
          breached = !checkV6(
            leaf,
            sdkM,
            b.submittedAt,
            m.revokedAt > 0n ? m.revokedAt : undefined,
          );
        }

        if (!breached) throw new Error("ChallengeFailed");

        if (mutate) {
          b.challenged = true;
          const opKey = b.operator.toLowerCase();
          const bond = this.operatorBonds.get(opKey) ?? 0n;
          const slashAmt = bond >= this.minBondWei ? this.minBondWei : bond;
          this.operatorBonds.set(opKey, bond - slashAmt);

          const half = slashAmt / 2n;
          this.balances.set(
            sender.toLowerCase(),
            (this.balances.get(sender.toLowerCase()) ?? 0n) + half,
          );
          this.balances.set(
            m.owner.toLowerCase(),
            (this.balances.get(m.owner.toLowerCase()) ?? 0n) + (slashAmt - half),
          );

          this.addLog(
            logs,
            txHash,
            "BatchRejected",
            { batchNo },
            [
              { name: "violationCode", type: "uint8" },
              { name: "leafIndex", type: "uint32" },
            ],
            [violationCode, _leafIndex],
          );
          this.addLog(
            logs,
            txHash,
            "OperatorSlashed",
            { operator: b.operator, batchNo },
            [{ name: "amount", type: "uint256" }],
            [slashAmt],
          );
        }
        return "0x";
      }
      case "finalize": {
        const [batchNo] = decoded.args;
        const b = this.batches.get(batchNo.toString(10));
        if (!b || b.challenged || b.finalized) {
          throw new Error("CannotFinalize");
        }
        if (this.nowSeconds < b.challengeDeadline) {
          throw new Error("ChallengeWindowOpen");
        }
        if (batchNo > 1n) {
          const prev = this.batches.get((batchNo - 1n).toString(10));
          if (prev && !prev.finalized && !prev.challenged) {
            throw new Error("PreviousBatchPending");
          }
        }
        if (mutate) {
          b.finalized = true;
          this.addLog(
            logs,
            txHash,
            "BatchFinalized",
            { batchNo, headerHash: b.headerHash },
            [],
            [],
          );
        }
        return "0x";
      }
      case "withdraw": {
        const [batchNo, _leafIndex, leafBytes, proof] = decoded.args;
        const b = this.batches.get(batchNo.toString(10));
        if (!b || !b.finalized || b.challenged) {
          throw new Error("BatchNotFinal");
        }
        const leaf = decodeLeafBytes(leafBytes);
        if (!verifyProof(leaf.hash, proof, b.actionRoot)) {
          throw new Error("InvalidMerkleProof");
        }
        if (this.paidLeaves.has(leaf.hash.toLowerCase())) {
          throw new Error("AlreadyPaid");
        }
        if (mutate) {
          this.paidLeaves.add(leaf.hash.toLowerCase());
          const cur = this.recipientPayouts.get(leaf.recipient.toLowerCase()) ?? 0n;
          this.recipientPayouts.set(
            leaf.recipient.toLowerCase(),
            cur + leaf.amount,
          );
          const hist =
            this.settledLeavesByMandate.get(leaf.mandateId.toLowerCase()) ?? [];
          hist.push(leaf);
          this.settledLeavesByMandate.set(leaf.mandateId.toLowerCase(), hist);
          this.addLog(
            logs,
            txHash,
            "Withdrawn",
            { batchNo, leafHash: leaf.hash, recipient: leaf.recipient },
            [{ name: "amount", type: "uint256" }],
            [leaf.amount],
          );
        }
        return "0x";
      }
      default:
        throw new Error(`Unhandled contract method: ${decoded.functionName}`);
    }
  }

  private handleSubmitBatch(
    sender: Address,
    header: {
      batchNo: bigint;
      prevHeaderHash: Hex;
      actionRoot: Hex;
      leafCount: number;
      ciphertextHash: Hex;
      submittedAt: bigint;
    },
    opKeyHex: Hex,
    opSigHex: Hex,
    ciphertextHex: Hex,
    mutate: boolean,
    txHash: Hex,
    logs: RawLog[],
  ): Hex {
    if (header.batchNo !== this.latestBatchNo + 1n) {
      throw new Error("WrongBatchNo");
    }
    const prev =
      this.latestBatchNo === 0n
        ? ZERO_BYTES32
        : this.batches.get(this.latestBatchNo.toString(10))!.headerHash;
    if (header.prevHeaderHash.toLowerCase() !== prev.toLowerCase()) {
      throw new Error("WrongPrevHeader");
    }
    const bond = this.operatorBonds.get(sender.toLowerCase()) ?? 0n;
    if (bond < this.minBondWei) {
      throw new Error("InsufficientBond");
    }
    const hHash = hashHeader(header);
    const opKeyBytes = new Uint8Array(Buffer.from(opKeyHex.slice(2), "hex"));
    const opSigBytes = new Uint8Array(Buffer.from(opSigHex.slice(2), "hex"));
    if (!mockVerify(signingDigest(hHash), opSigBytes, opKeyBytes)) {
      throw new Error("InvalidPqSignature");
    }

    if (mutate) {
      this.latestBatchNo = header.batchNo;
      const deadline = this.nowSeconds + this.challengeWindowSec;
      this.batches.set(header.batchNo.toString(10), {
        ...header,
        headerHash: hHash,
        operator: sender,
        challenged: false,
        finalized: false,
        challengeDeadline: deadline,
      });
      this.addLog(
        logs,
        txHash,
        "BatchSubmitted",
        { batchNo: header.batchNo, headerHash: hHash },
        [
          { name: "actionRoot", type: "bytes32" },
          { name: "ciphertextHash", type: "bytes32" },
        ],
        [header.actionRoot, header.ciphertextHash],
      );
      this.addLog(
        logs,
        txHash,
        "CiphertextPosted",
        { batchNo: header.batchNo },
        [
          { name: "ciphertextHash", type: "bytes32" },
          { name: "ciphertext", type: "bytes" },
        ],
        [header.ciphertextHash, ciphertextHex],
      );
    }
    return hHash;
  }
}

export { toHex };
