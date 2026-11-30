// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {Script, console2} from "forge-std/Script.sol";
import {MockUSDC} from "../src/token/MockUSDC.sol";

/// @notice Mints 1,000 demo mUSDC to the demo user (the `user` script account) and, when
///         DASHBOARD_USER_ADDRESS is set, to the QoreX account connected to the dashboard.
/// @dev The operator is NOT bonded here: bondOperator stores keccak256(operatorKey) and every
///      submitBatch must present that exact ML-DSA-87 key, so the operator bonds itself with its
///      real key on start-up (AUTO_BOND=1). Bonding a placeholder key here would lock the slot.
contract DemoSeed is Script {
    uint256 internal constant AMOUNT = 1000e6;

    function run() external {
        uint256 funderKey = vm.envUint("DEPLOYER_PRIVATE_KEY");
        address demoUser = vm.envAddress("DEMO_USER_ADDRESS");
        address dashboardUser = vm.envOr("DASHBOARD_USER_ADDRESS", address(0));

        string memory deployJson = vm.readFile("./deployments/diana.json");
        MockUSDC usdc = MockUSDC(vm.parseJsonAddress(deployJson, ".mockUsdc"));

        vm.startBroadcast(funderKey);
        if (usdc.balanceOf(demoUser) < AMOUNT) usdc.mint(demoUser, AMOUNT - usdc.balanceOf(demoUser));
        if (dashboardUser != address(0) && usdc.balanceOf(dashboardUser) < AMOUNT) {
            usdc.mint(dashboardUser, AMOUNT - usdc.balanceOf(dashboardUser));
        }
        vm.stopBroadcast();

        console2.log("demo user mUSDC", usdc.balanceOf(demoUser));
        if (dashboardUser != address(0)) console2.log("dashboard user mUSDC", usdc.balanceOf(dashboardUser));
    }
}
