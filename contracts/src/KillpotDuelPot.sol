// SPDX-License-Identifier: MIT
pragma solidity 0.8.24;

import {Ownable} from "@openzeppelin/contracts/access/Ownable.sol";
import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {SafeERC20} from "@openzeppelin/contracts/token/ERC20/utils/SafeERC20.sol";
import {ReentrancyGuard} from "@openzeppelin/contracts/utils/ReentrancyGuard.sol";

/// @title Killpot duel pot: two players stake the same USDT amount, the winner takes both stakes.
/// @notice The server can only pay one of the two players or refund both. It can never send the pot anywhere else.
/// If the server never settles, anyone can refund both players after TIMEOUT.
contract KillpotDuelPot is Ownable, ReentrancyGuard {
    using SafeERC20 for IERC20;

    /// @notice A duel that is not settled within this time can be refunded by anyone.
    uint256 public constant TIMEOUT = 30 minutes;
    /// @notice Upper limit on the stake per player, so a mistake can never put much at risk (100 USDT, 6 decimals).
    uint256 public constant MAX_STAKE = 100_000_000;

    enum Status {
        None,
        Open, // one player in
        Locked, // both players in, waiting for the result
        Paid,
        Refunded
    }

    struct Duel {
        address playerA;
        address playerB;
        uint128 stake;
        uint64 openedAt;
        Status status;
    }

    IERC20 public immutable token;
    /// @notice The game server: the only wallet that reports results.
    address public server;
    /// @notice Stake per player for new duels, in the token's smallest unit (1 USDT = 1_000_000).
    uint256 public stakeAmount;

    mapping(bytes32 duelId => Duel) public duels;

    event Joined(bytes32 indexed duelId, address indexed player, uint8 seat, uint256 stake);
    event Paid(bytes32 indexed duelId, address indexed winner, uint256 pot);
    event Refunded(bytes32 indexed duelId, address indexed playerA, address indexed playerB, uint256 stake);
    event ServerChanged(address indexed server);
    event StakeChanged(uint256 stake);

    error OnlyServer();
    error InvalidServer();
    error InvalidStake();
    error InvalidDuel();
    error DuelFull();
    error AlreadyJoined();
    error NotLocked();
    error NotAPlayer();
    error TooEarly();

    modifier onlyServer() {
        if (msg.sender != server) revert OnlyServer();
        _;
    }

    constructor(address owner_, address server_, IERC20 token_, uint256 stake_) Ownable(owner_) {
        token = token_;
        _setServer(server_);
        _setStake(stake_);
    }

    /// @notice Puts the caller's stake into the duel. Approve the token for stakeAmount first.
    /// The first wallet takes seat A (and fixes the stake for this duel), the second takes seat B.
    function join(bytes32 duelId) external nonReentrant {
        if (duelId == bytes32(0)) revert InvalidDuel();
        Duel storage d = duels[duelId];
        uint256 stake;
        if (d.status == Status.None) {
            stake = stakeAmount;
            d.playerA = msg.sender;
            d.stake = uint128(stake);
            d.openedAt = uint64(block.timestamp);
            d.status = Status.Open;
            emit Joined(duelId, msg.sender, 0, stake);
        } else if (d.status == Status.Open) {
            if (d.playerA == msg.sender) revert AlreadyJoined();
            stake = d.stake;
            d.playerB = msg.sender;
            d.status = Status.Locked;
            emit Joined(duelId, msg.sender, 1, stake);
        } else {
            revert DuelFull();
        }
        token.safeTransferFrom(msg.sender, address(this), stake);
    }

    /// @notice Pays both stakes to the winner. A zero winner means a draw: both players get their stake back.
    function settle(bytes32 duelId, address winner) external onlyServer nonReentrant {
        Duel storage d = duels[duelId];
        if (d.status != Status.Locked) revert NotLocked();
        if (winner == address(0)) {
            _refund(duelId, d);
            return;
        }
        if (winner != d.playerA && winner != d.playerB) revert NotAPlayer();
        d.status = Status.Paid;
        uint256 pot = uint256(d.stake) * 2;
        emit Paid(duelId, winner, pot);
        token.safeTransfer(winner, pot);
    }

    /// @notice Gives every stake in an unfinished duel back. The server can do it at any time
    /// (opponent never came, match abandoned); anyone can do it once TIMEOUT has passed.
    function refund(bytes32 duelId) external nonReentrant {
        Duel storage d = duels[duelId];
        if (d.status != Status.Open && d.status != Status.Locked) revert InvalidDuel();
        if (msg.sender != server && block.timestamp < uint256(d.openedAt) + TIMEOUT) revert TooEarly();
        _refund(duelId, d);
    }

    function setServer(address server_) external onlyOwner {
        _setServer(server_);
    }

    /// @notice Changes the stake for new duels only. Duels already open keep their stake.
    function setStake(uint256 stake_) external onlyOwner {
        _setStake(stake_);
    }

    function _refund(bytes32 duelId, Duel storage d) private {
        d.status = Status.Refunded;
        uint256 stake = d.stake;
        address a = d.playerA;
        address b = d.playerB;
        emit Refunded(duelId, a, b, stake);
        token.safeTransfer(a, stake);
        if (b != address(0)) token.safeTransfer(b, stake);
    }

    function _setStake(uint256 stake_) private {
        if (stake_ == 0 || stake_ > MAX_STAKE) revert InvalidStake();
        stakeAmount = stake_;
        emit StakeChanged(stake_);
    }

    /// @dev The server key sits on a hosting provider, so it must never be the owner's.
    function _setServer(address server_) private {
        if (server_ == address(0) || server_ == owner()) revert InvalidServer();
        server = server_;
        emit ServerChanged(server_);
    }

    function _transferOwnership(address newOwner) internal override {
        if (newOwner != address(0) && newOwner == server) revert InvalidServer();
        super._transferOwnership(newOwner);
    }
}
