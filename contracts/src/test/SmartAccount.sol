// SPDX-License-Identifier: MIT
pragma solidity 0.8.24;

/// @title Stand-in for a KUB Wallet account in tests: a contract with no ERC-721 receiver hook.
contract SmartAccount {
    function execute(address target, bytes calldata data) external {
        (bool ok, bytes memory reason) = target.call(data);
        if (!ok) {
            assembly {
                revert(add(reason, 0x20), mload(reason))
            }
        }
    }
}
