// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {KageFixture} from "./helpers/KageFixture.sol";
import {KageTypes} from "../src/KageTypes.sol";
import {KageEncoding} from "../src/KageEncoding.sol";
import {MandateLib} from "../src/MandateLib.sol";
import {MerkleLib} from "../src/MerkleLib.sol";

contract FuzzTest is KageFixture {
    function testFuzz_merkleVerify(uint8 rawCount, bytes32 salt) public pure {
        uint256 count = (uint256(rawCount) % 64) + 1;
        bytes32[] memory leaves = new bytes32[](count);
        for (uint256 i = 0; i < count; i++) {
            leaves[i] = keccak256(abi.encode(salt, i));
        }
        (bytes32 root, bytes32[][] memory proofs) = buildMerkleTree(leaves);
        for (uint256 i = 0; i < count; i++) {
            assertTrue(MerkleLib.verify(root, leaves[i], proofs[i]));
        }
    }

    function testFuzz_honestLeafChainNeverTriggersV5(uint64 a1, uint64 a2) public view {
        uint256 amt1 = uint256(a1) + 1;
        uint256 amt2 = uint256(a2) + 1;

        KageTypes.LeafInput memory l1 = makeSignedLeaf(
            keccak256("m"),
            1,
            supplierA,
            amt1,
            amt1,
            bytes32(0),
            keccak256("t1")
        );
        assertFalse(MandateLib.checkV5Single(l1));

        KageTypes.LeafInput memory l2 = makeSignedLeaf(
            keccak256("m"),
            2,
            supplierB,
            amt2,
            amt1 + amt2,
            KageEncoding.leafHash(l1),
            keccak256("t2")
        );
        assertFalse(MandateLib.checkV5Pair(l2, l1));
    }

    function testFuzz_amountAbovePerTxCapTriggersV3(uint256 perTxCap, uint256 delta) public pure {
        perTxCap = bound(perTxCap, 1, type(uint128).max);
        delta = bound(delta, 1, type(uint128).max);
        assertTrue(MandateLib.checkV3(perTxCap + delta, perTxCap));
        assertFalse(MandateLib.checkV3(perTxCap, perTxCap));
    }
}
