import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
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

// Phones draw the arena light at 2048 px at most (look/index.ts). Make that copy at build time so a phone
// downloads about 1 MB instead of the full 4096 px file. Without sharp the build goes on and phones
// shrink the full file themselves, as before. See docs/LOADING.md.
const phoneLight = (): Plugin => ({
  name: 'phone-light',
  apply: 'build',
  buildApp: {
    order: 'post',
    async handler() {
      const models = resolve(repo, 'dist/client/models')
      const manifestFile = resolve(models, 'manifest.json')
      if (!existsSync(manifestFile)) return
      const manifest = JSON.parse(readFileSync(manifestFile, 'utf8'))
      const arena = manifest.map?.arena
      if (!arena?.lightmap || arena.lightmapPhone) return
      try {
        const { default: sharp } = await import('sharp')
        const source = resolve(models, arena.lightmap)
        const { width = 0 } = await sharp(source).metadata()
        if (width <= 2048) return
        const phone = arena.lightmap.replace(/\.\w+$/, '') + '_phone.webp'
        await sharp(source).resize({ width: 2048 }).webp({ quality: 85, smartSubsample: true, effort: 6 }).toFile(resolve(models, phone))
        arena.lightmapPhone = phone
        writeFileSync(manifestFile, JSON.stringify(manifest, null, 2) + '\n')
      } catch (error) {
        console.warn('phone-light: skipped, phones shrink the full light map themselves', error)
      }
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
    plugins: [react(), cloudflare({ configPath: resolve(repo, 'wrangler.jsonc'), persistState: { path: resolve(repo, '.wrangler/state') } }), tellWrangler(), phoneLight()],
    server: { port, strictPort: true, host: true },
    preview: { port, strictPort: true },
    build: { outDir: resolve(repo, 'dist'), emptyOutDir: true, chunkSizeWarningLimit: 2000 },
    environments: { client: { build: { rollupOptions: { input: pages } } } },
  }
})
