// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {Script} from "forge-std/Script.sol";
import {MockUSDC} from "../src/token/MockUSDC.sol";
import {KageSettlement} from "../src/KageSettlement.sol";

contract DemoSeed is Script {
    function run() external {
        uint256 operatorKey = vm.envUint("OPERATOR_PRIVATE_KEY");
        address demoUser = vm.envAddress("DEMO_USER_ADDRESS");

        string memory deployJson = vm.readFile("./deployments/diana.json");
        address usdcAddr = vm.parseJsonAddress(deployJson, ".mockUsdc");
        address settlementAddr = vm.parseJsonAddress(deployJson, ".kageSettlement");

        bytes memory opPqKey = new bytes(2592);
        for (uint256 i = 0; i < 2592; i++) opPqKey[i] = 0x33;

        vm.startBroadcast(operatorKey);
        MockUSDC(usdcAddr).mint(demoUser, 1000e6);
        KageSettlement(settlementAddr).bondOperator{value: 20 ether}(opPqKey);
        vm.stopBroadcast();
    }
}
