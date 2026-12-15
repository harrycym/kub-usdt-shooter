const { expect } = require("chai");
const { ethers, network } = require("hardhat");

const STAKE = 1_000_000n; // 1 USDT, 6 decimals
const ID = ethers.id("duel-1");

describe("KillpotDuelPot", () => {
  let pot, usdt, owner, server, ana, ben, cat;

  beforeEach(async () => {
    [owner, server, ana, ben, cat] = await ethers.getSigners();
    usdt = await ethers.deployContract("MockUSDT");
    pot = await ethers.deployContract("KillpotDuelPot", [owner.address, server.address, await usdt.getAddress(), STAKE]);
    for (const p of [ana, ben, cat]) {
      await usdt.mint(p.address, 10n * STAKE);
      await usdt.connect(p).approve(pot, 10n * STAKE);
    }
  });

  const bal = (who) => usdt.balanceOf(who.address ?? who);
  const both = async () => {
    await pot.connect(ana).join(ID);
    await pot.connect(ben).join(ID);
  };

  it("takes one stake from each player and locks the duel", async () => {
    await expect(pot.connect(ana).join(ID)).to.emit(pot, "Joined").withArgs(ID, ana.address, 0, STAKE);
    await expect(pot.connect(ana).join(ID)).to.be.revertedWithCustomError(pot, "AlreadyJoined");
    await expect(pot.connect(ben).join(ID)).to.emit(pot, "Joined").withArgs(ID, ben.address, 1, STAKE);
    await expect(pot.connect(cat).join(ID)).to.be.revertedWithCustomError(pot, "DuelFull");
    expect(await bal(pot)).to.equal(2n * STAKE);
    const d = await pot.duels(ID);
    expect(d.playerA).to.equal(ana.address);
    expect(d.playerB).to.equal(ben.address);
    expect(d.status).to.equal(2); // Locked
  });

  it("pays the whole pot to the winner, once", async () => {
    await both();
    await expect(pot.connect(server).settle(ID, ben.address)).to.emit(pot, "Paid").withArgs(ID, ben.address, 2n * STAKE);
    expect(await bal(ben)).to.equal(11n * STAKE);
    expect(await bal(ana)).to.equal(9n * STAKE);
    expect(await bal(pot)).to.equal(0n);
    await expect(pot.connect(server).settle(ID, ben.address)).to.be.revertedWithCustomError(pot, "NotLocked");
    await expect(pot.connect(server).refund(ID)).to.be.revertedWithCustomError(pot, "InvalidDuel");
  });

  it("only the server settles, and only to one of the two players", async () => {
    await both();
    await expect(pot.connect(ana).settle(ID, ana.address)).to.be.revertedWithCustomError(pot, "OnlyServer");
    await expect(pot.connect(owner).settle(ID, ana.address)).to.be.revertedWithCustomError(pot, "OnlyServer");
    await expect(pot.connect(server).settle(ID, cat.address)).to.be.revertedWithCustomError(pot, "NotAPlayer");
    await expect(pot.connect(server).settle(ID, server.address)).to.be.revertedWithCustomError(pot, "NotAPlayer");
  });

  it("cannot settle a duel with one player", async () => {
    await pot.connect(ana).join(ID);
    await expect(pot.connect(server).settle(ID, ana.address)).to.be.revertedWithCustomError(pot, "NotLocked");
  });

  it("a draw refunds both stakes", async () => {
    await both();
    await expect(pot.connect(server).settle(ID, ethers.ZeroAddress)).to.emit(pot, "Refunded").withArgs(ID, ana.address, ben.address, STAKE);
    expect(await bal(ana)).to.equal(10n * STAKE);
    expect(await bal(ben)).to.equal(10n * STAKE);
    expect(await bal(pot)).to.equal(0n);
  });

  it("the server can cancel at once; anyone else only after the timeout", async () => {
    await pot.connect(ana).join(ID);
    await expect(pot.connect(cat).refund(ID)).to.be.revertedWithCustomError(pot, "TooEarly");
    await expect(pot.connect(server).refund(ID)).to.emit(pot, "Refunded").withArgs(ID, ana.address, ethers.ZeroAddress, STAKE);
    expect(await bal(ana)).to.equal(10n * STAKE);
    await expect(pot.connect(ben).join(ID)).to.be.revertedWithCustomError(pot, "DuelFull");

    const id2 = ethers.id("duel-2");
    await pot.connect(ana).join(id2);
    await pot.connect(ben).join(id2);
    await network.provider.send("evm_increaseTime", [30 * 60]);
    await network.provider.send("evm_mine");
    await pot.connect(cat).refund(id2);
    expect(await bal(ana)).to.equal(10n * STAKE);
    expect(await bal(ben)).to.equal(10n * STAKE);
    await expect(pot.connect(server).settle(id2, ana.address)).to.be.revertedWithCustomError(pot, "NotLocked");
  });

  it("a new stake applies to new duels only, within the cap", async () => {
    await pot.connect(ana).join(ID);
    await pot.connect(owner).setStake(STAKE / 10n);
    await pot.connect(ben).join(ID);
    expect(await bal(ben)).to.equal(9n * STAKE); // paid the duel's original stake
    await expect(pot.connect(owner).setStake(0)).to.be.revertedWithCustomError(pot, "InvalidStake");
    await expect(pot.connect(owner).setStake(100_000_001n)).to.be.revertedWithCustomError(pot, "InvalidStake");
    await expect(pot.connect(ana).setStake(1)).to.be.revertedWithCustomError(pot, "OwnableUnauthorizedAccount");
  });

  it("keeps the owner and server apart", async () => {
    await expect(pot.connect(owner).setServer(owner.address)).to.be.revertedWithCustomError(pot, "InvalidServer");
    await expect(pot.connect(owner).setServer(ethers.ZeroAddress)).to.be.revertedWithCustomError(pot, "InvalidServer");
    await expect(pot.connect(owner).transferOwnership(server.address)).to.be.revertedWithCustomError(pot, "InvalidServer");
    await pot.connect(owner).setServer(cat.address);
    expect(await pot.server()).to.equal(cat.address);
    await expect(pot.connect(server).refund(ID)).to.be.revertedWithCustomError(pot, "InvalidDuel");
  });

  it("rejects the zero duel id and a join without allowance", async () => {
    await expect(pot.connect(ana).join(ethers.ZeroHash)).to.be.revertedWithCustomError(pot, "InvalidDuel");
    await usdt.connect(cat).approve(pot, 0);
    await expect(pot.connect(cat).join(ID)).to.be.reverted;
    expect((await pot.duels(ID)).status).to.equal(0);
  });
});
