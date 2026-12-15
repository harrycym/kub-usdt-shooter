// Verifies on KUB Scan every contract in contracts/deployments/<network>.json.
// Run: npx hardhat run scripts/verify.js --network kubTestnet
const path = require("path");
const { run, network } = require("hardhat");

async function main() {
  const { contracts } = require(path.join(__dirname, "..", "deployments", `${network.name}.json`));
  for (const [name, { address, args }] of Object.entries(contracts)) {
    try {
      await run("verify:verify", { address, constructorArguments: args });
    } catch (e) {
      if (!/already verified/i.test(e.message)) throw new Error(`${name}: ${e.message}`);
    }
    console.log(`${name} verified at ${address}`);
  }
}

main().catch((e) => { console.error(e.message); process.exit(1); });
