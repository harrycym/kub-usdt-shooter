// Deploys the contracts and writes their addresses to contracts/deployments/<network>.json.
// Run: npm run deploy:testnet. On mainnet it spends real KUB, so it also needs CONFIRM_MAINNET=yes.
// How: reads OWNER_ADDRESS and USDT_ADDRESS from .env. On testnet it deploys a fake USDT when there is none.
const fs = require("fs");
const path = require("path");
const { ethers, network } = require("hardhat");

const FIRST_SKINS = { ids: [1], prices: [100_000n] }; // 1 = gold, 0.10 USDT with 6 decimals

async function main() {
  const mainnet = network.config.chainId === 96;
  if (mainnet && process.env.CONFIRM_MAINNET !== "yes") throw new Error("Mainnet spends real KUB. Set CONFIRM_MAINNET=yes");

  const [deployer] = await ethers.getSigners();
  if (!deployer) throw new Error("SERVER_PRIVATE_KEY is missing in .env");
  const ownerAddress = process.env.OWNER_ADDRESS || (!mainnet && process.env.TESTNET_OWNER_ADDRESS);
  if (!ethers.isAddress(ownerAddress)) throw new Error("OWNER_ADDRESS is missing in .env");
  if (mainnet && !ethers.isAddress(process.env.USDT_ADDRESS)) throw new Error("USDT_ADDRESS is missing in .env");

  const gasPrice = BigInt(await ethers.provider.send("eth_gasPrice", []));
  const before = await ethers.provider.getBalance(deployer.address);
  console.log(`${network.name}: deployer ${deployer.address}, ${ethers.formatEther(before)} KUB, gas price ${gasPrice}`);

  const file = path.join(__dirname, "..", "deployments", `${network.name}.json`);
  const saved = fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, "utf8")) : { contracts: {} };
  const save = () => {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, JSON.stringify(saved, null, 2) + "\n");
  };
  saved.chainId = network.config.chainId;

  // A contract already in the file is not deployed again, so a run that stops halfway can be repeated.
  async function deploy(name, args) {
    if (saved.contracts[name]) return saved.contracts[name].address;
    const contract = await ethers.deployContract(name, args, { type: 0, gasPrice });
    const receipt = await contract.deploymentTransaction().wait();
    const address = await contract.getAddress();
    saved.contracts[name] = {
      address, block: receipt.blockNumber, tx: receipt.hash, gasUsed: Number(receipt.gasUsed),
      args: JSON.parse(JSON.stringify(args, (_, v) => (typeof v === "bigint" ? v.toString() : v))),
    };
    save();
    console.log(`${name} ${address} (${receipt.gasUsed} gas, ${ethers.formatEther(receipt.gasUsed * gasPrice)} KUB)`);
    return address;
  }

  await deploy("KillpotArena", [ownerAddress, deployer.address]);
  const usdt = mainnet ? process.env.USDT_ADDRESS : await deploy("MockUSDT", []);
  await deploy("KillpotSkins", [ownerAddress, usdt, FIRST_SKINS.ids, FIRST_SKINS.prices]);
  saved.usdt = usdt;
  save();

  const after = await ethers.provider.getBalance(deployer.address);
  console.log(`Spent ${ethers.formatEther(before - after)} KUB, ${ethers.formatEther(after)} KUB left`);
}

main().catch((e) => { console.error(e.message); process.exit(1); });
