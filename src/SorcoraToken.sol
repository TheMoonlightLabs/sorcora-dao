// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {ERC20} from "@openzeppelin/contracts/token/ERC20/ERC20.sol";
import {ERC20Permit} from "@openzeppelin/contracts/token/ERC20/extensions/ERC20Permit.sol";
import {ERC20Votes} from "@openzeppelin/contracts/token/ERC20/extensions/ERC20Votes.sol";
import {Nonces} from "@openzeppelin/contracts/utils/Nonces.sol";

/// @title SorcoraToken ($SCR)
/// @notice ERC20Votes governance token for Sorcora Commons DAO on Base Sepolia.
/// @dev Extended from andreagnzz/governance-dao with a capped 1-tx public testnet faucet + auto-delegation.
contract SorcoraToken is ERC20, ERC20Permit, ERC20Votes {
    uint256 public constant CLAIM_AMOUNT = 1_000 ether;
    uint256 public constant MAX_FAUCET_CLAIMS = 500;

    mapping(address => bool) public hasClaimed;
    uint256 public totalClaims;

    event FaucetClaimed(address indexed claimant, uint256 amount, bool autoDelegated);

    error AlreadyClaimed();
    error FaucetExhausted();

    /// @notice Deploys $SCR and mints initial bootstrap + treasury allocation to the deployer.
    /// @param initialRecipient Address receiving initial supply (to be split with DAO Timelock treasury).
    constructor(address initialRecipient)
        ERC20("Sorcora Commons", "SCR")
        ERC20Permit("Sorcora Commons")
    {
        // 50,000 SCR bootstrap + 200,000 SCR for DAO Timelock treasury
        _mint(initialRecipient, 250_000 ether);
    }

    /// @notice One-time public testnet faucet: mints 1,000 $SCR and auto-delegates voting power to caller.
    function claim() external {
        if (hasClaimed[msg.sender]) revert AlreadyClaimed();
        if (totalClaims >= MAX_FAUCET_CLAIMS) revert FaucetExhausted();

        hasClaimed[msg.sender] = true;
        totalClaims += 1;

        _mint(msg.sender, CLAIM_AMOUNT);

        bool autoDelegated = false;
        if (delegates(msg.sender) == address(0)) {
            _delegate(msg.sender, msg.sender);
            autoDelegated = true;
        }

        emit FaucetClaimed(msg.sender, CLAIM_AMOUNT, autoDelegated);
    }

    function _update(address from, address to, uint256 value) internal override(ERC20, ERC20Votes) {
        super._update(from, to, value);
    }

    function nonces(address owner) public view override(ERC20Permit, Nonces) returns (uint256) {
        return super.nonces(owner);
    }
}
