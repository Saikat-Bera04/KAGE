// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {IPqVerifier} from "./IPqVerifier.sol";

/// @notice Local test-only verifier simulating ML-DSA-87 key/sig sizes without the QoreChain precompile.
contract MockPqVerifier is IPqVerifier {
    uint256 public constant PUBKEY_LEN = 2592;
    uint256 public constant SIG_LEN = 4627;

    function verify(bytes calldata pubKey, bytes32 digest, bytes calldata sig) external pure override returns (bool) {
        if (pubKey.length != PUBKEY_LEN || sig.length != SIG_LEN) {
            return false;
        }
        bytes32 expected = keccak256(abi.encode(keccak256(pubKey), digest));
        bytes32 prefix;
        assembly {
            prefix := calldataload(sig.offset)
        }
        return prefix == expected;
    }
}
