// Check the evidence filter with synthetic events only.
// Usage: npm run check:offline
// Process: construct local ABI logs and change one field at a time to reject mismatches.
const { expect } = require("chai");
const { Interface, ZeroAddress } = require("ethers");

describe("Saved KUB evidence", () => {
  let checkProof, arena, shop;
  const token = new Interface(["event Transfer(address indexed from, address indexed to, uint256 value)"]);
  const addr = n => "0x" + n.toString().padStart(40, "0");
  const addresses = { arena: addr(1), skins: addr(2), usdt: addr(3) };
  const buyer = addr(4);
  const hash = "0x" + "11".repeat(32);
  const blockHash = "0x" + "22".repeat(32);
  const tx = { chainId: "0x60", hash, blockHash, to: addresses.arena };
  const receipt = { status: "0x1", transactionHash: hash, blockHash, to: tx.to };

  before(async () => {
    ({ checkProof } = await import("../scripts/check-proof.mjs"));
    const abi = await import("../../shared/src/abi.ts");
    arena = new Interface(abi.arenaAbi);
    shop = new Interface(abi.skinsAbi);
  });

  const log = (address, abi, name, args) => ({
    address, transactionHash: hash, blockHash, ...abi.encodeEventLog(abi.getEvent(name), args),
  });

  it("requires a successful mainnet call to the arena and a matching gameplay log", () => {
    const kill = log(addresses.arena, arena, "Kill", [hash, buyer, ZeroAddress, 1, 1]);
    const verify = (t, r) => checkProof("arena", { ...tx, ...t }, { ...receipt, logs: [kill], ...r }, addresses);
    expect(verify()).to.equal("Kill");
    expect(() => verify({ chainId: 25925 })).to.throw();
    expect(() => verify({}, { status: "0x0" })).to.throw();
    expect(() => verify({}, { transactionHash: blockHash })).to.throw();
    expect(() => verify({}, { blockHash: hash })).to.throw();
    expect(() => verify({ to: buyer }, { to: buyer })).to.throw();
    expect(() => verify({}, { logs: [{ ...kill, removed: true }] })).to.throw();
    expect(() => verify({}, { logs: [log(addresses.arena, arena, "ServerChanged", [buyer])] })).to.throw();
  });

  it("requires the configured token, buyer, amount, mint and sale in one receipt", () => {
    const pay = (from, amount) => log(addresses.usdt, token, "Transfer", [from, addresses.skins, amount]);
    const paid = pay(buyer, 100000);
    const minted = log(addresses.skins, shop, "Transfer", [ZeroAddress, buyer, 7]);
    const sale = log(addresses.skins, shop, "SkinBought", [buyer, 1, 7, 100000]);
    const verify = logs => checkProof("skin", { ...tx, to: addresses.skins },
      { ...receipt, to: addresses.skins, logs }, addresses);
    expect(verify([paid, minted, sale])).to.equal("SkinBought");
    for (const logs of [
      [], [paid], [minted, sale], [paid, sale], [paid, minted],
      [{ ...paid, address: addr(5) }, minted, sale],
      [{ ...paid, transactionHash: blockHash }, minted, sale],
      [pay(addr(5), 100000), minted, sale], [pay(buyer, 1), minted, sale],
      [paid, log(addresses.skins, shop, "Transfer", [ZeroAddress, buyer, 8]), sale],
    ]) expect(() => verify(logs)).to.throw();
  });
});
