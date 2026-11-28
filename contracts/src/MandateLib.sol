// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {KageTypes} from "./KageTypes.sol";
import {KageEncoding} from "./KageEncoding.sol";
import {IPqVerifier} from "./verifiers/IPqVerifier.sol";

library MandateLib {
    function isRecipientApproved(
        address[] storage recipients,
        address recipient
    ) internal view returns (bool) {
        uint256 len = recipients.length;
        for (uint256 i = 0; i < len; i++) {
            if (recipients[i] == recipient) {
                return true;
            }
        }
        return false;
    }

    function checkV1(
        IPqVerifier verifier,
        bytes32 agentKeyHash,
        uint256 chainId,
        address settlement,
        KageTypes.LeafInput memory leaf
    ) internal view returns (bool violated) {
        if (keccak256(leaf.agentKey) != agentKeyHash) {
            return false;
        }
        bytes32 d = KageEncoding.digest(chainId, settlement, KageEncoding.leafStructHash(leaf));
        return !verifier.verify(leaf.agentKey, d, leaf.agentSig);
    }

    function checkV2(
        address[] storage recipients,
        address recipient
    ) internal view returns (bool violated) {
        return !isRecipientApproved(recipients, recipient);
    }

    function checkV3(uint256 amount, uint256 perTxCap) internal pure returns (bool violated) {
        return amount > perTxCap;
    }

    function checkV4(uint256 spentAfter, uint256 totalCap) internal pure returns (bool violated) {
        return spentAfter > totalCap;
    }

    function checkV5Single(KageTypes.LeafInput memory leaf) internal pure returns (bool violated) {
        if (leaf.seq == 0) return true;
        if (leaf.seq == 1) {
            return leaf.prevLeafHash != bytes32(0) || leaf.spentAfter != leaf.amount;
        }
        return false;
    }

    function checkV5Pair(
        KageTypes.LeafInput memory leaf,
        KageTypes.LeafInput memory second
    ) internal pure returns (bool violated) {
        bytes32 leafH = KageEncoding.leafHash(leaf);
        bytes32 secondH = KageEncoding.leafHash(second);

        // Same mandateId & same seq with different hashes => Fork
        if (leaf.mandateId == second.mandateId && leaf.seq == second.seq && leafH != secondH) {
            return true;
        }

        // Linked pair: leaf points to second as previous
        if (leaf.prevLeafHash == secondH && leaf.mandateId == second.mandateId) {
            if (leaf.seq != second.seq + 1 || leaf.spentAfter != second.spentAfter + leaf.amount) {
                return true;
            }
        }

        // Linked pair: second points to leaf as previous
        if (second.prevLeafHash == leafH && leaf.mandateId == second.mandateId) {
            if (second.seq != leaf.seq + 1 || second.spentAfter != leaf.spentAfter + second.amount) {
                return true;
            }
        }

        return false;
    }

    function checkV6(
        uint64 submittedAt,
        uint64 validFrom,
        uint64 expiresAt,
        uint64 revokedAt
    ) internal pure returns (bool violated) {
        if (submittedAt < validFrom || submittedAt > expiresAt) {
            return true;
        }
        if (revokedAt != 0 && submittedAt > revokedAt) {
            return true;
        }
        return false;
    }
}
