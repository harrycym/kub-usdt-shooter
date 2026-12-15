// SPDX-License-Identifier: MIT
pragma solidity 0.8.24;

import {Ownable} from "@openzeppelin/contracts/access/Ownable.sol";

/// @title Killpot Solana duel ledger: the KUB record of every 1v1 duel staked and paid on Solana.
/// @notice Players stake USDT on Solana into the Killpot escrow program, and the program pays the winner there.
/// This contract keeps the permanent public record on KUB: the duel, the result, the pot and the Solana
/// transaction that paid it, so anyone can check the payout on Solana Explorer from KUB Scan.
/// It holds no money. Only the game server writes, and each duel is written once.
contract KillpotSolanaLedger is Ownable {
    uint8 public constant OUTCOME_A = 0; // player A won the pot
    uint8 public constant OUTCOME_B = 1; // player B won the pot
    uint8 public constant OUTCOME_REFUND = 2; // draw, no opponent or abandoned: both stakes went back

    /// @notice The game server: the only wallet that writes results.
    address public server;
    /// @notice When each duel was recorded (0 = not yet).
    mapping(bytes32 duelId => uint256) public recordedAt;

    /// @param duelId The duel's id: the same 32 bytes that address the duel in the Solana escrow program.
    /// @param winner The winner's Solana address (base58), empty for a refund.
    /// @param pot What the winner received (or the total refunded), in USDT's smallest unit (6 decimals).
    /// @param solanaTx The Solana transaction that paid out (base58 signature).
    /// @param network "devnet" or "mainnet".
    event SolanaDuelRecorded(
        bytes32 indexed duelId, uint8 outcome, string winner, uint256 pot, string solanaTx, string network
    );
    event ServerChanged(address indexed server);

    error OnlyServer();
    error InvalidServer();
    error InvalidRecord();
    error AlreadyRecorded();

    modifier onlyServer() {
        if (msg.sender != server) revert OnlyServer();
        _;
    }

    constructor(address owner_, address server_) Ownable(owner_) {
        _setServer(server_);
    }

    function record(
        bytes32 duelId,
        uint8 outcome,
        string calldata winner,
        uint256 pot,
        string calldata solanaTx,
        string calldata network
    ) external onlyServer {
        if (duelId == bytes32(0) || outcome > OUTCOME_REFUND) revert InvalidRecord();
        uint256 txLen = bytes(solanaTx).length;
        if (txLen < 64 || txLen > 88) revert InvalidRecord(); // a base58 ed25519 signature
        uint256 winnerLen = bytes(winner).length;
        if (outcome == OUTCOME_REFUND ? winnerLen != 0 : (winnerLen < 32 || winnerLen > 44)) revert InvalidRecord();
        if (bytes(network).length == 0 || bytes(network).length > 16) revert InvalidRecord();
        if (recordedAt[duelId] != 0) revert AlreadyRecorded();
        recordedAt[duelId] = block.timestamp;
        emit SolanaDuelRecorded(duelId, outcome, winner, pot, solanaTx, network);
    }

    function setServer(address server_) external onlyOwner {
        _setServer(server_);
    }

    /// @dev The server key sits on a hosting provider, so it must never be the owner's.
    function _setServer(address server_) private {
        if (server_ == address(0) || server_ == owner()) revert InvalidServer();
        server = server_;
        emit ServerChanged(server_);
    }

    /// @dev Same rule from the other side: the owner can change, but never to the server wallet.
    function _transferOwnership(address newOwner) internal override {
        if (newOwner != address(0) && newOwner == server) revert InvalidServer();
        super._transferOwnership(newOwner);
    }
}
