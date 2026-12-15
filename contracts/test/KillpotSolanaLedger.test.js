const { expect } = require("chai");
const { ethers } = require("hardhat");

// Real values from the first devnet duel (15 Dec 2026).
const DUEL = "0x4579b1b816bd45985c94c1d0586672929006caf78f25a06e8bec40e0a1aefe25";
const WINNER = "BqSJcqCrF3UDxw4hXSBy2hZJ1Ef2Q52fc5UN6P7QY1ue";
const SOL_TX = "3fWoLTvRHtCMgLkazEVRWAs24mg9g1cNY9mfP3iovmCezjdrdrrord98a9oCrLsu9a4S7VzXiJx1q8dko4BmpNcM";
const POT = 200_000n; // 0.20 USDT

describe("KillpotSolanaLedger", () => {
  let ledger, owner, server, other;

  beforeEach(async () => {
    [owner, server, other] = await ethers.getSigners();
    ledger = await ethers.deployContract("KillpotSolanaLedger", [owner.address, server.address]);
  });

  it("records a Solana payout once, with everything readable in the event", async () => {
    await expect(ledger.connect(server).record(DUEL, 1, WINNER, POT, SOL_TX, "devnet"))
      .to.emit(ledger, "SolanaDuelRecorded").withArgs(DUEL, 1, WINNER, POT, SOL_TX, "devnet");
    expect(await ledger.recordedAt(DUEL)).to.be.greaterThan(0n);
    await expect(ledger.connect(server).record(DUEL, 1, WINNER, POT, SOL_TX, "devnet"))
      .to.be.revertedWithCustomError(ledger, "AlreadyRecorded");
  });

  it("records a refund with no winner", async () => {
    await expect(ledger.connect(server).record(DUEL, 2, "", POT, SOL_TX, "devnet"))
      .to.emit(ledger, "SolanaDuelRecorded").withArgs(DUEL, 2, "", POT, SOL_TX, "devnet");
  });

  it("only the game server writes", async () => {
    for (const who of [owner, other]) {
      await expect(ledger.connect(who).record(DUEL, 1, WINNER, POT, SOL_TX, "devnet"))
        .to.be.revertedWithCustomError(ledger, "OnlyServer");
    }
  });

  it("rejects records that cannot be right", async () => {
    const s = ledger.connect(server);
    const bad = [
      [ethers.ZeroHash, 1, WINNER, POT, SOL_TX, "devnet"], // no duel id
      [DUEL, 3, WINNER, POT, SOL_TX, "devnet"], // unknown outcome
      [DUEL, 1, "", POT, SOL_TX, "devnet"], // a win needs a winner
      [DUEL, 2, WINNER, POT, SOL_TX, "devnet"], // a refund has no winner
      [DUEL, 0, "short", POT, SOL_TX, "devnet"], // not a Solana address
      [DUEL, 0, WINNER, POT, "abc", "devnet"], // not a Solana signature
      [DUEL, 0, WINNER, POT, SOL_TX + "x".repeat(10), "devnet"],
      [DUEL, 0, WINNER, POT, SOL_TX, ""], // no network
    ];
    for (const args of bad) await expect(s.record(...args)).to.be.revertedWithCustomError(ledger, "InvalidRecord");
  });

  it("the owner swaps the server; the server can never be the owner", async () => {
    await expect(ledger.connect(other).setServer(other.address))
      .to.be.revertedWithCustomError(ledger, "OwnableUnauthorizedAccount");
    await expect(ledger.setServer(owner.address)).to.be.revertedWithCustomError(ledger, "InvalidServer");
    await expect(ledger.setServer(ethers.ZeroAddress)).to.be.revertedWithCustomError(ledger, "InvalidServer");
    await expect(ledger.transferOwnership(server.address)).to.be.revertedWithCustomError(ledger, "InvalidServer");
    await expect(ledger.setServer(other.address)).to.emit(ledger, "ServerChanged").withArgs(other.address);
    await expect(ledger.connect(server).record(DUEL, 1, WINNER, POT, SOL_TX, "devnet"))
      .to.be.revertedWithCustomError(ledger, "OnlyServer");
    await ledger.connect(other).record(DUEL, 1, WINNER, POT, SOL_TX, "devnet");
  });

  it("costs little gas per record", async () => {
    const tx = await ledger.connect(server).record(DUEL, 1, WINNER, POT, SOL_TX, "mainnet");
    const r = await tx.wait();
    console.log("      record gas:", r.gasUsed.toString());
    expect(r.gasUsed).to.be.lessThan(80_000n);
  });
});
