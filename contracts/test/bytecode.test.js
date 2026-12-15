// Check KUB compatibility and the game's ABI without deploying any contracts.
// Usage: npm run check:offline
// Process: compile locally and inspect the network settings, code and published interfaces.
const { expect } = require("chai");
const { artifacts, config } = require("hardhat");

// Opcodes KUB Mainnet does not have. Testnet accepts them, so only this test catches them in time.
const FORBIDDEN = {
  0x48: "BASEFEE", 0x49: "BLOBHASH", 0x4a: "BLOBBASEFEE",
  0x5c: "TLOAD", 0x5d: "TSTORE", 0x5e: "MCOPY", 0x5f: "PUSH0",
};

/** Walks the code one instruction at a time, skipping PUSH data and the metadata at the end. */
function forbiddenOpcodes(hex) {
  const code = Buffer.from(hex.replace(/^0x/, ""), "hex");
  const metadata = code.length > 2 ? code.readUInt16BE(code.length - 2) + 2 : 0;
  const end = metadata < code.length ? code.length - metadata : code.length;
  const found = [];
  for (let i = 0; i < end; i++) {
    const op = code[i];
    if (FORBIDDEN[op]) found.push(`${FORBIDDEN[op]} at ${i}`);
    if (op >= 0x60 && op <= 0x7f) i += op - 0x5f;
  }
  return found;
}

describe("Bytecode for KUB Mainnet", () => {
  it("is compiled for istanbul with Solidity 0.8.24", () => {
    const [compiler] = config.solidity.compilers;
    expect(compiler.version).to.equal("0.8.24");
    expect(compiler.settings.evmVersion).to.equal("istanbul");
  });

  it("the check itself finds a forbidden opcode, and ignores PUSH data", () => {
    expect(forbiddenOpcodes("0x5f5ffd0000")).to.have.length(2);
    expect(forbiddenOpcodes("0x605f605e5050000000")).to.have.length(0);
  });

  it("uses the KUB chain IDs and the Istanbul-compatible dependency versions", () => {
    expect(config.networks.kubMainnet.chainId).to.equal(96);
    expect(config.networks.kubTestnet.chainId).to.equal(25925);
    expect(require("hardhat/package.json").version).to.match(/^2\./);
    expect(require("@openzeppelin/contracts/package.json").version).to.equal("5.0.2");
  });

  if (process.env.KILLPOT_CHECK_ONLY === "1") {
    it("has no local or KUB signers configured", () => {
      for (const network of ["hardhat", "local", "kubTestnet", "kubMainnet"]) {
        expect(config.networks[network].accounts).to.deep.equal([]);
      }
    });
  }

  for (const [name, key] of [["KillpotArena", "arenaAbi"], ["KillpotSkins", "skinsAbi"]]) {
    it(`${name} matches the ABI shared by the wallet and the server`, async () => {
      const shared = await import("../../shared/src/abi.ts");
      const { abi } = await artifacts.readArtifact(name);
      // Match the exporter's removal of compiler-specific internal types.
      const published = JSON.parse(JSON.stringify(abi, (k, v) => k === "internalType" ? undefined : v));
      expect(shared[key]).to.deep.equal(published);
    });
  }

  for (const name of ["KillpotArena", "KillpotSkins", "MockUSDT"]) {
    it(`${name} fits the runtime limit and avoids unsupported opcodes`, async () => {
      const { bytecode, deployedBytecode } = await artifacts.readArtifact(name);
      expect((deployedBytecode.length - 2) / 2).to.be.within(1, 24576);
      expect(forbiddenOpcodes(bytecode)).to.deep.equal([]);
      expect(forbiddenOpcodes(deployedBytecode)).to.deep.equal([]);
    });
  }
});
