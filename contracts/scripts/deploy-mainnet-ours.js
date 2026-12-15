// One-off mainnet deploy by the studio's game wallet. Owner = the deployer, so it can call
// setServer(<team server wallet>) itself later. Server starts as a placeholder until that address arrives.
// Then one real game transaction: enter(ticket) on the arena. Writes deployments/kubMainnet.json.
const fs = require("fs");
const path = require("path");
const { ethers, network } = require("hardhat");

const USDT = "0x21CdC3706B8C7B1836Df0E533Dd884069521350B";
const SERVER = process.env.SERVER_ADDRESS || "0x000000000000000000000000000000000000dEaD";

async function main() {
  if (network.config.chainId !== 96) throw new Error("mainnet only");
  const [d] = await ethers.getSigners();
  const gasPrice = BigInt(await ethers.provider.send("eth_gasPrice", []));
  const before = await ethers.provider.getBalance(d.address);
  console.log(`deployer ${d.address} ${ethers.formatEther(before)} KUB, gas ${gasPrice}`);
  const file = path.join(__dirname, "..", "deployments", "kubMainnet.json");
  const saved = fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, "utf8")) : { chainId: 96, contracts: {} };
  const save = () => { fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file, JSON.stringify(saved, null, 2) + "\n"); };

  async function deploy(name, args) {
    if (saved.contracts[name]) { console.log(`${name} already at ${saved.contracts[name].address}`); return saved.contracts[name].address; }
    const c = await ethers.deployContract(name, args, { type: 0, gasPrice });
    const r = await c.deploymentTransaction().wait();
    const address = await c.getAddress();
    saved.contracts[name] = { address, block: r.blockNumber, tx: r.hash, gasUsed: Number(r.gasUsed),
      args: JSON.parse(JSON.stringify(args, (_, v) => (typeof v === "bigint" ? v.toString() : v))) };
    if (name === "KillpotSkins") saved.usdt = USDT;
    save();
    console.log(`${name} ${address} tx ${r.hash} (${r.gasUsed} gas)`);
    return address;
  }

  const arenaAddr = await deploy("KillpotArena", [d.address, SERVER]);
  await deploy("KillpotSkins", [d.address, USDT, [1], [100_000n]]);

  if (!saved.firstGameTx) {
    const arena = await ethers.getContractAt("KillpotArena", arenaAddr);
    const ticket = ethers.keccak256(ethers.toUtf8Bytes(`killpot-first-mainnet-entry-${Date.now()}`));
    const tx = await arena.enter(ticket, { type: 0, gasPrice });
    const r = await tx.wait();
    saved.firstGameTx = { method: "enter", ticket, tx: r.hash, block: r.blockNumber, gasUsed: Number(r.gasUsed) };
    save();
    console.log(`enter(${ticket}) tx ${r.hash} status ${r.status}; chips now ${await arena.chips(d.address)}`);
  }
  const after = await ethers.provider.getBalance(d.address);
  console.log(`Spent ${ethers.formatEther(before - after)} KUB, ${ethers.formatEther(after)} KUB left`);
}
main().catch((e) => { console.error(e.message); process.exit(1); });
