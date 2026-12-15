// Demo: one real 0.10 USDT stake into KillpotDuelPot from the game wallet.
// Usage: sh with-key.sh node scripts/demo-stake.mjs   (needs >= 0.10 USDT in the wallet: run swap-usdt.mjs buy 0.3 first)
import { Wallet, Contract, JsonRpcProvider, id, formatUnits } from "ethers";
const POT = "0x7955e52Ae64985D8E4b9B92457e006c4493ed357";
const USDT = "0x21CdC3706B8C7B1836Df0E533Dd884069521350B";
const DEMO = 100_000n, PLAYER = 1_000_000n;
const p = new JsonRpcProvider("https://rpc.bitkubchain.io", 96, { staticNetwork: true });
const w = new Wallet(process.env.DEPLOYER_KEY, p);
const pot = new Contract(POT, ["function setStake(uint256)", "function stakeAmount() view returns (uint256)", "function join(bytes32)", "function duels(bytes32) view returns (address,address,uint128,uint64,uint8)"], w);
const usdt = new Contract(USDT, ["function balanceOf(address) view returns (uint256)", "function allowance(address,address) view returns (uint256)", "function approve(address,uint256)"], w);
const ov = async () => ({ type: 0, gasPrice: BigInt(await p.send("eth_gasPrice", [])) });
const bal = await usdt.balanceOf(w.address);
console.log("USDT", formatUnits(bal, 6));
if (bal < DEMO) throw new Error("not enough USDT");
if ((await pot.stakeAmount()) !== DEMO) { const t = await pot.setStake(DEMO, await ov()); await t.wait(); console.log("setStake 0.10", t.hash); }
if ((await usdt.allowance(w.address, POT)) !== 0n) { const t = await usdt.approve(POT, 0, await ov()); await t.wait(); }
let t = await usdt.approve(POT, DEMO, await ov()); await t.wait(); console.log("approve", t.hash);
const duelId = id(`killpot-demo-duel-${Date.now()}`);
t = await pot.join(duelId, await ov()); const r = await t.wait(); console.log("JOIN (USDT stake) tx", t.hash, "status", r.status, "duelId", duelId);
t = await pot.setStake(PLAYER, await ov()); await t.wait(); console.log("setStake back to 1 USDT", t.hash);
console.log("duel", (await pot.duels(duelId)).map(String).join(" "), "USDT left", formatUnits(await usdt.balanceOf(w.address), 6));
