# How the game's files reach the player

Killpot is served by Cloudflare (Worker `killpot`, static assets). Static files cost nothing per
request and sit on Cloudflare's network close to each player. Nothing here needs R2 or a paid plan.

## What is cached, and how

| Files | Where | Cache |
| --- | --- | --- |
| Code and styles (`/assets/*.js`, `/assets/*.css`) | built by Vite, with a hash in the name | Kept for a year (`immutable`). A change gets a new name, so players never run old code. |
| Pages, `manifest.json`, models, maps, music | `client/public/` | Checked on every visit (`max-age=0`, ETag). Unchanged files answer `304` with no download. |

The rules live in [`client/public/_headers`](../client/public/_headers) (at most 100 rules). They apply only to
static files, never to `/api/*` or `/ws`, which the Worker answers.

## 3D files travel zipped

`/models/*.glb` and `/maps/*.glb` are sent with `Content-Encoding: gzip`: Cloudflare zips them on the way out
and the browser unzips them. Meshopt files zip well: `map_arena.glb` goes from 3.1 MB to 1.2 MB on the wire.

- Keep the `.glb` in the repository **plain**. A file that is already zipped would arrive zipped twice and
  fail to load.
- Images (`.webp`, `.jpg`) and music (`.mp3`) are already compressed: no rule for them.

## Phones get a smaller light map

Phones draw the arena light at 2048 px at most. The build (`phone-light` in `vite.config.ts`) makes
`map_arena_light_phone.webp` (2048 px) next to the full one and adds `lightmapPhone` to the built
`manifest.json`; `look/index.ts` picks it when the quality is `mobile`. Without `sharp` the build goes on
and phones shrink the full file themselves, as before.

## Limits to keep in mind

- **25 MiB per file** on Cloudflare static assets. A bigger map has to be cut into parts.
- 20,000 files per version (free plan).
- No file over 50 MB in git (AGENTS.md).
