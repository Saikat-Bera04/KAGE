// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {KageFixture} from "./helpers/KageFixture.sol";
import {KageTypes} from "../src/KageTypes.sol";
import {KageEncoding} from "../src/KageEncoding.sol";

contract AttacksTest is KageFixture {
    function test_forgedUserSignatureReverts() public {
        address[] memory recips = new address[](1);
        recips[0] = supplierA;
        KageTypes.MandateInput memory m = KageTypes.MandateInput({
            asset: address(usdc),
            recipients: recips,
            perTxCap: 100e6,
            totalCap: 200e6,
            validFrom: uint64(block.timestamp),
            expiresAt: uint64(block.timestamp + 1 hours)
        });
        bytes memory badSig = new bytes(4627);
        vm.startPrank(user);
        usdc.approve(address(settlement), 200e6);
        vm.expectRevert(KageTypes.BadSignature.selector);
        settlement.registerMandate(m, userKey, agentKey, badSig);
        vm.stopPrank();
    }

    function test_forgedOperatorSigWrongPrevAndCiphertextMismatchRevert() public {
        (bytes32 mandateId, ) = registerDemoMandate();
        bondDemoOperator();

        KageTypes.LeafInput[] memory leaves = new KageTypes.LeafInput[](1);
        leaves[0] = makeSignedLeaf(mandateId, 1, supplierA, 50e6, 50e6, bytes32(0), keccak256("t"));
        bytes32[] memory lHashes = new bytes32[](1);
        lHashes[0] = KageEncoding.leafHash(leaves[0]);
        (bytes32 root, ) = buildMerkleTree(lHashes);

        KageTypes.BatchHeader memory h = KageTypes.BatchHeader({
            batchNo: 1,
            prevHeaderHash: keccak256("wrong"),
            actionRoot: root,
            leafCount: 1,
            ciphertextHash: keccak256("cipher"),
            submittedAt: uint64(block.timestamp)
        });
        bytes memory opSig = mockSign(operatorKey, KageEncoding.digest(block.chainid, address(settlement), KageEncoding.headerStructHash(h)));

        vm.prank(operator);
        vm.expectRevert(KageTypes.WrongPrevHeader.selector);
        settlement.submitBatch(h, operatorKey, opSig, bytes("cipher"));

        h.prevHeaderHash = bytes32(0);
        opSig = mockSign(operatorKey, KageEncoding.digest(block.chainid, address(settlement), KageEncoding.headerStructHash(h)));

        vm.prank(operator);
        vm.expectRevert(KageTypes.CiphertextMismatch.selector);
        settlement.submitBatch(h, operatorKey, opSig, bytes("tampered"));

        vm.prank(operator);
        vm.expectRevert(KageTypes.BadSignature.selector);
        settlement.submitBatch(h, operatorKey, new bytes(4627), bytes("cipher"));
    }

    function test_doubleWithdrawPendingFinalizeOrderReclaimTiming() public {
        (bytes32 mandateId, ) = registerDemoMandate();
        bondDemoOperator();

        KageTypes.LeafInput[] memory leaves = new KageTypes.LeafInput[](1);
        leaves[0] = makeSignedLeaf(mandateId, 1, supplierA, 50e6, 50e6, bytes32(0), keccak256("t"));
        (, bytes32[][] memory p1, ) = submitBatchLeaves(1, bytes32(0), leaves, bytes("c1"));

        // Withdraw from Pending reverts
        vm.expectRevert(KageTypes.NotPending.selector);
        settlement.withdraw(1, leaves[0], p1[0]);

        // Finalize before window closes reverts
        vm.expectRevert(KageTypes.WindowOpen.selector);
        settlement.finalize(1);

        // Warp past window
        vm.warp(block.timestamp + CHALLENGE_WINDOW + 1);

        // Challenge after window reverts
        KageTypes.SecondLeaf memory emptySec;
        vm.prank(challenger);
        vm.expectRevert(KageTypes.WindowClosed.selector);
        settlement.challengeViolation(1, KageTypes.ViolationCode.V2, leaves[0], p1[0], emptySec);

        // Finalize batch 2 out of order reverts
        vm.expectRevert(KageTypes.NotPending.selector);
        settlement.finalize(2);

        settlement.finalize(1);
        settlement.withdraw(1, leaves[0], p1[0]);

        // Double withdraw reverts
        vm.expectRevert(KageTypes.AlreadyPaid.selector);
        settlement.withdraw(1, leaves[0], p1[0]);

        // Reclaim too early reverts
        vm.prank(user);
        vm.expectRevert(KageTypes.TooEarly.selector);
        settlement.reclaim(mandateId);
    }
}
