// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {KageFixture} from "./helpers/KageFixture.sol";
import {KageTypes} from "../src/KageTypes.sol";
import {KageEncoding} from "../src/KageEncoding.sol";

/// @notice Edge cases of V1–V6 (spec/violations.md) that the main suites do not reach:
///         honest leaves that must NOT be provable, and the less common provable shapes.
contract ViolationEdgesTest is KageFixture {
    function _noSecond() internal pure returns (KageTypes.SecondLeaf memory s) {}

    function _second(uint64 batchNo, KageTypes.LeafInput memory leaf, bytes32[] memory proof) internal pure returns (KageTypes.SecondLeaf memory s) {
        s = KageTypes.SecondLeaf({present: true, batchNo: batchNo, leaf: leaf, proof: proof});
    }

    function _challengeFails(uint64 batchNo, KageTypes.ViolationCode code, KageTypes.LeafInput memory leaf, bytes32[] memory proof, KageTypes.SecondLeaf memory second) internal {
        vm.prank(challenger);
        vm.expectRevert(KageTypes.ChallengeFailed.selector);
        settlement.challengeViolation(batchNo, code, leaf, proof, second);
    }

    function _challenge(uint64 batchNo, KageTypes.ViolationCode code, KageTypes.LeafInput memory leaf, bytes32[] memory proof, KageTypes.SecondLeaf memory second) internal {
        vm.prank(challenger);
        settlement.challengeViolation(batchNo, code, leaf, proof, second);
        assertEq(uint8(settlement.getBatch(batchNo).status), uint8(KageTypes.Status.Rejected));
    }

    /// A leaf signed by some other key is provable as V1: the leaf hash commits to the
    /// signature but not to the key, so the challenger presents the mandated agent key.
    /// Presenting the leaf's own (foreign) key is not a proof.
    function test_V1_foreignKeyLeafIsProvableWithTheMandatedKey() public {
        (bytes32 mandateId, ) = registerDemoMandate();
        bondDemoOperator();
        bytes memory foreignKey = _makeKey(0x77);
        KageTypes.LeafInput memory leaf = makeSignedLeaf(mandateId, 1, supplierA, 100e6, 100e6, bytes32(0), keccak256("t"));
        leaf.agentKey = foreignKey;
        leaf.agentSig = mockSign(foreignKey, KageEncoding.digest(block.chainid, address(settlement), KageEncoding.leafStructHash(leaf)));
        KageTypes.LeafInput[] memory leaves = new KageTypes.LeafInput[](1);
        leaves[0] = leaf;
        (, bytes32[][] memory proofs, ) = submitBatchLeaves(1, bytes32(0), leaves, bytes("c1"));

        // With the foreign key: keccak(agentKey) != mandate.agentKeyHash → not a V1 proof.
        _challengeFails(1, KageTypes.ViolationCode.V1, leaf, proofs[0], _noSecond());

        // With the mandated key (same leaf hash: the key is not part of it) → proven.
        leaf.agentKey = agentKey;
        _challenge(1, KageTypes.ViolationCode.V1, leaf, proofs[0], _noSecond());
    }

    function test_honestLeafIsNotProvableAsV2V3V4V6() public {
        (bytes32 mandateId, ) = registerDemoMandate();
        bondDemoOperator();
        KageTypes.LeafInput[] memory leaves = new KageTypes.LeafInput[](2);
        leaves[0] = makeSignedLeaf(mandateId, 1, supplierA, 100e6, 100e6, bytes32(0), keccak256("t"));
        leaves[1] = makeSignedLeaf(mandateId, 2, supplierB, 100e6, 200e6, KageEncoding.leafHash(leaves[0]), keccak256("t"));
        (, bytes32[][] memory proofs, ) = submitBatchLeaves(1, bytes32(0), leaves, bytes("c1"));
        _challengeFails(1, KageTypes.ViolationCode.V2, leaves[1], proofs[1], _noSecond());
        _challengeFails(1, KageTypes.ViolationCode.V3, leaves[1], proofs[1], _noSecond());
        _challengeFails(1, KageTypes.ViolationCode.V4, leaves[1], proofs[1], _noSecond());
        _challengeFails(1, KageTypes.ViolationCode.V6, leaves[1], proofs[1], _noSecond());
        // V5 on seq > 1 without a partner leaf proves nothing.
        _challengeFails(1, KageTypes.ViolationCode.V5, leaves[1], proofs[1], _noSecond());
        // A correctly linked pair is not a V5 either way round.
        _challengeFails(1, KageTypes.ViolationCode.V5, leaves[0], proofs[0], _second(1, leaves[1], proofs[1]));
        _challengeFails(1, KageTypes.ViolationCode.V5, leaves[1], proofs[1], _second(1, leaves[0], proofs[0]));
    }

    /// Linked pair where the partner points back to `leaf` but skips a seq.
    function test_V5_partnerLinksBackWithWrongSeq() public {
        (bytes32 mandateId, ) = registerDemoMandate();
        bondDemoOperator();
        KageTypes.LeafInput[] memory b1 = new KageTypes.LeafInput[](1);
        b1[0] = makeSignedLeaf(mandateId, 1, supplierA, 100e6, 100e6, bytes32(0), keccak256("t1"));
        (, bytes32[][] memory p1, bytes32 h1) = submitBatchLeaves(1, bytes32(0), b1, bytes("c1"));
        KageTypes.LeafInput[] memory b2 = new KageTypes.LeafInput[](1);
        b2[0] = makeSignedLeaf(mandateId, 3, supplierB, 50e6, 150e6, KageEncoding.leafHash(b1[0]), keccak256("t2"));
        (, bytes32[][] memory p2, ) = submitBatchLeaves(2, h1, b2, bytes("c2"));
        // leaf = the earlier leaf, second = the later one that points back to it.
        _challenge(2, KageTypes.ViolationCode.V5, b2[0], p2[0], _second(1, b1[0], p1[0]));
    }

    /// Partner links back with the right seq but a wrong running total.
    function test_V5_partnerLinksBackWithWrongSpentAfter() public {
        (bytes32 mandateId, ) = registerDemoMandate();
        bondDemoOperator();
        KageTypes.LeafInput[] memory b1 = new KageTypes.LeafInput[](2);
        b1[0] = makeSignedLeaf(mandateId, 1, supplierA, 100e6, 100e6, bytes32(0), keccak256("t1"));
        b1[1] = makeSignedLeaf(mandateId, 2, supplierB, 50e6, 120e6, KageEncoding.leafHash(b1[0]), keccak256("t2"));
        (, bytes32[][] memory p1, ) = submitBatchLeaves(1, bytes32(0), b1, bytes("c1"));
        _challenge(1, KageTypes.ViolationCode.V5, b1[0], p1[0], _second(1, b1[1], p1[1]));
    }

    function test_V6_notYetValid() public {
        vm.warp(10_000);
        (bytes32 mandateId, ) = registerDemoMandate(); // validFrom = 10,000
        bondDemoOperator();
        KageTypes.LeafInput[] memory leaves = new KageTypes.LeafInput[](1);
        leaves[0] = makeSignedLeaf(mandateId, 1, supplierA, 100e6, 100e6, bytes32(0), keccak256("t"));
        // A header that claims a submission time before the mandate's validFrom.
        bytes32[] memory hashes = new bytes32[](1);
        hashes[0] = KageEncoding.leafHash(leaves[0]);
        (bytes32 root, bytes32[][] memory proofs) = buildMerkleTree(hashes);
        vm.warp(10_100);
        KageTypes.BatchHeader memory h = KageTypes.BatchHeader({
            batchNo: 1,
            prevHeaderHash: bytes32(0),
            actionRoot: root,
            leafCount: 1,
            ciphertextHash: keccak256(bytes("c1")),
            submittedAt: 9_950
        });
        bytes memory sig = mockSign(operatorKey, KageEncoding.digest(block.chainid, address(settlement), KageEncoding.headerStructHash(h)));
        vm.prank(operator);
        try settlement.submitBatch(h, operatorKey, sig, bytes("c1")) {
            _challenge(1, KageTypes.ViolationCode.V6, leaves[0], proofs[0], _noSecond());
        } catch {
            // The contract may refuse a back-dated header outright; that also stops it.
            assertEq(settlement.headBatchNo(), 0);
        }
    }

    /// Finalization is strictly in order, and a mandate can be reclaimed once.
    function test_finalizeOutOfOrderAndReclaimTwiceRevert() public {
        (bytes32 mandateId, ) = registerDemoMandate();
        bondDemoOperator();
        KageTypes.LeafInput[] memory b1 = new KageTypes.LeafInput[](1);
        b1[0] = makeSignedLeaf(mandateId, 1, supplierA, 50e6, 50e6, bytes32(0), keccak256("t1"));
        (, , bytes32 h1) = submitBatchLeaves(1, bytes32(0), b1, bytes("c1"));
        KageTypes.LeafInput[] memory b2 = new KageTypes.LeafInput[](1);
        b2[0] = makeSignedLeaf(mandateId, 2, supplierB, 50e6, 100e6, KageEncoding.leafHash(b1[0]), keccak256("t2"));
        submitBatchLeaves(2, h1, b2, bytes("c2"));
        vm.warp(block.timestamp + CHALLENGE_WINDOW + 1);

        vm.expectRevert(KageTypes.EarlierBatchNotFinal.selector);
        settlement.finalize(2);
        settlement.finalize(1);
        settlement.finalize(2);

        vm.warp(block.timestamp + 24 hours + CHALLENGE_WINDOW + CLAIM_PERIOD + 1);
        vm.prank(user);
        settlement.reclaim(mandateId);
        vm.prank(user);
        vm.expectRevert(KageTypes.AlreadyReclaimed.selector);
        settlement.reclaim(mandateId);
        // Only the mandate's user may reclaim.
        vm.prank(attacker);
        vm.expectRevert(KageTypes.BadSignature.selector);
        settlement.reclaim(mandateId);
    }
}
