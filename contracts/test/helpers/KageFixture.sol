// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {Test} from "forge-std/Test.sol";
import {KageSettlement} from "../../src/KageSettlement.sol";
import {KageTypes} from "../../src/KageTypes.sol";
import {KageEncoding} from "../../src/KageEncoding.sol";
import {MockPqVerifier} from "../../src/verifiers/MockPqVerifier.sol";
import {MockUSDC} from "../../src/token/MockUSDC.sol";

abstract contract KageFixture is Test {
    MockPqVerifier public verifier;
    MockUSDC public usdc;
    KageSettlement public settlement;

    uint64 public constant CHALLENGE_WINDOW = 600;
    uint64 public constant CLAIM_PERIOD = 600;
    uint256 public constant MIN_BOND = 20 ether;

    address public user = makeAddr("user");
    address public operator = makeAddr("operator");
    address public challenger = makeAddr("challenger");
    address public supplierA = makeAddr("supplierA");
    address public supplierB = makeAddr("supplierB");
    address public attacker = address(0xa77AC40000000000000000000000000000000001);

    bytes public userKey;
    bytes public agentKey;
    bytes public operatorKey;

    function setUp() public virtual {
        verifier = new MockPqVerifier();
        usdc = new MockUSDC();
        settlement = new KageSettlement(verifier, CHALLENGE_WINDOW, CLAIM_PERIOD, MIN_BOND);

        userKey = _makeKey(0x11);
        agentKey = _makeKey(0x22);
        operatorKey = _makeKey(0x33);

        vm.deal(user, 100 ether);
        vm.deal(operator, 100 ether);
        vm.deal(challenger, 10 ether);
        usdc.mint(user, 1000e6);
    }

    function _makeKey(bytes1 fill) internal pure returns (bytes memory b) {
        b = new bytes(2592);
        for (uint256 i = 0; i < 2592; i++) {
            b[i] = fill;
        }
    }

    function mockSign(bytes memory pubKey, bytes32 digest) internal pure returns (bytes memory sig) {
        sig = new bytes(4627);
        bytes32 tag = keccak256(abi.encode(keccak256(pubKey), digest));
        assembly {
            mstore(add(sig, 32), tag)
        }
    }

    function buildMerkleTree(bytes32[] memory leaves) internal pure returns (bytes32 root, bytes32[][] memory proofs) {
        uint256 n = leaves.length;
        proofs = new bytes32[][](n);
        if (n == 0) return (bytes32(0), proofs);
        if (n == 1) return (leaves[0], proofs);

        // Build layers bottom-up
        bytes32[][] memory layers = new bytes32[][](10);
        uint256[] memory lens = new uint256[](10);
        layers[0] = new bytes32[](n);
        for (uint256 i = 0; i < n; i++) {
            layers[0][i] = leaves[i];
        }
        lens[0] = n;

        uint256 depth = 0;
        while (lens[depth] > 1) {
            uint256 curLen = lens[depth];
            uint256 nextLen = (curLen + 1) / 2;
            layers[depth + 1] = new bytes32[](nextLen);
            lens[depth + 1] = nextLen;
            for (uint256 i = 0; i < curLen; i += 2) {
                if (i + 1 < curLen) {
                    bytes32 a = layers[depth][i];
                    bytes32 b = layers[depth][i + 1];
                    layers[depth + 1][i / 2] = a <= b
                        ? keccak256(abi.encodePacked(a, b))
                        : keccak256(abi.encodePacked(b, a));
                } else {
                    layers[depth + 1][i / 2] = layers[depth][i];
                }
            }
            depth++;
        }
        root = layers[depth][0];

        for (uint256 idx = 0; idx < n; idx++) {
            bytes32[] memory tmp = new bytes32[](depth);
            uint256 pLen = 0;
            uint256 cur = idx;
            for (uint256 lvl = 0; lvl < depth; lvl++) {
                uint256 sibling = cur % 2 == 0 ? cur + 1 : cur - 1;
                if (sibling < lens[lvl]) {
                    tmp[pLen++] = layers[lvl][sibling];
                }
                cur /= 2;
            }
            proofs[idx] = new bytes32[](pLen);
            for (uint256 k = 0; k < pLen; k++) {
                proofs[idx][k] = tmp[k];
            }
        }
    }

    function registerDemoMandate() internal returns (bytes32 mandateId, KageTypes.MandateInput memory m) {
        address[] memory recips = new address[](2);
        recips[0] = supplierA;
        recips[1] = supplierB;

        m = KageTypes.MandateInput({
            asset: address(usdc),
            recipients: recips,
            perTxCap: 250e6,
            totalCap: 500e6,
            validFrom: uint64(block.timestamp),
            expiresAt: uint64(block.timestamp + 24 hours)
        });

        bytes32 mId = KageEncoding.mandateStructHash(
            keccak256(userKey),
            keccak256(agentKey),
            m.asset,
            m.recipients,
            m.perTxCap,
            m.totalCap,
            m.validFrom,
            m.expiresAt
        );
        bytes32 d = KageEncoding.digest(block.chainid, address(settlement), mId);
        bytes memory sig = mockSign(userKey, d);

        vm.startPrank(user);
        usdc.approve(address(settlement), m.totalCap);
        mandateId = settlement.registerMandate(m, userKey, agentKey, sig);
        vm.stopPrank();
    }

    function makeSignedLeaf(
        bytes32 mandateId,
        uint64 seq,
        address recipient,
        uint256 amount,
        uint256 spentAfter,
        bytes32 prevLeafHash,
        bytes32 taskRef
    ) internal view returns (KageTypes.LeafInput memory leaf) {
        leaf = KageTypes.LeafInput({
            mandateId: mandateId,
            seq: seq,
            recipient: recipient,
            amount: amount,
            spentAfter: spentAfter,
            prevLeafHash: prevLeafHash,
            taskRef: taskRef,
            agentSig: new bytes(0),
            agentKey: agentKey
        });
        bytes32 sHash = KageEncoding.leafStructHash(leaf);
        bytes32 d = KageEncoding.digest(block.chainid, address(settlement), sHash);
        leaf.agentSig = mockSign(agentKey, d);
    }

    function bondDemoOperator() internal {
        vm.prank(operator);
        settlement.bondOperator{value: MIN_BOND}(operatorKey);
    }

    function submitBatchLeaves(
        uint64 batchNo,
        bytes32 prevHeaderHash,
        KageTypes.LeafInput[] memory leaves,
        bytes memory ciphertext
    ) internal returns (bytes32 actionRoot, bytes32[][] memory proofs, bytes32 headerHash) {
        bytes32[] memory leafHashes = new bytes32[](leaves.length);
        for (uint256 i = 0; i < leaves.length; i++) {
            leafHashes[i] = KageEncoding.leafHash(leaves[i]);
        }
        (actionRoot, proofs) = buildMerkleTree(leafHashes);

        KageTypes.BatchHeader memory h = KageTypes.BatchHeader({
            batchNo: batchNo,
            prevHeaderHash: prevHeaderHash,
            actionRoot: actionRoot,
            leafCount: uint32(leaves.length),
            ciphertextHash: keccak256(ciphertext),
            submittedAt: uint64(block.timestamp)
        });
        headerHash = KageEncoding.headerStructHash(h);
        bytes32 d = KageEncoding.digest(block.chainid, address(settlement), headerHash);
        bytes memory opSig = mockSign(operatorKey, d);

        vm.prank(operator);
        settlement.submitBatch(h, operatorKey, opSig, ciphertext);
    }
}
