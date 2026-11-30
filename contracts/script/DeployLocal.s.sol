// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {Script} from "forge-std/Script.sol";
import {MockPqVerifier} from "../src/verifiers/MockPqVerifier.sol";
import {MockUSDC} from "../src/token/MockUSDC.sol";
import {KageSettlement} from "../src/KageSettlement.sol";

/// @notice Local test stack (Anvil, chain id 9800): MockPqVerifier (matches the SDK's
///         PQ_MODE=mock signatures), MockUSDC and KageSettlement with short windows, then
///         mints demo mUSDC to the user. Writes ./deployments/local.json.
/// @dev Used by scripts/local-stack.ts. Never broadcast this to Diana: MockPqVerifier
///      accepts mock signatures.
contract DeployLocal is Script {
    function run() external {
        require(block.chainid == 9800, "DeployLocal: expected the local Anvil chain (9800)");
        uint256 deployerKey = vm.envUint("DEPLOYER_PRIVATE_KEY");
        address demoUser = vm.envAddress("DEMO_USER_ADDRESS");
        uint64 window = uint64(vm.envOr("CHALLENGE_WINDOW", uint256(30)));
        uint64 claim = uint64(vm.envOr("CLAIM_PERIOD", uint256(30)));
        uint256 minBond = vm.envOr("MIN_BOND", uint256(20 ether));
        uint256 mintAmount = vm.envOr("DEMO_MINT", uint256(1000e6));

        uint256 startBlock = block.number;
        vm.startBroadcast(deployerKey);
        MockPqVerifier verifier = new MockPqVerifier();
        MockUSDC usdc = new MockUSDC();
        KageSettlement settlement = new KageSettlement(verifier, window, claim, minBond);
        usdc.mint(demoUser, mintAmount);
        vm.stopBroadcast();

        string memory obj = "deploy";
        vm.serializeUint(obj, "chainId", block.chainid);
        vm.serializeUint(obj, "blockNumber", startBlock);
        vm.serializeUint(obj, "challengeWindow", window);
        vm.serializeUint(obj, "claimPeriod", claim);
        vm.serializeUint(obj, "minBond", minBond);
        vm.serializeAddress(obj, "verifier", address(verifier));
        vm.serializeAddress(obj, "mockUsdc", address(usdc));
        string memory json = vm.serializeAddress(obj, "kageSettlement", address(settlement));
        vm.writeJson(json, "./deployments/local.json");
    }
}
