// Measures the real gas of every deployment and call on a local istanbul chain, with the cost in KUB at 30 gwei.
// Run: npx hardhat run scripts/gas.js
const { ethers } = require("hardhat");

const GAS_PRICE = 30_000_000_000n;
const rows = [];
async function add(label, txPromise) {
  const tx = await txPromise;
  const receipt = await (tx.deploymentTransaction ? tx.deploymentTransaction() : tx).wait();
  rows.push({ what: label, gas: Number(receipt.gasUsed), KUB: ethers.formatEther(receipt.gasUsed * GAS_PRICE) });
  return tx;
}

async function main() {
  const [owner, server, ana, ben] = await ethers.getSigners();
  const id = ethers.id;
  const arena = await add("deploy KillpotArena", ethers.deployContract("KillpotArena", [owner.address, server.address]));
  const usdt = await ethers.deployContract("MockUSDT");
  const skins = await add("deploy KillpotSkins",
    ethers.deployContract("KillpotSkins", [owner.address, await usdt.getAddress(), [1], [100_000n]]));
  await usdt.mint(ana.address, 1_000_000n);

  await add("enter, first time", arena.connect(ana).enter(id("a")));
  await arena.connect(ben).enter(id("b"));
  await add("enter, again", arena.connect(ana).enter(id("c")));
  const kill = (i, k, v) => arena.connect(server).recordKill(id("m"), i, k, v);
  await add("recordKill, first of a match", kill(0, ana.address, ben.address));
  await add("recordKill, two wallets", kill(1, ana.address, ben.address));
  await add("recordKill, wallet kills a bot", kill(2, ana.address, ethers.ZeroAddress));
  await add("recordKill, bot kills a wallet", kill(3, ethers.ZeroAddress, ben.address));
  await add("closeMatch", arena.connect(server).closeMatch(id("m"), ana.address));
  await add("approve USDT", usdt.connect(ana).approve(skins, 100_000n));
  await add("buySkin", skins.connect(ana).buySkin(1));
  console.table(rows);
}

main().catch((e) => { console.error(e); process.exit(1); });
