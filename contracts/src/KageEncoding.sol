// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {KageTypes} from "./KageTypes.sol";

library KageEncoding {
    bytes32 internal constant DOMAIN_TYPEHASH =
        keccak256("KageDomain(uint256 chainId,address settlement)");

    bytes32 internal constant MANDATE_TYPEHASH =
        keccak256(
            "KageMandate(bytes32 userKeyHash,bytes32 agentKeyHash,address asset,bytes32 recipientsHash,uint256 perTxCap,uint256 totalCap,uint64 validFrom,uint64 expiresAt)"
        );

    bytes32 internal constant LEAF_TYPEHASH =
        keccak256(
            "KageLeaf(bytes32 mandateId,uint64 seq,address recipient,uint256 amount,uint256 spentAfter,bytes32 prevLeafHash,bytes32 taskRef)"
        );

    bytes32 internal constant HEADER_TYPEHASH =
        keccak256(
            "KageBatchHeader(uint64 batchNo,bytes32 prevHeaderHash,bytes32 actionRoot,uint32 leafCount,bytes32 ciphertextHash,uint64 submittedAt)"
        );

    bytes32 internal constant REVOKE_TYPEHASH =
        keccak256("KageRevoke(bytes32 mandateId,uint64 revokedAt)");

    function recipientsHash(address[] memory recipients) internal pure returns (bytes32) {
        return keccak256(abi.encode(recipients));
    }

    function mandateStructHash(
        bytes32 userKeyHash,
        bytes32 agentKeyHash,
        address asset,
        address[] memory recipients,
        uint256 perTxCap,
        uint256 totalCap,
        uint64 validFrom,
        uint64 expiresAt
    ) internal pure returns (bytes32) {
        return keccak256(
            abi.encode(
                MANDATE_TYPEHASH,
                userKeyHash,
                agentKeyHash,
                asset,
                recipientsHash(recipients),
                perTxCap,
                totalCap,
                validFrom,
                expiresAt
            )
        );
    }

    function leafStructHash(KageTypes.LeafInput memory leaf) internal pure returns (bytes32) {
        return keccak256(
            abi.encode(
                LEAF_TYPEHASH,
                leaf.mandateId,
                leaf.seq,
                leaf.recipient,
                leaf.amount,
                leaf.spentAfter,
                leaf.prevLeafHash,
                leaf.taskRef
            )
        );
    }

    function leafHash(bytes32 structHash, bytes memory agentSig) internal pure returns (bytes32) {
        return keccak256(abi.encode(structHash, keccak256(agentSig)));
    }

    function leafHash(KageTypes.LeafInput memory leaf) internal pure returns (bytes32) {
        return leafHash(leafStructHash(leaf), leaf.agentSig);
    }

    function headerStructHash(KageTypes.BatchHeader memory h) internal pure returns (bytes32) {
        return keccak256(
            abi.encode(
                HEADER_TYPEHASH,
                h.batchNo,
                h.prevHeaderHash,
                h.actionRoot,
                h.leafCount,
                h.ciphertextHash,
                h.submittedAt
            )
        );
    }

    function revokeStructHash(bytes32 mandateId, uint64 revokedAt) internal pure returns (bytes32) {
        return keccak256(abi.encode(REVOKE_TYPEHASH, mandateId, revokedAt));
    }

    function digest(uint256 chainId, address settlement, bytes32 structHash) internal pure returns (bytes32) {
        return keccak256(abi.encode(DOMAIN_TYPEHASH, chainId, settlement, structHash));
    }
}
