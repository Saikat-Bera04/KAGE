// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {console2} from "forge-std/console2.sol";
import {KageFixture} from "./helpers/KageFixture.sol";
import {KageTypes} from "../src/KageTypes.sol";
import {KageEncoding} from "../src/KageEncoding.sol";

/// @notice Gas profile for the test report (stage 2). Prints `GAS <name>: <gas>` lines.
/// @dev In-test execution gas: excludes the 21,000 base cost and calldata, which the local
///      end-to-end stage measures from real transaction receipts. Ciphertexts are sized like
///      real sealed payloads (each leaf carries a 4,627-byte ML-DSA-87 signature and a
///      2,592-byte key; two ML-KEM-1024 recipients at 1,568 bytes each).
contract GasTest is KageFixture {
    uint256 internal constant LEAF_PAYLOAD = 4627 + 2592 + 200;
    uint256 internal constant KEM_OVERHEAD = 2 * 1568 + 64;
    uint256 internal constant LIMIT = 15_000_000;

    function _ciphertext(uint256 leaves) internal pure returns (bytes memory ct) {
        ct = new bytes(KEM_OVERHEAD + leaves * LEAF_PAYLOAD);
        for (uint256 i = 0; i < ct.length; i += 97) ct[i] = bytes1(uint8(i));
    }

    function _report(string memory name, uint256 gas) internal pure {
        console2.log(string.concat("GAS ", name, ":"), gas);
        require(gas < LIMIT, string.concat(name, " uses more than 15M gas"));
    }

    function _chain(bytes32 mandateId, uint256 n, uint256 amount) internal view returns (KageTypes.LeafInput[] memory leaves) {
        leaves = new KageTypes.LeafInput[](n);
        bytes32 prev;
        for (uint256 i = 0; i < n; i++) {
            leaves[i] = makeSignedLeaf(mandateId, uint64(i + 1), i % 2 == 0 ? supplierA : supplierB, amount, amount * (i + 1), prev, keccak256(abi.encode("task", i)));
            prev = KageEncoding.leafHash(leaves[i]);
        }
    }

    function _submit(uint64 batchNo, bytes32 prevHeader, KageTypes.LeafInput[] memory leaves) internal returns (uint256 gasUsed, bytes32[][] memory proofs, bytes32 headerHash) {
        bytes32[] memory hashes = new bytes32[](leaves.length);
        for (uint256 i = 0; i < leaves.length; i++) hashes[i] = KageEncoding.leafHash(leaves[i]);
        bytes32 root;
        (root, proofs) = buildMerkleTree(hashes);
        bytes memory ct = _ciphertext(leaves.length);
        KageTypes.BatchHeader memory h = KageTypes.BatchHeader({
            batchNo: batchNo,
            prevHeaderHash: prevHeader,
            actionRoot: root,
            leafCount: uint32(leaves.length),
            ciphertextHash: keccak256(ct),
            submittedAt: uint64(block.timestamp)
        });
        headerHash = KageEncoding.headerStructHash(h);
        bytes memory sig = mockSign(operatorKey, KageEncoding.digest(block.chainid, address(settlement), headerHash));
        vm.prank(operator);
        uint256 g = gasleft();
        settlement.submitBatch(h, operatorKey, sig, ct);
        gasUsed = g - gasleft();
    }

    function _noSecond() internal pure returns (KageTypes.SecondLeaf memory s) {}

    function test_gas_register_submit2_finalize_withdraw() public {
        uint256 g = gasleft();
        (bytes32 mandateId, ) = registerDemoMandate();
        _report("registerMandate (incl. approve + deposit)", g - gasleft());
        bondDemoOperator();

        KageTypes.LeafInput[] memory leaves = _chain(mandateId, 2, 200e6);
        (uint256 used, bytes32[][] memory proofs, ) = _submit(1, bytes32(0), leaves);
        _report("submitBatch (2 leaves)", used);

        vm.warp(block.timestamp + CHALLENGE_WINDOW + 1);
        g = gasleft();
        settlement.finalize(1);
        _report("finalize", g - gasleft());

        g = gasleft();
        settlement.withdraw(1, leaves[0], proofs[0]);
        _report("withdraw", g - gasleft());
    }

    function test_gas_submitBatch_8() public {
        (bytes32 mandateId, ) = registerDemoMandate();
        bondDemoOperator();
        (uint256 used, , ) = _submit(1, bytes32(0), _chain(mandateId, 8, 50e6));
        _report("submitBatch (8 leaves)", used);
    }

    function test_gas_challenge_V2() public {
        (bytes32 mandateId, ) = registerDemoMandate();
        bondDemoOperator();
        KageTypes.LeafInput[] memory leaves = new KageTypes.LeafInput[](2);
        leaves[0] = makeSignedLeaf(mandateId, 1, supplierA, 40e6, 40e6, bytes32(0), keccak256("t"));
        leaves[1] = makeSignedLeaf(mandateId, 2, attacker, 90e6, 130e6, KageEncoding.leafHash(leaves[0]), keccak256("t"));
        (, bytes32[][] memory proofs, ) = _submit(1, bytes32(0), leaves);
        vm.prank(challenger);
        uint256 g = gasleft();
        settlement.challengeViolation(1, KageTypes.ViolationCode.V2, leaves[1], proofs[1], _noSecond());
        _report("challengeViolation (V2, incl. reject + slash)", g - gasleft());
        assertEq(uint8(settlement.getBatch(1).status), uint8(KageTypes.Status.Rejected));
    }

    function test_gas_challenge_V1() public {
        (bytes32 mandateId, ) = registerDemoMandate();
        bondDemoOperator();
        KageTypes.LeafInput[] memory leaves = _chain(mandateId, 2, 100e6);
        leaves[1].agentSig[0] ^= 0xff;
        (, bytes32[][] memory proofs, ) = _submit(1, bytes32(0), leaves);
        vm.prank(challenger);
        uint256 g = gasleft();
        settlement.challengeViolation(1, KageTypes.ViolationCode.V1, leaves[1], proofs[1], _noSecond());
        _report("challengeViolation (V1, mock verifier, incl. reject + slash)", g - gasleft());
        assertEq(uint8(settlement.getBatch(1).status), uint8(KageTypes.Status.Rejected));
    }
}
