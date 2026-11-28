// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {IPqVerifier} from "./IPqVerifier.sol";

/// @notice Wraps QoreChain's native ML-DSA-87 verification precompile on Diana.
/// @dev Precompile address & ABI sourced from @qorechain/evm (PRECOMPILE_ADDRESSES.pqcVerify & IQORE_PQC_ABI)
///      and github.com/qorechain/build-before-qday (01-qday-vault):
///      `pqcVerify(bytes pubkey, bytes signature, bytes message) external view returns (bool valid)`
contract QorePqVerifier is IPqVerifier {
    /// @dev QoreChain pqcVerify precompile address on Diana testnet.
    address public constant PQC_VERIFY_PRECOMPILE = 0x0000000000000000000000000000000000000a01;

    /// @inheritdoc IPqVerifier
    function verify(bytes calldata pubKey, bytes32 digest, bytes calldata sig) external view override returns (bool) {
        // The precompile expects `message` as `bytes`; pass the 32-byte digest as `abi.encodePacked(digest)`.
        (bool success, bytes memory data) = PQC_VERIFY_PRECOMPILE.staticcall(
            abi.encodeWithSignature("pqcVerify(bytes,bytes,bytes)", pubKey, sig, abi.encodePacked(digest))
        );
        if (!success || data.length < 32) {
            return false;
        }
        return abi.decode(data, (bool));
    }
}
