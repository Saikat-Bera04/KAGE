// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {KageFixture} from "./helpers/KageFixture.sol";
import {KageEncoding} from "../src/KageEncoding.sol";
import {KageTypes} from "../src/KageTypes.sol";
import {MerkleLib} from "../src/MerkleLib.sol";

contract EncodingTest is KageFixture {
    address internal constant VECTOR_SETTLEMENT = 0x000000000000000000000000000000000000dEaD;
    uint256 internal constant VECTOR_CHAIN_ID = 9800;

    function test_domainTypeHashesMatchSpec() public pure {
        assertEq(
            KageEncoding.DOMAIN_TYPEHASH,
            keccak256("KageDomain(uint256 chainId,address settlement)")
        );
        assertEq(
            KageEncoding.MANDATE_TYPEHASH,
            keccak256(
                "KageMandate(bytes32 userKeyHash,bytes32 agentKeyHash,address asset,bytes32 recipientsHash,uint256 perTxCap,uint256 totalCap,uint64 validFrom,uint64 expiresAt)"
            )
        );
        assertEq(
            KageEncoding.LEAF_TYPEHASH,
            keccak256(
                "KageLeaf(bytes32 mandateId,uint64 seq,address recipient,uint256 amount,uint256 spentAfter,bytes32 prevLeafHash,bytes32 taskRef)"
            )
        );
        assertEq(
            KageEncoding.HEADER_TYPEHASH,
            keccak256(
                "KageBatchHeader(uint64 batchNo,bytes32 prevHeaderHash,bytes32 actionRoot,uint32 leafCount,bytes32 ciphertextHash,uint64 submittedAt)"
            )
        );
        assertEq(
            KageEncoding.REVOKE_TYPEHASH,
            keccak256("KageRevoke(bytes32 mandateId,uint64 revokedAt)")
        );
    }

    function test_merkle1_2_3_5_64() public pure {
        uint256[5] memory sizes = [uint256(1), 2, 3, 5, 64];
        for (uint256 s = 0; s < sizes.length; s++) {
            uint256 n = sizes[s];
            bytes32[] memory leaves = new bytes32[](n);
            for (uint256 i = 0; i < n; i++) {
                leaves[i] = keccak256(abi.encodePacked("leaf", n, i));
            }
            (bytes32 root, bytes32[][] memory proofs) = buildMerkleTree(leaves);
            for (uint256 i = 0; i < n; i++) {
                assertTrue(MerkleLib.verify(root, leaves[i], proofs[i]));
                assertFalse(MerkleLib.verify(root, keccak256("tampered"), proofs[i]));
            }
        }
    }

    function test_encodingMatchesVectorsIfPresent() public view {
        string memory domainPath = "../spec/vectors/domain.json";
        if (!vm.isFile(domainPath)) return;

        string memory domainJson = vm.readFile(domainPath);
        bytes32 expectedDomain = vm.parseJsonBytes32(domainJson, ".DOMAIN_TYPEHASH");
        assertEq(KageEncoding.DOMAIN_TYPEHASH, expectedDomain);

        string memory mandateJson = vm.readFile("../spec/vectors/mandate.json");
        bytes32 expectedMandateId = vm.parseJsonBytes32(mandateJson, ".mandateId");
        bytes32 expectedDigest = vm.parseJsonBytes32(mandateJson, ".digest");

        address[] memory recips = new address[](2);
        recips[0] = 0x2222222222222222222222222222222222222222;
        recips[1] = 0x3333333333333333333333333333333333333333;
        bytes32 computedId = KageEncoding.mandateStructHash(
            keccak256(userKey),
            keccak256(agentKey),
            0x1111111111111111111111111111111111111111,
            recips,
            250e6,
            500e6,
            1700000000,
            1700086400
        );
        assertEq(computedId, expectedMandateId);
        assertEq(KageEncoding.digest(VECTOR_CHAIN_ID, VECTOR_SETTLEMENT, computedId), expectedDigest);
    }
}
