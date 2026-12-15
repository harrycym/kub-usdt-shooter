// Gives the testnet player some tKUB and fake USDT, so the purchase can be tested. Testnet only.
// Run: npm run fund:testnet, after deploy:testnet.
// How: reads TESTNET_PLAYER_PRIVATE_KEY from .env only to know its address. The server wallet pays.
const fs = require("fs");
const path = require("path");
const { ethers, network } = require("hardhat");

const TKUB = ethers.parseEther("0.1");
const USDT = 1_000_000n; // 1 fake USDT, with 6 decimals

async function main() {
  if (network.config.chainId === 96) throw new Error("Testnet only. This script never runs on mainnet");
  if (!process.env.TESTNET_PLAYER_PRIVATE_KEY) throw new Error("TESTNET_PLAYER_PRIVATE_KEY is missing in .env");
  const player = new ethers.Wallet(process.env.TESTNET_PLAYER_PRIVATE_KEY).address;
  const [server] = await ethers.getSigners();
  const file = path.join(__dirname, "..", "deployments", `${network.name}.json`);
  const usdt = await ethers.getContractAt("MockUSDT", JSON.parse(fs.readFileSync(file, "utf8")).usdt);
  const gasPrice = BigInt(await ethers.provider.send("eth_gasPrice", []));

  if ((await ethers.provider.getBalance(player)) < TKUB / 2n) {
    await (await server.sendTransaction({ to: player, value: TKUB, type: 0, gasPrice })).wait();
  }
  if ((await usdt.balanceOf(player)) < USDT / 2n) {
    await (await usdt.mint(player, USDT, { type: 0, gasPrice })).wait();
  }
  console.log(`${player}: ${ethers.formatEther(await ethers.provider.getBalance(player))} tKUB, ${ethers.formatUnits(await usdt.balanceOf(player), 6)} fake USDT`);
}

main().catch((e) => { console.error(e.message); process.exit(1); });
