// SPDX-License-Identifier: MIT
pragma solidity 0.8.24;

import {Ownable} from "@openzeppelin/contracts/access/Ownable.sol";

/// @title Killpot arena: the chips and the public record of every kill.
/// @notice Chips are a game score with no value. They cannot be bought, cashed out or sent to another wallet.
/// The zero address is the house: a bot or a guest without a wallet.
contract KillpotArena is Ownable {
    /// @notice Every entry leaves the player with at least this many chips.
    uint256 public constant ENTRY_CHIPS = 20;

    struct MatchResult {
        address winner;
        bool closed;
    }

    /// @notice The game server: the only wallet that records kills and results.
    address public server;

    mapping(address player => uint256) public chips;
    /// @notice Which wallet used each ticket. The game server gives one random ticket to each connection.
    mapping(bytes32 ticket => address) public playerOfTicket;
    mapping(bytes32 matchId => MatchResult) public matches;
    /// @dev One bit per kill, 256 kills per slot, so a kill costs as little gas as possible.
    mapping(bytes32 matchId => mapping(uint256 word => uint256)) private _recorded;

    event Entered(address indexed player, bytes32 indexed ticket, uint256 chips);
    event Kill(
        bytes32 indexed matchId, address indexed killer, address indexed victim, uint32 killIndex, uint256 chipsMoved
    );
    event MatchClosed(bytes32 indexed matchId, address indexed winner);
    event ServerChanged(address indexed server);

    error OnlyServer();
    error InvalidServer();
    error InvalidTicket();
    error TicketAlreadyUsed();
    error KillAlreadyRecorded();
    error MatchAlreadyClosed();

    modifier onlyServer() {
        if (msg.sender != server) revert OnlyServer();
        _;
    }

    constructor(address owner_, address server_) Ownable(owner_) {
        _setServer(server_);
    }

    /// @notice Links the caller's wallet to their game connection and tops them up to 20 chips.
    function enter(bytes32 ticket) external {
        if (ticket == bytes32(0)) revert InvalidTicket();
        if (playerOfTicket[ticket] != address(0)) revert TicketAlreadyUsed();
        playerOfTicket[ticket] = msg.sender;

        uint256 balance = chips[msg.sender];
        if (balance < ENTRY_CHIPS) {
            balance = ENTRY_CHIPS;
            chips[msg.sender] = balance;
        }
        emit Entered(msg.sender, ticket, balance);
    }

    /// @notice Records one kill and moves 1 chip from the victim to the killer.
    /// If the victim has no chips left, the kill is recorded and nothing moves.
    function recordKill(bytes32 matchId, uint32 killIndex, address killer, address victim) external onlyServer {
        if (matches[matchId].closed) revert MatchAlreadyClosed();

        uint256 word = killIndex >> 8;
        uint256 bit = 1 << (killIndex & 0xff);
        uint256 recorded = _recorded[matchId][word];
        if (recorded & bit != 0) revert KillAlreadyRecorded();
        _recorded[matchId][word] = recorded | bit;

        uint256 moved;
        if (killer != victim) {
            moved = 1;
            if (victim != address(0)) {
                uint256 balance = chips[victim];
                if (balance == 0) moved = 0;
                else chips[victim] = balance - 1;
            }
            if (moved == 1 && killer != address(0)) chips[killer] += 1;
        }
        emit Kill(matchId, killer, victim, killIndex, moved);
    }

    /// @notice Stores who won. A closed match accepts no more kills.
    function closeMatch(bytes32 matchId, address winner) external onlyServer {
        if (matches[matchId].closed) revert MatchAlreadyClosed();
        matches[matchId] = MatchResult({winner: winner, closed: true});
        emit MatchClosed(matchId, winner);
    }

    function isKillRecorded(bytes32 matchId, uint32 killIndex) external view returns (bool) {
        return _recorded[matchId][killIndex >> 8] & (1 << (killIndex & 0xff)) != 0;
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
