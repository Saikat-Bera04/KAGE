// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {Script} from "forge-std/Script.sol";
import {QorePqVerifier} from "../src/verifiers/QorePqVerifier.sol";
import {MockUSDC} from "../src/token/MockUSDC.sol";
import {KageSettlement} from "../src/KageSettlement.sol";

contract Deploy is Script {
    uint64 internal constant CHALLENGE_WINDOW = 600;
    uint64 internal constant CLAIM_PERIOD = 600;
    uint256 internal constant MIN_BOND = 20 ether;

    function run() external {
        uint256 deployerKey = vm.envUint("DEPLOYER_PRIVATE_KEY");
        vm.startBroadcast(deployerKey);

        QorePqVerifier verifier = new QorePqVerifier();
        MockUSDC usdc = new MockUSDC();
        KageSettlement settlement = new KageSettlement(
            verifier,
            CHALLENGE_WINDOW,
            CLAIM_PERIOD,
            MIN_BOND
        );

        vm.stopBroadcast();

        string memory obj = "deploy";
        vm.serializeUint(obj, "chainId", block.chainid);
        vm.serializeUint(obj, "blockNumber", block.number);
        vm.serializeAddress(obj, "verifier", address(verifier));
        vm.serializeAddress(obj, "mockUsdc", address(usdc));
        string memory json = vm.serializeAddress(obj, "kageSettlement", address(settlement));
        vm.writeJson(json, "./deployments/diana.json");
    }
}
