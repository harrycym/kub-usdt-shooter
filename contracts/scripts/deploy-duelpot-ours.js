// One-off mainnet deploy of KillpotDuelPot by the studio's game wallet. Owner = deployer; server = placeholder
// until the team's server wallet is known (then the owner calls setServer). Stake 1 USDT. Appends to deployments/kubMainnet.json.
const fs = require("fs");
const path = require("path");
const { ethers, network } = require("hardhat");
const USDT = "0x21CdC3706B8C7B1836Df0E533Dd884069521350B";
const SERVER = process.env.SERVER_ADDRESS || "0x000000000000000000000000000000000000dEaD";
const STAKE = 1_000_000n;
async function main() {
  if (network.config.chainId !== 96) throw new Error("mainnet only");
  const [d] = await ethers.getSigners();
  const gasPrice = BigInt(await ethers.provider.send("eth_gasPrice", []));
  const file = path.join(__dirname, "..", "deployments", "kubMainnet.json");
  const saved = JSON.parse(fs.readFileSync(file, "utf8"));
  if (saved.contracts.KillpotDuelPot) { console.log("already", saved.contracts.KillpotDuelPot.address); return; }
  const args = [d.address, SERVER, USDT, STAKE];
  const c = await ethers.deployContract("KillpotDuelPot", args, { type: 0, gasPrice });
  const r = await c.deploymentTransaction().wait();
  const address = await c.getAddress();
  saved.contracts.KillpotDuelPot = { address, block: r.blockNumber, tx: r.hash, gasUsed: Number(r.gasUsed), args: args.map(String) };
  fs.writeFileSync(file, JSON.stringify(saved, null, 2) + "\n");
  console.log(`KillpotDuelPot ${address} tx ${r.hash} (${r.gasUsed} gas, ${ethers.formatEther(r.gasUsed * gasPrice)} KUB)`);
  console.log("stake", await c.stakeAmount(), "server", await c.server(), "owner", await c.owner(), "token", await c.token());
}
main().catch((e) => { console.error(e.message); process.exit(1); });
