// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {Test} from "forge-std/Test.sol";
import {QorePqVerifier} from "../src/verifiers/QorePqVerifier.sol";

/// @notice One real ML-DSA-87 signature, made by @kage/sdk with PQ_MODE=real, verified by
///         QorePqVerifier through QoreChain's pqcVerify precompile on a Diana fork.
/// @dev Run by stage 9 of `npm run test:all -- --diana`:
///        tsx scripts/gen-pq-fixture.ts   (writes test/fixtures/pq-real.json)
///        forge test --fork-url $DIANA_RPC --match-contract QoreVerifierFork
///      Skips itself anywhere else (no precompile off Diana, or no fixture yet).
contract QoreVerifierForkTest is Test {
    string internal constant FIXTURE = "./test/fixtures/pq-real.json";

    function _load() internal returns (bool ok, bytes memory pubKey, bytes32 digest, bytes memory sig) {
        if (block.chainid != 9800 || !vm.exists(FIXTURE)) {
            vm.skip(true);
            return (false, pubKey, digest, sig);
        }
        string memory json = vm.readFile(FIXTURE);
        pubKey = vm.parseJsonBytes(json, ".publicKey");
        digest = vm.parseJsonBytes32(json, ".digest");
        sig = vm.parseJsonBytes(json, ".signature");
        ok = true;
    }

    function test_realMlDsa87SignatureVerifies() public {
        (bool ok, bytes memory pubKey, bytes32 digest, bytes memory sig) = _load();
        if (!ok) return;
        assertEq(pubKey.length, 2592, "ML-DSA-87 public key length");
        assertEq(sig.length, 4627, "ML-DSA-87 signature length");
        QorePqVerifier v = new QorePqVerifier();
        assertTrue(v.verify(pubKey, digest, sig), "precompile rejected a valid ML-DSA-87 signature");
    }

    function test_tamperedSignatureAndDigestFail() public {
        (bool ok, bytes memory pubKey, bytes32 digest, bytes memory sig) = _load();
        if (!ok) return;
        QorePqVerifier v = new QorePqVerifier();
        bytes memory bad = bytes.concat(sig);
        bad[100] ^= 0x01;
        assertFalse(v.verify(pubKey, digest, bad), "tampered signature verified");
        assertFalse(v.verify(pubKey, keccak256(abi.encode(digest)), sig), "signature verified for another digest");
    }
}
