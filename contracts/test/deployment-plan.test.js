// Verify arena and skin selection against synthetic deployment records.
// Usage: npm run check:offline
// Process: plan fresh, partial and repeated runs without accounts, RPC or contracts.
const { expect } = require("chai");
const { ZeroAddress } = require("ethers");
const { deploymentPlan } = require("../scripts/deployment-plan");

const addr = n => "0x" + n.toString().padStart(40, "0");
const owner = addr(1), server = addr(2), usdt = addr(3);
const arena = { address: addr(4), args: [owner, server] };
const shop = { address: addr(5), args: [owner, usdt, [1], ["100000"]] };
const mock = { address: usdt, args: [] };
const plan = (options = {}) => deploymentPlan({ chainId: 96, owner, server, saved: { contracts: {} }, ...options });

describe("Contract selection without deployment", () => {
  it("keeps the arena independent of USDT on either network", () => {
    for (const chainId of [96, 25925]) {
      expect(plan({ target: "arena", chainId })).to.deep.equal(["KillpotArena"]);
      expect(plan({ target: "arena", chainId, usdt: ZeroAddress })).to.deep.equal(["KillpotArena"]);
    }
  });

  it("plans the shop separately and never adds a mock token on mainnet", () => {
    expect(plan({ target: "skins", usdt })).to.deep.equal(["KillpotSkins"]);
    expect(plan({ target: "skins", chainId: 25925 })).to.deep.equal(["MockUSDT", "KillpotSkins"]);
    expect(() => plan({ target: "skins" })).to.throw("USDT");
    expect(() => plan({ usdt: ZeroAddress })).to.throw("USDT");
    expect(() => plan({ usdt, saved: { chainId: 96, contracts: { MockUSDT: mock } } })).to.throw("mock token");
  });

  it("preserves the combined plan by default and validates it before any step", () => {
    expect(plan({ usdt })).to.deep.equal(["KillpotArena", "KillpotSkins"]);
    expect(plan({ chainId: 25925 })).to.deep.equal(["KillpotArena", "MockUSDT", "KillpotSkins"]);
    expect(() => plan()).to.throw("USDT");
    expect(() => plan({ target: "arnea", usdt })).to.throw("target");
  });

  it("can add the shop later without rescheduling the arena", () => {
    const saved = { chainId: 96, contracts: { KillpotArena: arena } };
    expect(plan({ target: "arena", saved })).to.deep.equal([]);
    expect(plan({ target: "skins", saved, usdt })).to.deep.equal(["KillpotSkins"]);
    expect(plan({ saved, usdt })).to.deep.equal(["KillpotSkins"]);
    expect(saved).to.deep.equal({ chainId: 96, contracts: { KillpotArena: arena } });
  });

  it("resumes a testnet plan after the token and accepts a complete record", () => {
    const saved = { chainId: 25925, contracts: { KillpotArena: arena, MockUSDT: mock } };
    expect(plan({ chainId: 25925, saved })).to.deep.equal(["KillpotSkins"]);
    saved.contracts.KillpotSkins = shop;
    expect(plan({ chainId: 25925, saved })).to.deep.equal([]);
    expect(plan({ usdt, saved: { chainId: 96, usdt, contracts: { KillpotArena: arena, KillpotSkins: shop } } }))
      .to.deep.equal([]);
  });

  it("rejects stale records and invalid ownership before scheduling anything", () => {
    const saved = { chainId: 96, contracts: { KillpotArena: arena, KillpotSkins: shop } };
    expect(() => plan({ saved, chainId: 25925 })).to.throw("network");
    expect(() => plan({ saved, server: addr(6), usdt })).to.throw("KillpotArena");
    expect(() => plan({ saved, usdt: addr(7) })).to.throw("KillpotSkins");
    expect(() => plan({ saved: { ...saved, usdt: addr(8) }, usdt })).to.throw("token mismatch");
    expect(() => plan({ target: "arena", owner: server })).to.throw("differ");
    expect(() => plan({ target: "arena", owner: ZeroAddress })).to.throw("owner");
  });
});
