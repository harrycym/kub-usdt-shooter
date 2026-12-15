// Deploys the contracts and writes their addresses to contracts/deployments/<network>.json.
// Run: npm run deploy:testnet. On mainnet it spends real KUB, so it also needs CONFIRM_MAINNET=yes.
// Process: KILLPOT_DEPLOY_TARGET selects arena, skins or all. Only skins need a token.
const fs = require("fs");
const path = require("path");
const { ethers, network } = require("hardhat");
const { deploymentPlan } = require("./deployment-plan");

const FIRST_SKINS = { ids: [1], prices: [100_000n] }; // 1 = gold, 0.10 USDT with 6 decimals

async function main() {
  const mainnet = network.config.chainId === 96;
  if (mainnet && process.env.CONFIRM_MAINNET !== "yes") throw new Error("Mainnet spends real KUB. Set CONFIRM_MAINNET=yes");

  const [deployer] = await ethers.getSigners();
  if (!deployer) throw new Error("SERVER_PRIVATE_KEY is missing in .env");
  const ownerAddress = process.env.OWNER_ADDRESS || (!mainnet && process.env.TESTNET_OWNER_ADDRESS);
  const file = path.join(__dirname, "..", "deployments", `${network.name}.json`);
  const saved = fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, "utf8")) : { contracts: {} };
  const steps = deploymentPlan({
    target: process.env.KILLPOT_DEPLOY_TARGET, chainId: network.config.chainId,
    owner: ownerAddress, server: deployer.address, usdt: process.env.USDT_ADDRESS, saved,
  });
  if (!steps.length) {
    console.log("All selected contracts are already recorded.");
    return;
  }

  const gasPrice = BigInt(await ethers.provider.send("eth_gasPrice", []));
  const before = await ethers.provider.getBalance(deployer.address);
  console.log(`${network.name}: deployer ${deployer.address}, ${ethers.formatEther(before)} KUB, gas price ${gasPrice}`);

  const save = () => {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, JSON.stringify(saved, null, 2) + "\n");
  };
  saved.chainId = network.config.chainId;

  // Persist every confirmed step so a second run can resume from the saved plan.
  async function deploy(name, args) {
    const contract = await ethers.deployContract(name, args, { type: 0, gasPrice });
    const receipt = await contract.deploymentTransaction().wait();
    const address = await contract.getAddress();
    saved.contracts[name] = {
      address, block: receipt.blockNumber, tx: receipt.hash, gasUsed: Number(receipt.gasUsed),
      args: JSON.parse(JSON.stringify(args, (_, v) => (typeof v === "bigint" ? v.toString() : v))),
    };
    if (name === "KillpotSkins") saved.usdt = args[1];
    save();
    console.log(`${name} ${address} (${receipt.gasUsed} gas, ${ethers.formatEther(receipt.gasUsed * gasPrice)} KUB)`);
  }

  if (steps.includes("KillpotArena")) await deploy("KillpotArena", [ownerAddress, deployer.address]);
  if (steps.includes("MockUSDT")) await deploy("MockUSDT", []);
  if (steps.includes("KillpotSkins")) {
    const usdt = mainnet ? process.env.USDT_ADDRESS : saved.contracts.MockUSDT.address;
    await deploy("KillpotSkins", [ownerAddress, usdt, FIRST_SKINS.ids, FIRST_SKINS.prices]);
  }

  const after = await ethers.provider.getBalance(deployer.address);
  console.log(`Spent ${ethers.formatEther(before - after)} KUB, ${ethers.formatEther(after)} KUB left`);
}

main().catch((e) => { console.error(e.message); process.exit(1); });
