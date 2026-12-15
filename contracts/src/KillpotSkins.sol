// SPDX-License-Identifier: MIT
pragma solidity 0.8.24;

import {Ownable} from "@openzeppelin/contracts/access/Ownable.sol";
import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {SafeERC20} from "@openzeppelin/contracts/token/ERC20/utils/SafeERC20.sol";
import {ERC721} from "@openzeppelin/contracts/token/ERC721/ERC721.sol";
import {Strings} from "@openzeppelin/contracts/utils/Strings.sol";

/// @title Killpot skins: NFTs bought with USDT. They only change how a player looks.
contract KillpotSkins is ERC721, Ownable {
    using SafeERC20 for IERC20;

    IERC20 public immutable usdt;

    /// @notice Price in the smallest USDT unit. Zero means not for sale.
    mapping(uint256 skinId => uint256) public priceOf;
    /// @notice Which skin each token is.
    mapping(uint256 tokenId => uint256) public skinOfToken;
    /// @notice How many tokens of a skin a wallet holds. It follows the token when it changes hands.
    mapping(address player => mapping(uint256 skinId => uint256)) public skinBalance;

    uint256 public totalMinted;
    string public baseURI;

    uint256[] private _skinIds;
    mapping(uint256 skinId => bool) private _listed;

    event PriceSet(uint256 indexed skinId, uint256 price);
    event SkinBought(address indexed player, uint256 indexed skinId, uint256 indexed tokenId, uint256 price);
    event UsdtWithdrawn(address indexed to, uint256 amount);

    error NotForSale();
    error AlreadyOwned();
    error LengthMismatch();

    constructor(address owner_, IERC20 usdt_, uint256[] memory skinIds, uint256[] memory prices)
        ERC721("Killpot Skins", "KPSKIN")
        Ownable(owner_)
    {
        if (skinIds.length != prices.length) revert LengthMismatch();
        usdt = usdt_;
        for (uint256 i; i < skinIds.length; ++i) {
            _setPrice(skinIds[i], prices[i]);
        }
    }

    /// @notice Charges the price in USDT and delivers the skin. The caller approves the exact price first.
    function buySkin(uint256 skinId) external returns (uint256 tokenId) {
        uint256 price = priceOf[skinId];
        if (price == 0) revert NotForSale();
        if (skinBalance[msg.sender][skinId] != 0) revert AlreadyOwned();

        tokenId = ++totalMinted;
        skinOfToken[tokenId] = skinId;
        usdt.safeTransferFrom(msg.sender, address(this), price);
        // Not _safeMint: KUB Wallet accounts are contracts and may not implement the receiver hook.
        _mint(msg.sender, tokenId);
        emit SkinBought(msg.sender, skinId, tokenId, price);
    }

    /// @notice The skins a wallet can wear right now.
    function skinsOf(address player) external view returns (uint256[] memory owned) {
        uint256 total = _skinIds.length;
        owned = new uint256[](total);
        uint256 count;
        for (uint256 i; i < total; ++i) {
            if (skinBalance[player][_skinIds[i]] != 0) owned[count++] = _skinIds[i];
        }
        assembly {
            mstore(owned, count)
        }
    }

    function setPrice(uint256 skinId, uint256 price) external onlyOwner {
        _setPrice(skinId, price);
    }

    function setBaseURI(string calldata baseURI_) external onlyOwner {
        baseURI = baseURI_;
    }

    function withdrawUsdt(address to) external onlyOwner {
        uint256 amount = usdt.balanceOf(address(this));
        usdt.safeTransfer(to, amount);
        emit UsdtWithdrawn(to, amount);
    }

    /// @dev Every token of a skin shares one metadata file.
    function tokenURI(uint256 tokenId) public view override returns (string memory) {
        _requireOwned(tokenId);
        if (bytes(baseURI).length == 0) return "";
        return string.concat(baseURI, Strings.toString(skinOfToken[tokenId]), ".json");
    }

    function _setPrice(uint256 skinId, uint256 price) private {
        if (!_listed[skinId]) {
            _listed[skinId] = true;
            _skinIds.push(skinId);
        }
        priceOf[skinId] = price;
        emit PriceSet(skinId, price);
    }

    function _update(address to, uint256 tokenId, address auth) internal override returns (address from) {
        from = super._update(to, tokenId, auth);
        uint256 skinId = skinOfToken[tokenId];
        if (from != address(0)) skinBalance[from][skinId] -= 1;
        if (to != address(0)) skinBalance[to][skinId] += 1;
    }
}
