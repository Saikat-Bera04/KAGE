// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

interface IPqVerifier {
    function verify(bytes calldata pubKey, bytes32 digest, bytes calldata sig) external view returns (bool);
}
