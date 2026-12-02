// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {KageFixture} from "./helpers/KageFixture.sol";
import {KageTypes} from "../src/KageTypes.sol";
import {KageEncoding} from "../src/KageEncoding.sol";

contract ViolationsTest is KageFixture {
    function _emptySecond() internal pure returns (KageTypes.SecondLeaf memory s) {
        s.present = false;
    }

    function test_V1_badSignature() public {
        (bytes32 mandateId, ) = registerDemoMandate();
        bondDemoOperator();

        KageTypes.LeafInput[] memory leaves = new KageTypes.LeafInput[](1);
        leaves[0] = makeSignedLeaf(mandateId, 1, supplierA, 100e6, 100e6, bytes32(0), keccak256("t1"));

        // Honest leaf fails V1 challenge
        (, bytes32[][] memory proofs1, bytes32 h1) = submitBatchLeaves(1, bytes32(0), leaves, bytes("c1"));
        vm.prank(challenger);
        vm.expectRevert(KageTypes.ChallengeFailed.selector);
        settlement.challengeViolation(1, KageTypes.ViolationCode.V1, leaves[0], proofs1[0], _emptySecond());

        // Corrupt signature in batch 2
        leaves[0].seq = 2;
        leaves[0].spentAfter = 200e6;
        leaves[0].prevLeafHash = KageEncoding.leafHash(leaves[0]); // unused for V1
        leaves[0].agentSig[0] ^= 0xff;

        (, bytes32[][] memory proofs2, ) = submitBatchLeaves(2, h1, leaves, bytes("c2"));

        uint256 chBalBefore = challenger.balance;
        uint256 userBalBefore = user.balance;

        vm.prank(challenger);
        settlement.challengeViolation(2, KageTypes.ViolationCode.V1, leaves[0], proofs2[0], _emptySecond());

        assertEq(uint8(settlement.getBatch(2).status), uint8(KageTypes.Status.Rejected));
        assertEq(settlement.headBatchNo(), 1);
        assertEq(settlement.headHeaderHash(), h1);
        assertEq(challenger.balance, chBalBefore + 10 ether);
        assertEq(user.balance, userBalBefore + 10 ether);
        (address op, , uint256 bondAmt) = settlement.operatorInfo();
        assertEq(op, address(0));
        assertEq(bondAmt, 0);
    }

    function test_V2_attackDemo_unapprovedRecipient() public {
        (bytes32 mandateId, ) = registerDemoMandate();
        bondDemoOperator();

        // Batch 1 clean
        KageTypes.LeafInput[] memory b1 = new KageTypes.LeafInput[](1);
        b1[0] = makeSignedLeaf(mandateId, 1, supplierA, 100e6, 100e6, bytes32(0), keccak256("t1"));
        (, bytes32[][] memory p1, bytes32 h1) = submitBatchLeaves(1, bytes32(0), b1, bytes("c1"));

        // Honest leaf cannot be challenged with V2
        vm.prank(challenger);
        vm.expectRevert(KageTypes.ChallengeFailed.selector);
        settlement.challengeViolation(1, KageTypes.ViolationCode.V2, b1[0], p1[0], _emptySecond());

        // Batch 2: attacker 0xA77ac4... receives 90e6
        KageTypes.LeafInput[] memory b2 = new KageTypes.LeafInput[](1);
        b2[0] = makeSignedLeaf(mandateId, 2, attacker, 90e6, 190e6, KageEncoding.leafHash(b1[0]), keccak256("attack"));
        (, bytes32[][] memory p2, ) = submitBatchLeaves(2, h1, b2, bytes("c2"));

        vm.prank(challenger);
        settlement.challengeViolation(2, KageTypes.ViolationCode.V2, b2[0], p2[0], _emptySecond());

        assertEq(uint8(settlement.getBatch(2).status), uint8(KageTypes.Status.Rejected));
        // Attacker can never withdraw
        vm.expectRevert(KageTypes.NotPending.selector);
        settlement.withdraw(2, b2[0], p2[0]);
    }

    function test_V2_unregisteredMandate() public {
        bondDemoOperator();
        KageTypes.LeafInput[] memory b1 = new KageTypes.LeafInput[](1);
        b1[0] = makeSignedLeaf(keccak256("unknown"), 1, supplierA, 10e6, 10e6, bytes32(0), keccak256("t"));
        (, bytes32[][] memory p1, ) = submitBatchLeaves(1, bytes32(0), b1, bytes("c1"));

        vm.prank(challenger);
        settlement.challengeViolation(1, KageTypes.ViolationCode.V2, b1[0], p1[0], _emptySecond());
        assertEq(uint8(settlement.getBatch(1).status), uint8(KageTypes.Status.Rejected));
    }

    function test_V3_exceedsPerTxCap() public {
        (bytes32 mandateId, ) = registerDemoMandate();
        bondDemoOperator();

        KageTypes.LeafInput[] memory b1 = new KageTypes.LeafInput[](1);
        b1[0] = makeSignedLeaf(mandateId, 1, supplierA, 251e6, 251e6, bytes32(0), keccak256("t"));
        (, bytes32[][] memory p1, ) = submitBatchLeaves(1, bytes32(0), b1, bytes("c1"));

        vm.prank(challenger);
        settlement.challengeViolation(1, KageTypes.ViolationCode.V3, b1[0], p1[0], _emptySecond());
        assertEq(uint8(settlement.getBatch(1).status), uint8(KageTypes.Status.Rejected));
    }

    function test_V4_exceedsTotalCap() public {
        (bytes32 mandateId, ) = registerDemoMandate();
        bondDemoOperator();

        KageTypes.LeafInput[] memory b1 = new KageTypes.LeafInput[](1);
        b1[0] = makeSignedLeaf(mandateId, 1, supplierA, 200e6, 501e6, bytes32(0), keccak256("t"));
        (, bytes32[][] memory p1, ) = submitBatchLeaves(1, bytes32(0), b1, bytes("c1"));

        vm.prank(challenger);
        settlement.challengeViolation(1, KageTypes.ViolationCode.V4, b1[0], p1[0], _emptySecond());
        assertEq(uint8(settlement.getBatch(1).status), uint8(KageTypes.Status.Rejected));
    }

    function test_V5_forkAndCascadeReject() public {
        (bytes32 mandateId, ) = registerDemoMandate();
        bondDemoOperator();

        // Batch 1: seq 1
        KageTypes.LeafInput[] memory b1 = new KageTypes.LeafInput[](1);
        b1[0] = makeSignedLeaf(mandateId, 1, supplierA, 100e6, 100e6, bytes32(0), keccak256("t1"));
        (, bytes32[][] memory p1, bytes32 h1) = submitBatchLeaves(1, bytes32(0), b1, bytes("c1"));

        // Batch 2: fork on seq 1 with different taskRef
        KageTypes.LeafInput[] memory b2 = new KageTypes.LeafInput[](1);
        b2[0] = makeSignedLeaf(mandateId, 1, supplierB, 100e6, 100e6, bytes32(0), keccak256("t1-fork"));
        (, bytes32[][] memory p2, bytes32 h2) = submitBatchLeaves(2, h1, b2, bytes("c2"));

        // Batch 3: pending after batch 2 (must cascade reject!)
        KageTypes.LeafInput[] memory b3 = new KageTypes.LeafInput[](1);
        b3[0] = makeSignedLeaf(mandateId, 2, supplierA, 50e6, 150e6, KageEncoding.leafHash(b2[0]), keccak256("t2"));
        submitBatchLeaves(3, h2, b3, bytes("c3"));

        KageTypes.SecondLeaf memory sec = KageTypes.SecondLeaf({
            present: true,
            batchNo: 1,
            leaf: b1[0],
            proof: p1[0]
        });

        vm.prank(challenger);
        settlement.challengeViolation(2, KageTypes.ViolationCode.V5, b2[0], p2[0], sec);

        assertEq(uint8(settlement.getBatch(2).status), uint8(KageTypes.Status.Rejected));
        assertEq(uint8(settlement.getBatch(3).status), uint8(KageTypes.Status.Rejected));
        assertEq(settlement.headBatchNo(), 1);
    }

    function test_V5_badSeqOrSpentAfterLinkedPair() public {
        (bytes32 mandateId, ) = registerDemoMandate();
        bondDemoOperator();

        KageTypes.LeafInput[] memory b1 = new KageTypes.LeafInput[](1);
        b1[0] = makeSignedLeaf(mandateId, 1, supplierA, 100e6, 100e6, bytes32(0), keccak256("t1"));
        (, bytes32[][] memory p1, bytes32 h1) = submitBatchLeaves(1, bytes32(0), b1, bytes("c1"));

        // Batch 2: seq jumps to 3 while prevLeafHash points to b1[0]
        KageTypes.LeafInput[] memory b2 = new KageTypes.LeafInput[](1);
        b2[0] = makeSignedLeaf(mandateId, 3, supplierB, 50e6, 150e6, KageEncoding.leafHash(b1[0]), keccak256("t2-gap"));
        (, bytes32[][] memory p2, ) = submitBatchLeaves(2, h1, b2, bytes("c2"));

        KageTypes.SecondLeaf memory sec = KageTypes.SecondLeaf({
            present: true,
            batchNo: 1,
            leaf: b1[0],
            proof: p1[0]
        });

        vm.prank(challenger);
        settlement.challengeViolation(2, KageTypes.ViolationCode.V5, b2[0], p2[0], sec);
        assertEq(uint8(settlement.getBatch(2).status), uint8(KageTypes.Status.Rejected));
    }

    function test_V6_expiredOrRevoked() public {
        (bytes32 mandateId, ) = registerDemoMandate();
        bondDemoOperator();

        // Revoke at current timestamp
        uint64 revAt = uint64(block.timestamp);
        bytes32 revStruct = KageEncoding.revokeStructHash(mandateId, revAt);
        bytes32 d = KageEncoding.digest(block.chainid, address(settlement), revStruct);
        settlement.revokeMandate(mandateId, revAt, userKey, mockSign(userKey, d));

        vm.warp(block.timestamp + 10);

        KageTypes.LeafInput[] memory b1 = new KageTypes.LeafInput[](1);
        b1[0] = makeSignedLeaf(mandateId, 1, supplierA, 50e6, 50e6, bytes32(0), keccak256("t1"));
        (, bytes32[][] memory p1, ) = submitBatchLeaves(1, bytes32(0), b1, bytes("c1"));

        vm.prank(challenger);
        settlement.challengeViolation(1, KageTypes.ViolationCode.V6, b1[0], p1[0], _emptySecond());
        assertEq(uint8(settlement.getBatch(1).status), uint8(KageTypes.Status.Rejected));
    }
}
