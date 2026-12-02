// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {KageFixture} from "./helpers/KageFixture.sol";
import {KageTypes} from "../src/KageTypes.sol";
import {KageEncoding} from "../src/KageEncoding.sol";

contract SettlementTest is KageFixture {
    function test_honestLifecycle() public {
        // 1. User registers demo mandate (500e6 total, 250e6 perTx)
        (bytes32 mandateId, ) = registerDemoMandate();
        assertEq(usdc.balanceOf(address(settlement)), 500e6);
        assertEq(usdc.balanceOf(user), 500e6);

        // 2. Operator bonds 20 QOR
        bondDemoOperator();
        (address op, , uint256 bondAmt) = settlement.operatorInfo();
        assertEq(op, operator);
        assertEq(bondAmt, 20 ether);

        // 3. Submit batch 1 with 2 leaves (Supplier A 180e6, Supplier B 220e6)
        KageTypes.LeafInput[] memory leaves = new KageTypes.LeafInput[](2);
        leaves[0] = makeSignedLeaf(mandateId, 1, supplierA, 180e6, 180e6, bytes32(0), keccak256("t1"));
        bytes32 leaf0Hash = KageEncoding.leafHash(leaves[0]);
        leaves[1] = makeSignedLeaf(mandateId, 2, supplierB, 220e6, 400e6, leaf0Hash, keccak256("t2"));

        (, bytes32[][] memory proofs, ) = submitBatchLeaves(1, bytes32(0), leaves, bytes("sealed-batch-1"));

        // 4. Warp past challenge window and finalize
        vm.warp(block.timestamp + CHALLENGE_WINDOW + 1);
        vm.expectEmit(true, false, false, false);
        emit KageTypes.BatchFinalized(1);
        settlement.finalize(1);

        assertEq(uint8(settlement.getBatch(1).status), uint8(KageTypes.Status.Final));

        // 5. Both suppliers withdraw
        settlement.withdraw(1, leaves[0], proofs[0]);
        settlement.withdraw(1, leaves[1], proofs[1]);
        assertEq(usdc.balanceOf(supplierA), 180e6);
        assertEq(usdc.balanceOf(supplierB), 220e6);
        assertTrue(settlement.isLeafPaid(leaf0Hash));

        // 6. Warp past expiry + window + claim period, user reclaims remaining 100e6
        vm.warp(block.timestamp + 24 hours + CHALLENGE_WINDOW + CLAIM_PERIOD + 1);
        vm.prank(user);
        settlement.reclaim(mandateId);
        assertEq(usdc.balanceOf(user), 600e6);
        assertEq(usdc.balanceOf(address(settlement)), 0);
    }
}
