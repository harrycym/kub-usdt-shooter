const { expect } = require("chai");
const { ethers } = require("hardhat");

const GOLD = 1;
const PRICE = 100_000n; // 0.10 USDT, 6 decimals

describe("KillpotSkins", () => {
  let skins, usdt, owner, ana, ben;

  beforeEach(async () => {
    [owner, ana, ben] = await ethers.getSigners();
    usdt = await ethers.deployContract("MockUSDT");
    skins = await ethers.deployContract("KillpotSkins", [owner.address, await usdt.getAddress(), [GOLD], [PRICE]]);
    await usdt.mint(ana.address, 1_000_000n);
  });

  const approve = (who, amount) => usdt.connect(who).approve(skins, amount);
  const owned = async (who) => (await skins.skinsOf(who.address ?? who)).map(Number);

  it("starts with the prices of the constructor", async () => {
    expect(await skins.priceOf(GOLD)).to.equal(PRICE);
    expect(await usdt.decimals()).to.equal(6);
    await expect(ethers.deployContract("KillpotSkins", [owner.address, await usdt.getAddress(), [1, 2], [PRICE]]))
      .to.be.revertedWithCustomError(skins, "LengthMismatch");
  });

  it("charges USDT and delivers the skin", async () => {
    await approve(ana, PRICE);
    await expect(skins.connect(ana).buySkin(GOLD))
      .to.emit(skins, "SkinBought").withArgs(ana.address, GOLD, 1, PRICE);
    expect(await usdt.balanceOf(ana.address)).to.equal(900_000n);
    expect(await usdt.balanceOf(skins)).to.equal(PRICE);
    expect(await usdt.allowance(ana.address, skins)).to.equal(0);
    expect(await skins.ownerOf(1)).to.equal(ana.address);
    expect(await owned(ana)).to.deep.equal([GOLD]);
    expect(await owned(ben)).to.deep.equal([]);
  });

  it("delivers nothing without allowance or balance", async () => {
    await expect(skins.connect(ana).buySkin(GOLD)).to.be.reverted;
    await approve(ana, PRICE - 1n);
    await expect(skins.connect(ana).buySkin(GOLD)).to.be.reverted;
    await approve(ben, PRICE);
    await expect(skins.connect(ben).buySkin(GOLD)).to.be.reverted;
    expect(await skins.totalMinted()).to.equal(0);
    expect(await usdt.balanceOf(skins)).to.equal(0);
  });

  it("does not charge twice for a skin the player already has", async () => {
    await approve(ana, PRICE);
    await skins.connect(ana).buySkin(GOLD);
    await approve(ana, PRICE);
    await expect(skins.connect(ana).buySkin(GOLD)).to.be.revertedWithCustomError(skins, "AlreadyOwned");
    expect(await usdt.balanceOf(ana.address)).to.equal(900_000n);
  });

  it("does not sell unknown or retired skins", async () => {
    await approve(ana, PRICE);
    await expect(skins.connect(ana).buySkin(99)).to.be.revertedWithCustomError(skins, "NotForSale");
    await skins.setPrice(GOLD, 0);
    await expect(skins.connect(ana).buySkin(GOLD)).to.be.revertedWithCustomError(skins, "NotForSale");
  });

  it("delivers to a smart account with no receiver hook", async () => {
    const account = await ethers.deployContract("SmartAccount");
    const address = await account.getAddress();
    await usdt.mint(address, PRICE);
    await account.execute(usdt, usdt.interface.encodeFunctionData("approve", [await skins.getAddress(), PRICE]));
    await account.execute(skins, skins.interface.encodeFunctionData("buySkin", [GOLD]));
    expect(await skins.ownerOf(1)).to.equal(address);
    expect(await owned(address)).to.deep.equal([GOLD]);
  });

  it("follows the skin when it changes hands", async () => {
    await approve(ana, PRICE);
    await skins.connect(ana).buySkin(GOLD);
    await skins.connect(ana).transferFrom(ana.address, ben.address, 1);
    expect(await owned(ana)).to.deep.equal([]);
    expect(await owned(ben)).to.deep.equal([GOLD]);
  });

  it("lets only the owner set prices and withdraw the USDT", async () => {
    await expect(skins.connect(ana).setPrice(GOLD, 1)).to.be.revertedWithCustomError(skins, "OwnableUnauthorizedAccount");
    await expect(skins.connect(ana).withdrawUsdt(ana.address)).to.be.revertedWithCustomError(skins, "OwnableUnauthorizedAccount");
    await skins.setPrice(2, 250_000n);
    await skins.setPrice(2, 300_000n);
    expect(await skins.priceOf(2)).to.equal(300_000n);
    await approve(ana, 300_000n);
    await skins.connect(ana).buySkin(2);
    expect(await owned(ana)).to.deep.equal([2]);
    await expect(skins.withdrawUsdt(ben.address)).to.emit(skins, "UsdtWithdrawn").withArgs(ben.address, 300_000n);
    expect(await usdt.balanceOf(ben.address)).to.equal(300_000n);
  });

  it("serves one metadata file per skin", async () => {
    await approve(ana, PRICE);
    await skins.connect(ana).buySkin(GOLD);
    expect(await skins.tokenURI(1)).to.equal("");
    await expect(skins.connect(ana).setBaseURI("x")).to.be.revertedWithCustomError(skins, "OwnableUnauthorizedAccount");
    await skins.setBaseURI("https://example.com/skins/");
    expect(await skins.tokenURI(1)).to.equal("https://example.com/skins/1.json");
    await expect(skins.tokenURI(2)).to.be.revertedWithCustomError(skins, "ERC721NonexistentToken");
  });
});
