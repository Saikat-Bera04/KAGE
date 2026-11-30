// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {Script} from "forge-std/Script.sol";
import {MockUSDC} from "../src/token/MockUSDC.sol";

/// @notice Mints demo mUSDC to the demo user.
/// @dev The operator is NOT bonded here: bondOperator stores keccak256(operatorKey) and every
///      submitBatch must present that exact ML-DSA-87 key, so the operator bonds itself with its
///      real key on start-up (AUTO_BOND=1). Bonding a placeholder key here would lock the slot.
contract DemoSeed is Script {
    function run() external {
        uint256 funderKey = vm.envUint("DEPLOYER_PRIVATE_KEY");
        address demoUser = vm.envAddress("DEMO_USER_ADDRESS");

        string memory deployJson = vm.readFile("./deployments/diana.json");
        address usdcAddr = vm.parseJsonAddress(deployJson, ".mockUsdc");

        vm.startBroadcast(funderKey);
        MockUSDC(usdcAddr).mint(demoUser, 1000e6);
        vm.stopBroadcast();
    }
}
