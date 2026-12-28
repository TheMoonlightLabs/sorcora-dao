// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {TimelockController} from "@openzeppelin/contracts/governance/TimelockController.sol";

/// @title SorcoraTimelock
/// @notice Timelock treasury controller for Sorcora Commons DAO on Base Sepolia.
/// @dev Extended from andreagnzz/governance-dao. Holds DAO treasury ETH and $SCR.
contract SorcoraTimelock is TimelockController {
    constructor(
        uint256 minDelay,
        address[] memory proposers,
        address[] memory executors,
        address admin
    ) TimelockController(minDelay, proposers, executors, admin) {}
}
