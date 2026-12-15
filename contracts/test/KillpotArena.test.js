const { expect } = require("chai");
const { ethers } = require("hardhat");

const HOUSE = ethers.ZeroAddress;
const id = (text) => ethers.id(text);

describe("KillpotArena", () => {
  let arena, owner, server, ana, ben, other;
  const MATCH = id("match-1");

  beforeEach(async () => {
    [owner, server, ana, ben, other] = await ethers.getSigners();
    arena = await ethers.deployContract("KillpotArena", [owner.address, server.address]);
  });

  const kill = (index, killer, victim, from = server) =>
    arena.connect(from).recordKill(MATCH, index, killer.address ?? killer, victim.address ?? victim);

  describe("enter", () => {
    it("links the ticket to the wallet and gives 20 chips", async () => {
      await expect(arena.connect(ana).enter(id("t1")))
        .to.emit(arena, "Entered").withArgs(ana.address, id("t1"), 20);
      expect(await arena.playerOfTicket(id("t1"))).to.equal(ana.address);
      expect(await arena.chips(ana.address)).to.equal(20);
    });

    it("rejects a used ticket, whoever sends it, and the empty ticket", async () => {
      await arena.connect(ana).enter(id("t1"));
      await expect(arena.connect(ben).enter(id("t1"))).to.be.revertedWithCustomError(arena, "TicketAlreadyUsed");
      await expect(arena.connect(ana).enter(id("t1"))).to.be.revertedWithCustomError(arena, "TicketAlreadyUsed");
      await expect(arena.connect(ana).enter(ethers.ZeroHash)).to.be.revertedWithCustomError(arena, "InvalidTicket");
    });

    it("tops up to 20, and never takes chips away", async () => {
      await arena.connect(ana).enter(id("t1"));
      await arena.connect(ben).enter(id("t2"));
      await kill(0, ana, ben);
      await arena.connect(ana).enter(id("t3"));
      await arena.connect(ben).enter(id("t4"));
      expect(await arena.chips(ana.address)).to.equal(21);
      expect(await arena.chips(ben.address)).to.equal(20);
    });

    it("works from a smart account such as KUB Wallet", async () => {
      const account = await ethers.deployContract("SmartAccount");
      await account.execute(arena, arena.interface.encodeFunctionData("enter", [id("t1")]));
      expect(await arena.playerOfTicket(id("t1"))).to.equal(await account.getAddress());
    });
  });

  describe("recordKill", () => {
    beforeEach(async () => {
      await arena.connect(ana).enter(id("a"));
      await arena.connect(ben).enter(id("b"));
    });

    it("moves 1 chip from the victim to the killer", async () => {
      await expect(kill(0, ana, ben)).to.emit(arena, "Kill").withArgs(MATCH, ana.address, ben.address, 0, 1);
      expect(await arena.chips(ana.address)).to.equal(21);
      expect(await arena.chips(ben.address)).to.equal(19);
      expect(await arena.isKillRecorded(MATCH, 0)).to.equal(true);
      expect(await arena.isKillRecorded(MATCH, 1)).to.equal(false);
    });

    it("does not count the same kill twice, also past the first 256", async () => {
      for (const index of [0, 255, 256, 4294967295]) {
        await kill(index, ana, ben);
        await expect(kill(index, ana, ben)).to.be.revertedWithCustomError(arena, "KillAlreadyRecorded");
      }
      expect(await arena.chips(ana.address)).to.equal(24);
      expect(await arena.chips(ben.address)).to.equal(16);
    });

    it("keeps the same index of two matches apart", async () => {
      await kill(0, ana, ben);
      await arena.connect(server).recordKill(id("match-2"), 0, ana.address, ben.address);
      expect(await arena.chips(ana.address)).to.equal(22);
    });

    it("treats the zero address as the house", async () => {
      await expect(kill(0, ana, HOUSE)).to.emit(arena, "Kill").withArgs(MATCH, ana.address, HOUSE, 0, 1);
      await expect(kill(1, HOUSE, ben)).to.emit(arena, "Kill").withArgs(MATCH, HOUSE, ben.address, 1, 1);
      expect(await arena.chips(ana.address)).to.equal(21);
      expect(await arena.chips(ben.address)).to.equal(19);
      expect(await arena.chips(HOUSE)).to.equal(0);
    });

    it("records the kill and moves nothing when the victim has no chips", async () => {
      await expect(kill(0, ana, other)).to.emit(arena, "Kill").withArgs(MATCH, ana.address, other.address, 0, 0);
      expect(await arena.chips(ana.address)).to.equal(20);
      expect(await arena.isKillRecorded(MATCH, 0)).to.equal(true);
    });

    it("moves nothing when a player kills themselves", async () => {
      await expect(kill(0, ana, ana)).to.emit(arena, "Kill").withArgs(MATCH, ana.address, ana.address, 0, 0);
      expect(await arena.chips(ana.address)).to.equal(20);
    });

    it("only listens to the server", async () => {
      for (const who of [owner, ana]) {
        await expect(kill(0, ana, ben, who)).to.be.revertedWithCustomError(arena, "OnlyServer");
      }
    });
  });

  describe("closeMatch", () => {
    it("stores the winner and stops the match", async () => {
      await expect(arena.connect(server).closeMatch(MATCH, ana.address))
        .to.emit(arena, "MatchClosed").withArgs(MATCH, ana.address);
      const result = await arena.matches(MATCH);
      expect(result.winner).to.equal(ana.address);
      expect(result.closed).to.equal(true);
      await expect(kill(0, ana, ben)).to.be.revertedWithCustomError(arena, "MatchAlreadyClosed");
      await expect(arena.connect(server).closeMatch(MATCH, ben.address))
        .to.be.revertedWithCustomError(arena, "MatchAlreadyClosed");
    });

    it("can be won by the house, and only the server closes", async () => {
      await expect(arena.connect(ana).closeMatch(MATCH, ana.address)).to.be.revertedWithCustomError(arena, "OnlyServer");
      await arena.connect(server).closeMatch(MATCH, HOUSE);
      expect((await arena.matches(MATCH)).closed).to.equal(true);
    });
  });

  describe("roles", () => {
    it("lets the owner change the server, and the old one stops working", async () => {
      await expect(arena.connect(ana).setServer(other.address))
        .to.be.revertedWithCustomError(arena, "OwnableUnauthorizedAccount");
      await arena.connect(owner).setServer(other.address);
      await expect(kill(0, ana, ben)).to.be.revertedWithCustomError(arena, "OnlyServer");
      await kill(0, ana, ben, other);
    });

    it("keeps the server and the owner in different wallets", async () => {
      await expect(ethers.deployContract("KillpotArena", [owner.address, owner.address]))
        .to.be.revertedWithCustomError(arena, "InvalidServer");
      await expect(arena.setServer(owner.address)).to.be.revertedWithCustomError(arena, "InvalidServer");
      await expect(arena.setServer(HOUSE)).to.be.revertedWithCustomError(arena, "InvalidServer");
      await expect(arena.transferOwnership(server.address)).to.be.revertedWithCustomError(arena, "InvalidServer");
      await arena.transferOwnership(other.address);
      expect(await arena.owner()).to.equal(other.address);
    });

    it("has no way to buy, cash out or send chips", async () => {
      const writes = arena.interface.fragments
        .filter((f) => f.type === "function" && !["view", "pure"].includes(f.stateMutability))
        .map((f) => f.name).sort();
      expect(writes).to.deep.equal(
        ["closeMatch", "enter", "recordKill", "renounceOwnership", "setServer", "transferOwnership"]);
      expect(arena.interface.fragments.some((f) => f.payable)).to.equal(false);
    });
  });
});
