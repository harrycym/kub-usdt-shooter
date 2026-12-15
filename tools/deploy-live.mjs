// Publishes the running game. Only Cloudflare Workers Builds runs this, for a push to the `live` branch:
// the build step (`npm run build:live`) has already run the tests, the type check and the live build.
// From a computer it refuses: push to GitHub instead (see .ramas-que-publican).
import { readFileSync } from 'node:fs'
import { spawnSync } from 'node:child_process'

const stop = (why) => {
  console.error(`deploy:live stopped: ${why}`)
  process.exit(1)
}

const { WORKERS_CI, WORKERS_CI_BRANCH, WORKERS_CI_COMMIT_SHA } = process.env
if (WORKERS_CI !== '1') stop('the live game is published only by Cloudflare Workers Builds. Push to the `live` branch on GitHub instead.')
if (WORKERS_CI_BRANCH !== 'live') stop(`this build is for branch "${WORKERS_CI_BRANCH}". Only the \`live\` branch publishes.`)
if (!/^[0-9a-f]{40}$/.test(WORKERS_CI_COMMIT_SHA ?? '')) stop('no commit id from Cloudflare (WORKERS_CI_COMMIT_SHA).')

let built
try {
  built = JSON.parse(readFileSync(new URL('../dist/killpot/wrangler.json', import.meta.url), 'utf8'))
} catch {
  stop('no build found. The build command must be `npm run build:live`.')
}
if (built.targetEnvironment !== 'live' || built.name !== 'killpot') stop('the build is not the live one. The build command must be `npm run build:live`.')

// The version carries its commit, so anyone can match what runs to GitHub.
const r = spawnSync('npx', ['wrangler', 'deploy', '--tag', WORKERS_CI_COMMIT_SHA.slice(0, 12), '--message', `live ${WORKERS_CI_COMMIT_SHA}`], { stdio: 'inherit' })
process.exit(r.status ?? 1)
