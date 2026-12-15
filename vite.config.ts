import { existsSync, mkdirSync, writeFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { resolve } from 'node:path'
import { cloudflare } from '@cloudflare/vite-plugin'
import react from '@vitejs/plugin-react'
import { defineConfig, loadEnv, type Plugin } from 'vite'

const repo = fileURLToPath(new URL('.', import.meta.url))

// `wrangler deploy` runs at the root of the repository and looks there for the built Worker.
const tellWrangler = (): Plugin => ({
  name: 'tell-wrangler',
  apply: 'build',
  buildApp: {
    order: 'post',
    async handler() {
      mkdirSync(resolve(repo, '.wrangler/deploy'), { recursive: true })
      writeFileSync(resolve(repo, '.wrangler/deploy/config.json'), JSON.stringify({ configPath: '../../dist/killpot/wrangler.json', auxiliaryWorkers: [] }))
    },
  },
})

export default defineConfig(({ mode }) => {
  // Each copy of the repository has its own PORT in .env, because several run at once on one computer.
  const port = Number(process.env.PORT || loadEnv(mode, repo, 'PORT').PORT || 5173)
  const pages = ['index.html', 'look.html'].map((f) => resolve(repo, 'client', f)).filter((f) => existsSync(f))
  return {
    root: resolve(repo, 'client'),
    envDir: repo,
    plugins: [react(), cloudflare({ configPath: resolve(repo, 'wrangler.jsonc'), persistState: { path: resolve(repo, '.wrangler/state') } }), tellWrangler()],
    server: { port, strictPort: true, host: true },
    preview: { port, strictPort: true },
    build: { outDir: resolve(repo, 'dist'), emptyOutDir: true, chunkSizeWarningLimit: 2000 },
    environments: { client: { build: { rollupOptions: { input: pages } } } },
  }
})
