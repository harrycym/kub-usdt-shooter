// Select missing contracts before a deployment, without reading environment variables or using a provider.
// Usage: require("./deployment-plan").deploymentPlan(options)
// Process: validate the requested scope and saved network, then list the missing contracts in order.
const { getAddress, ZeroAddress } = require("ethers");

function address(value, label) {
  if (!value || getAddress(value) === ZeroAddress) throw new Error(`Missing ${label}`);
  return getAddress(value);
}

function deploymentPlan({ target = "all", chainId, owner, server, usdt, saved }) {
  if (!["arena", "skins", "all"].includes(target)) throw new Error("Unknown deployment target");
  if (saved.chainId !== undefined && saved.chainId !== chainId) throw new Error("Saved network mismatch");
  const contracts = saved.contracts;
  const ownerAddress = address(owner, "owner");
  const serverAddress = address(server, "server");
  if (ownerAddress === serverAddress) throw new Error("Owner and server must differ");

  const steps = [];
  function include(name, expected) {
    const previous = contracts[name];
    if (!previous) {
      steps.push(name);
      return;
    }
    address(previous.address, name);
    for (const [index, value] of expected.entries()) {
      if (address(previous.args?.[index], name) !== value) throw new Error(`Saved ${name} arguments differ`);
    }
  }

  if (target !== "skins") include("KillpotArena", [ownerAddress, serverAddress]);
  if (target !== "arena") {
    let token;
    if (chainId === 96) {
      token = address(usdt, "USDT address");
      if (contracts.MockUSDT) throw new Error("Unexpected mock token on mainnet");
    } else {
      include("MockUSDT", []);
      token = contracts.MockUSDT?.address;
    }
    if (contracts.KillpotSkins || saved.usdt) {
      token = address(token, "original token");
      if (saved.usdt && address(saved.usdt, "saved token") !== token) throw new Error("Saved token mismatch");
    }
    include("KillpotSkins", [ownerAddress, token]);
  }
  return steps;
}

module.exports = { deploymentPlan };
