require("@nomicfoundation/hardhat-toolbox");
const fs = require("fs");
const path = require("path");

// Keys live in the .env at the root of the repository, which git ignores.
const checkOnly = process.env.KILLPOT_CHECK_ONLY === "1";
const envFile = path.join(__dirname, "..", ".env");
if (!checkOnly && fs.existsSync(envFile)) process.loadEnvFile(envFile);

const accounts = !checkOnly && process.env.SERVER_PRIVATE_KEY ? [process.env.SERVER_PRIVATE_KEY] : [];

module.exports = {
  solidity: {
    version: "0.8.24",
    settings: {
      optimizer: { enabled: true, runs: 200 },
      evmVersion: "istanbul", // KUB Mainnet has no PUSH0, MCOPY or TSTORE. Do not raise it.
    },
  },
  paths: { sources: "./src", tests: "./test", cache: "./cache", artifacts: "./out" },
  networks: {
    hardhat: {
      hardfork: "istanbul",
      chainId: Number(process.env.LOCAL_CHAIN_ID) || 31337,
      ...(checkOnly && { accounts: [] }),
    },
    local: { url: "http://127.0.0.1:8547", chainId: Number(process.env.LOCAL_CHAIN_ID) || 31337, accounts }, // npx hardhat node --port 8547
    kubMainnet: { url: process.env.KUB_RPC_URL || "https://rpc.bitkubchain.io", chainId: 96, accounts },
    kubTestnet: { url: process.env.KUB_TESTNET_RPC_URL || "https://rpc-testnet.bitkubchain.io", chainId: 25925, accounts },
  },
  etherscan: {
    apiKey: { kubMainnet: "no-api-key", kubTestnet: "no-api-key" },
    customChains: [
      { network: "kubMainnet", chainId: 96, urls: { apiURL: "https://www.kubscan.com/api", browserURL: "https://www.kubscan.com" } },
      { network: "kubTestnet", chainId: 25925, urls: { apiURL: "https://testnet.kubscan.com/api", browserURL: "https://testnet.kubscan.com" } },
    ],
  },
  sourcify: { enabled: false },
};
