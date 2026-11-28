// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {Script} from "forge-std/Script.sol";
import {KageEncoding} from "../src/KageEncoding.sol";
import {KageTypes} from "../src/KageTypes.sol";

contract GenVectors is Script {
    uint256 internal constant CHAIN_ID = 9800;
    address internal constant SETTLEMENT = 0x000000000000000000000000000000000000dEaD;
    address internal constant ASSET = 0x1111111111111111111111111111111111111111;
    address internal constant RECIP_A = 0x2222222222222222222222222222222222222222;
    address internal constant RECIP_B = 0x3333333333333333333333333333333333333333;

    function _fill(uint256 len, bytes1 b) internal pure returns (bytes memory out) {
        out = new bytes(len);
        for (uint256 i = 0; i < len; i++) {
            out[i] = b;
        }
    }

    function _merkle(bytes32[] memory leaves) internal pure returns (bytes32 root, bytes32[][] memory proofs) {
        uint256 n = leaves.length;
        proofs = new bytes32[][](n);
        if (n == 1) return (leaves[0], proofs);
        bytes32[][] memory layers = new bytes32[][](8);
        uint256[] memory lens = new uint256[](8);
        layers[0] = new bytes32[](n);
        for (uint256 i = 0; i < n; i++) layers[0][i] = leaves[i];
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
                uint256 sib = cur % 2 == 0 ? cur + 1 : cur - 1;
                if (sib < lens[lvl]) tmp[pLen++] = layers[lvl][sib];
                cur /= 2;
            }
            proofs[idx] = new bytes32[](pLen);
            for (uint256 k = 0; k < pLen; k++) proofs[idx][k] = tmp[k];
        }
    }

    function run() external {
        bytes memory userKey = _fill(2592, 0x11);
        bytes memory agentKey = _fill(2592, 0x22);
        bytes memory operatorKey = _fill(2592, 0x33);
        bytes memory dummySig = _fill(4627, 0x44);

        // 1. domain.json
        {
            string memory obj = "domain";
            vm.serializeUint(obj, "chainId", CHAIN_ID);
            vm.serializeAddress(obj, "settlement", SETTLEMENT);
            vm.serializeBytes32(obj, "DOMAIN_TYPEHASH", KageEncoding.DOMAIN_TYPEHASH);
            vm.serializeBytes32(obj, "MANDATE_TYPEHASH", KageEncoding.MANDATE_TYPEHASH);
            vm.serializeBytes32(obj, "LEAF_TYPEHASH", KageEncoding.LEAF_TYPEHASH);
            vm.serializeBytes32(obj, "HEADER_TYPEHASH", KageEncoding.HEADER_TYPEHASH);
            string memory json = vm.serializeBytes32(obj, "REVOKE_TYPEHASH", KageEncoding.REVOKE_TYPEHASH);
            vm.writeJson(json, "../spec/vectors/domain.json");
        }

        // 2. mandate.json
        address[] memory recips = new address[](2);
        recips[0] = RECIP_A;
        recips[1] = RECIP_B;
        bytes32 userKeyHash = keccak256(userKey);
        bytes32 agentKeyHash = keccak256(agentKey);
        bytes32 recipsHash = KageEncoding.recipientsHash(recips);
        bytes32 mandateId = KageEncoding.mandateStructHash(
            userKeyHash,
            agentKeyHash,
            ASSET,
            recips,
            250e6,
            500e6,
            1700000000,
            1700086400
        );
        bytes32 mandateDigest = KageEncoding.digest(CHAIN_ID, SETTLEMENT, mandateId);

        {
            string memory obj = "mandate";
            vm.serializeBytes(obj, "userKey", userKey);
            vm.serializeBytes(obj, "agentKey", agentKey);
            vm.serializeBytes32(obj, "userKeyHash", userKeyHash);
            vm.serializeBytes32(obj, "agentKeyHash", agentKeyHash);
            vm.serializeAddress(obj, "asset", ASSET);
            vm.serializeAddress(obj, "recipients", recips);
            vm.serializeBytes32(obj, "recipientsHash", recipsHash);
            vm.serializeUint(obj, "perTxCap", 250e6);
            vm.serializeUint(obj, "totalCap", 500e6);
            vm.serializeUint(obj, "validFrom", 1700000000);
            vm.serializeUint(obj, "expiresAt", 1700086400);
            vm.serializeBytes32(obj, "mandateId", mandateId);
            string memory json = vm.serializeBytes32(obj, "digest", mandateDigest);
            vm.writeJson(json, "../spec/vectors/mandate.json");
        }

        // 3. leaves.json
        KageTypes.LeafInput memory leaf1 = KageTypes.LeafInput({
            mandateId: mandateId,
            seq: 1,
            recipient: RECIP_A,
            amount: 180e6,
            spentAfter: 180e6,
            prevLeafHash: bytes32(0),
            taskRef: keccak256("task-1"),
            agentSig: dummySig,
            agentKey: agentKey
        });
        bytes32 leaf1Struct = KageEncoding.leafStructHash(leaf1);
        bytes32 leaf1Digest = KageEncoding.digest(CHAIN_ID, SETTLEMENT, leaf1Struct);
        bytes32 leaf1Hash = KageEncoding.leafHash(leaf1);

        KageTypes.LeafInput memory leaf2 = KageTypes.LeafInput({
            mandateId: mandateId,
            seq: 2,
            recipient: RECIP_B,
            amount: 220e6,
            spentAfter: 400e6,
            prevLeafHash: leaf1Hash,
            taskRef: keccak256("task-2"),
            agentSig: dummySig,
            agentKey: agentKey
        });
        bytes32 leaf2Struct = KageEncoding.leafStructHash(leaf2);
        bytes32 leaf2Digest = KageEncoding.digest(CHAIN_ID, SETTLEMENT, leaf2Struct);
        bytes32 leaf2Hash = KageEncoding.leafHash(leaf2);

        {
            string memory obj = "leaves";
            vm.serializeBytes32(obj, "mandateId", mandateId);
            vm.serializeBytes(obj, "agentSig", dummySig);
            vm.serializeBytes32(obj, "leaf1StructHash", leaf1Struct);
            vm.serializeBytes32(obj, "leaf1Digest", leaf1Digest);
            vm.serializeBytes32(obj, "leaf1Hash", leaf1Hash);
            vm.serializeBytes32(obj, "leaf2StructHash", leaf2Struct);
            vm.serializeBytes32(obj, "leaf2Digest", leaf2Digest);
            string memory json = vm.serializeBytes32(obj, "leaf2Hash", leaf2Hash);
            vm.writeJson(json, "../spec/vectors/leaves.json");
        }

        // 4. merkle.json (1, 2, 3, 5 leaves)
        bytes32[] memory l2 = new bytes32[](2);
        l2[0] = leaf1Hash;
        l2[1] = leaf2Hash;
        (bytes32 root2, bytes32[][] memory proofs2) = _merkle(l2);

        bytes32[] memory l3 = new bytes32[](3);
        l3[0] = leaf1Hash;
        l3[1] = leaf2Hash;
        l3[2] = keccak256("leaf-3");
        (bytes32 root3, bytes32[][] memory proofs3) = _merkle(l3);

        bytes32[] memory l5 = new bytes32[](5);
        for (uint256 i = 0; i < 5; i++) l5[i] = keccak256(abi.encodePacked("leaf-", i));
        (bytes32 root5, ) = _merkle(l5);

        {
            string memory obj = "merkle";
            vm.serializeBytes32(obj, "root1", leaf1Hash);
            vm.serializeBytes32(obj, "root2", root2);
            vm.serializeBytes32(obj, "proof2_0", proofs2[0]);
            vm.serializeBytes32(obj, "root3", root3);
            vm.serializeBytes32(obj, "proof3_2", proofs3[2]);
            string memory json = vm.serializeBytes32(obj, "root5", root5);
            vm.writeJson(json, "../spec/vectors/merkle.json");
        }

        // 5. header.json
        bytes memory ciphertext = bytes("kage-sealed-payload");
        bytes32 ciphertextHash = keccak256(ciphertext);
        KageTypes.BatchHeader memory header = KageTypes.BatchHeader({
            batchNo: 1,
            prevHeaderHash: bytes32(0),
            actionRoot: root2,
            leafCount: 2,
            ciphertextHash: ciphertextHash,
            submittedAt: 1700000100
        });
        bytes32 headerHash = KageEncoding.headerStructHash(header);
        bytes32 headerDigest = KageEncoding.digest(CHAIN_ID, SETTLEMENT, headerHash);

        {
            string memory obj = "header";
            vm.serializeBytes(obj, "operatorKey", operatorKey);
            vm.serializeUint(obj, "batchNo", 1);
            vm.serializeBytes32(obj, "prevHeaderHash", bytes32(0));
            vm.serializeBytes32(obj, "actionRoot", root2);
            vm.serializeUint(obj, "leafCount", 2);
            vm.serializeBytes32(obj, "ciphertextHash", ciphertextHash);
            vm.serializeUint(obj, "submittedAt", 1700000100);
            vm.serializeBytes32(obj, "headerHash", headerHash);
            string memory json = vm.serializeBytes32(obj, "digest", headerDigest);
            vm.writeJson(json, "../spec/vectors/header.json");
        }

        // 6. violations.json
        {
            string memory obj = "violations";
            vm.serializeString(obj, "V1", "bad_signature");
            vm.serializeString(obj, "V2", "unapproved_recipient");
            vm.serializeString(obj, "V3", "exceeds_per_tx_cap");
            vm.serializeString(obj, "V4", "exceeds_total_cap");
            vm.serializeString(obj, "V5", "broken_chain_or_fork");
            string memory json = vm.serializeString(obj, "V6", "expired_or_revoked");
            vm.writeJson(json, "../spec/vectors/violations.json");
        }
    }
}
