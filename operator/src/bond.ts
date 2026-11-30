import { ZERO_ADDRESS, type KeyBundle } from "@kage/sdk";
import type { OperatorChain } from "./chain.js";
import { formatHashLink, type Logger } from "./log.js";

/**
 * Makes sure this operator holds KageSettlement's single operator slot with at
 * least `minBond`. Bonds with the operator's ML-DSA-87 key (the contract stores its
 * hash and checks it on every submitBatch). Returns true if a bond tx was sent.
 */
export async function ensureOperatorBond(
  chain: OperatorChain,
  keys: KeyBundle,
  log: Logger,
): Promise<boolean> {
  const info = await chain.client.getOperatorInfo();
  const me = chain.operatorAddress.toLowerCase();
  const holder = info.operator.toLowerCase();
  if (holder === me && info.bond >= info.minBond) return false;
  if (holder !== ZERO_ADDRESS.toLowerCase() && holder !== me) {
    throw new Error(
      `Operator slot is held by ${info.operator}; this operator (${chain.operatorAddress}) cannot bond.`,
    );
  }
  const amount = holder === me ? info.minBond - info.bond : info.minBond;
  const tx = await chain.client.bondOperator(amount, keys.dsa.publicKey);
  const receipt = await tx.wait();
  log.ok(
    `bonded ${Number(amount) / 1e18} QOR as operator · ${formatHashLink(receipt.transactionHash)}`,
  );
  return true;
}
