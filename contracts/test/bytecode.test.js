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

  for (const name of ["KillpotArena", "KillpotSkins", "MockUSDT"]) {
    it(`${name} has no PUSH0, MCOPY or TSTORE`, async () => {
      const { bytecode, deployedBytecode } = await artifacts.readArtifact(name);
      expect(forbiddenOpcodes(bytecode)).to.deep.equal([]);
      expect(forbiddenOpcodes(deployedBytecode)).to.deep.equal([]);
    });
  }
});
