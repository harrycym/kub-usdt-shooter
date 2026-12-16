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

## Big maps load in rings

A big map doesn't have to arrive in one piece before a player can press Start. Give it `rings` in
`client/public/models/manifest.json` and the build cuts it into one file per ring (`map-rings` in
`vite.config.ts`, using `tools/split-map.mjs`):

```json
"arena": {
  "file": "map_arena.glb",
  "lightmap": "map_arena_light.webp",
  "rings": { "play": [-29, -30, 29, 30], "near": 40 }
}
```

- **Ring 1:** everything over the play area, `play` = `[minX, minZ, maxX, maxZ]` in metres, seen from above.
  Start waits for this file only, so keep it small (about 3 MB).
- **Ring 2:** everything within `near` metres of the play area. Without `near`, ring 2 is everything else.
- **Ring 3:** everything further out (skyline, signs, far details).

After Start, ring 2 and then ring 3 stream in. Until each arrives, plain grey blocks stand where its pieces will
be (`look/rings.ts`). A material's pictures travel once, in the first ring that uses that material; later rings
reuse the earlier ring's material, and the finish and the floor reflection are applied as they arrive. GPU-instanced
props are split copy by copy; lights and cameras come with ring 1.

For the map maker:

- **Commit one plain `.glb`**, as today. Keep the far objects as separate pieces from the near ones where you can
  (one merged mesh still works: the build cuts it triangle by triangle, at a cost of about a fifth more bytes in
  rings 2 and 3).
- To choose a ring yourself, start the object's name (or its parent's) with `r1_`, `r2_` or `r3_`. A mesh used by
  several objects goes whole, by where each copy stands.
- Material names must stay unique within the map (the build adds `~2` to a repeated name, and `finish.ts` picks
  `deck`, `glass` and `pot` by name).
- Every ring file must stay under 25 MiB: the build stops with a message if one doesn't. Move `play`/`near`, or slim
  the map.
- Code that edits the map model after loading only sees ring 1 at that moment. The arena's freight (Drydock,
  `freight.ts`) does this, so the arena stays one file. It's small anyway (1.2 MB on the wire).

Measured on 16 Dec (test map: nine copies of the arena, 4.4 MB zipped; phone on 4G, 9 Mbps and 150 ms): Start
worked after 6.7-8.1 s in one file and 3.7-4.6 s in rings; on a weak signal (3 Mbps, 300 ms) 18.2 s and 9.5 s.

## Limits to keep in mind

- **25 MiB per file** on Cloudflare static assets. A bigger map has to be cut into rings (above).
- 20,000 files per version (free plan).
- No file over 50 MB in git (AGENTS.md).
