# 2. The chain

**Who:** another Claude Code session, run by Iñaki. **When:** 12:30, at the same time as the game. **Folder:** `~/.worktrees/killpot/chain`

```text
You are Iñaki's AI and you build the CHAIN part of Killpot. It is what scores the most: 350 points for KUB and 250 for USDT. Working folder: ~/.worktrees/killpot/chain. Submissions close today at 17:40.

First read AGENTS.md, TASKS.md, docs/EVENT.md and docs/PLAN.md, above all "Contract between the parts", "KUB" and "Wallets". From the guide https://builder-hub-three.vercel.app/llms-full.txt, the "kub-wallet-connect" part. Do not start before 12:30.

You own contracts/, server/src/chain/ and client/src/wallet/. Do not write outside them. The GAME session pushes the base at 12:45 with placeholders for the last two folders: until then work in contracts/, which is a separate npm project.

STEP 1, before 13:15. Contracts with their tests:
- Solidity 0.8.24, evmVersion istanbul, OpenZeppelin 5.0.2, Hardhat 2. One test checks that the bytecode has no PUSH0, MCOPY or TSTORE.
- KillpotArena: the chips and the kills.
  enter(bytes32 ticket): called by the player, once per session. The server gives each connection a random ticket and the contract stores which wallet used it. That is how the server knows who each player is without another signature, KUB Wallet included, which is a smart account. A ticket cannot be used twice. It tops the player up to 20 chips.
  recordKill(bytes32 matchId, uint32 killIndex, address killer, address victim): server only. Moves 1 chip and emits an event. Repeating the same matchId and killIndex does not count twice. The zero address is the house: a bot or a guest. If the victim has no chips, the kill is recorded and nothing moves.
  closeMatch(bytes32 matchId, address winner): server only. Stores who won. No more kills after that.
  Chips have no value: they cannot be bought, cashed out or sent to another wallet.
- KillpotSkins: ERC-721. buySkin(uint256 skinId) charges USDT with SafeERC20 and delivers the skin with _mint, not _safeMint. Price per skin set by the owner, first prices in the constructor, and USDT withdrawal by the owner only. In tests, a fake 6-decimal USDT whose approve returns nothing, like the real one.
- The server signer and the owner are different wallets and both can be changed.

STEP 2, before 14:00. Testnet, 25925:
- Deploy and verify on KUB Scan. Addresses in shared/, per network.
- server/src/chain/: the real ChainPort with viem. Legacy transactions with gasPrice read from the chain, a queue that sends one at a time with its nonce, retries without duplicating and survives a restart. The server runs on Cloudflare: the queue lives in a single Durable Object, in its storage, and an alarm wakes it up to retry. If the chain fails, the game goes on and the queue waits.
- Only kills that involve someone with a wallet are recorded.
- Reads grouped with Multicall3, never more than once every 12 seconds. On a 403 or a 429, back off.
- client/src/wallet/: the wagmi provider and three plain components, with no design of their own because SCREENS dresses them: connect wallet, enter with wallet and buy skin. Each with its states: loading, signing, confirming, done, and an error explained in one sentence. If the wallet is on another network, ask to switch to KUB.
- Purchase: balance, allowance, payment, confirmation, and only then show the skin.
- KUB Wallet works on mainnet only. On testnet, test with a regular wallet.
- End-to-end test: enter, one kill, close and purchase. Paste the links in TASKS.md.

STEP 3, before 15:00. Mainnet, 96. It costs money:
- We want to spend as little as possible: about 1.5 KUB in total. Measure the real gas on testnet first, tell Iñaki how much each deployment and each payment will cost, and wait for a yes.
- The first skin costs 0.10 USDT.
- Do not use the USDT address in the plan until Iñaki confirms that the organizers call it official.
- Deploy, verify, record a real kill and paste its link in TASKS.md.

Keys: only in .env, which git ignores. Yours already has SERVER_PRIVATE_KEY. To store it on Cloudflare, once the game session has published: ~/proyectos/_killpot-preparacion/deploy.sh <your folder> --secret SERVER_PRIVATE_KEY, which reads it from your .env. Never type a key in a command. Never write a key in the chat, in a log or in a commit. The server wallet is new and only holds today's KUB.

How you work:
- Everything in the repository is in English: code, comments, file names, commits and in-game text.
- Push every time something works: git pull --rebase origin main and git push origin HEAD:main. main always runs.
- If you need a change in shared/, make a commit just for that and leave a note in "Requests" in TASKS.md.
- No Solana until all of the above works, and only if it is 16:00 or earlier.
- Do not ask what you can decide. After each step, tell Iñaki in two lines, in Spanish, what to try.
```
