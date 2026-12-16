// Cuts one big map .glb into rings, so a phone can start on the fight zone while the rest streams in.
// Used by the build (`map-rings` in vite.config.ts) for every map in manifest.json that has `rings`.
// See docs/LOADING.md, "Big maps load in rings".
//
//   ring 1: everything over the play area (floor, cover, the walls you touch). Start waits for this file only.
//   ring 2: everything within `near` metres of the play area (the buildings around it).
//   ring 3: everything further out (skyline, signs, far details).
//
// The ring of each triangle comes from where its centre is (seen from above). A node whose name (or a
// parent's name) starts with r1_, r2_ or r3_ goes whole into that ring, as does a mesh used by several nodes.
// A GPU-instanced object (EXT_mesh_gpu_instancing) is split copy by copy. Lights and cameras stay in ring 1.
// A material's pictures travel once: a material that an earlier ring already brought is sent again without
// them (extras.ring = "shared") and the game puts the earlier ring's material back on it.
import { Logger, NodeIO } from '@gltf-transform/core'
import { ALL_EXTENSIONS } from '@gltf-transform/extensions'
import { cloneDocument, compactPrimitive, prune } from '@gltf-transform/functions'
import { MeshoptDecoder, MeshoptEncoder } from 'meshoptimizer'

// Cloudflare serves at most 25 MiB per static file (docs/LOADING.md).
export const FILE_LIMIT = 25 * 1024 * 1024

const QUIET = new Logger(Logger.Verbosity.WARN)

export async function mapIO() {
  await Promise.all([MeshoptDecoder.ready, MeshoptEncoder.ready])
  return new NodeIO()
    .setLogger(QUIET)
    .registerExtensions(ALL_EXTENSIONS)
    .registerDependencies({ 'meshopt.decoder': MeshoptDecoder, 'meshopt.encoder': MeshoptEncoder })
}

// Distance (metres, seen from above) from a point to the play area [minX, minZ, maxX, maxZ].
function outside([minX, minZ, maxX, maxZ], x, z) {
  return Math.hypot(Math.max(minX - x, 0, x - maxX), Math.max(minZ - z, 0, z - maxZ))
}

function ringAt(rings, x, z) {
  const d = outside(rings.play, x, z)
  if (d === 0) return 1
  return rings.near === undefined || d <= rings.near ? 2 : 3
}

function forcedRing(node) {
  for (let n = node; n; n = n.getParentNode()) {
    const m = /^r([123])_/.exec(n.getName())
    if (m) return Number(m[1])
  }
  return 0
}

function apply(mat, v, out) {
  const [x, y, z] = v
  out[0] = mat[0] * x + mat[4] * y + mat[8] * z + mat[12]
  out[1] = mat[1] * x + mat[5] * y + mat[9] * z + mat[13]
  out[2] = mat[2] * x + mat[6] * y + mat[10] * z + mat[14]
  return out
}

function triangleIndices(prim) {
  const idx = prim.getIndices()
  if (idx) return idx.getArray()
  const n = prim.getAttribute('POSITION').getCount()
  return Uint32Array.from({ length: n }, (_, i) => i)
}

// Plain blocks the game shows where a ring's pieces will be, until they arrive. The first pass groups
// triangles into 6 m cells (seen from above); here the cells grow until there are at most `max` boxes.
const CELL = 6
function addBox(cells, box) {
  const key = Math.floor((box[0] + box[3]) / 2 / CELL) + ',' + Math.floor((box[2] + box[5]) / 2 / CELL)
  const c = cells.get(key)
  if (!c) cells.set(key, box.slice())
  else for (let i = 0; i < 3; i++) { c[i] = Math.min(c[i], box[i]); c[i + 3] = Math.max(c[i + 3], box[i + 3]) }
}

function blocksOf(fine, max) {
  let boxes = [...fine.values()]
  for (let cell = CELL * 2; boxes.length > max && cell <= 4096; cell *= 2) {
    const cells = new Map()
    for (const b of boxes) {
      const key = Math.floor((b[0] + b[3]) / 2 / cell) + ',' + Math.floor((b[2] + b[5]) / 2 / cell)
      const c = cells.get(key)
      if (!c) cells.set(key, b.slice())
      else for (let i = 0; i < 3; i++) { c[i] = Math.min(c[i], b[i]); c[i + 3] = Math.max(c[i + 3], b[i + 3]) }
    }
    boxes = [...cells.values()]
  }
  return boxes.map(b => b.map(v => Math.round(v * 10) / 10))
}

// Reads `input` (a .glb), writes `<name>.r1.glb`, `.r2.glb`, `.r3.glb` through `write(file, bytes)`, and
// returns the parts for manifest.json. `rings` = { play: [minX, minZ, maxX, maxZ], near?: metres }.
export async function splitMap(io, input, name, rings, { maxBlocks = 256 } = {}) {
  const [minX, minZ, maxX, maxZ] = rings.play ?? []
  if (![minX, minZ, maxX, maxZ].every(Number.isFinite) || minX > maxX || minZ > maxZ)
    throw new Error(`map-rings: ${name}: "play" must be [minX, minZ, maxX, maxZ] in metres`)
  const doc = typeof input === 'string' ? await io.read(input) : await io.readBinary(input)
  const root = doc.getRoot()

  // Names must be unique: the game matches a shared material to the earlier ring's one by name.
  const seen = new Map()
  for (const m of root.listMaterials()) {
    const n = m.getName() || 'material'
    const k = (seen.get(n) ?? 0) + 1
    seen.set(n, k)
    m.setName(k === 1 ? n : `${n}~${k}`)
  }

  // Pass 1: the ring of every triangle (or instance, or whole node), and boxes for the plain blocks.
  const plan = new Map() // `${node}:${prim}` -> Uint8Array ring per triangle; `inst:${node}` -> ring per instance
  const whole = new Map() // node index -> ring
  const boxes = { 1: new Map(), 2: new Map(), 3: new Map() }
  const counts = { 1: 0, 2: 0, 3: 0 }
  const a = [0, 0, 0], b = [0, 0, 0], c = [0, 0, 0], p = [0, 0, 0]
  root.listNodes().forEach((node, ni) => {
    const mesh = node.getMesh()
    if (!mesh) return
    const world = node.getWorldMatrix()
    const tris = mesh.listPrimitives().reduce((n, prim) => n + triangleIndices(prim).length / 3, 0)
    const forced = forcedRing(node)
    const instances = node.getExtension('EXT_mesh_gpu_instancing')
    const at = instances?.getAttribute('TRANSLATION')
    if (!forced && at) {
      // GPU instancing (gltf-transform optimize makes it for repeated props): each copy goes to its own ring.
      const local = [Infinity, Infinity, Infinity, -Infinity, -Infinity, -Infinity]
      for (const prim of mesh.listPrimitives()) {
        const pos = prim.getAttribute('POSITION')
        for (let i = 0; i < pos.getCount(); i++) {
          pos.getElement(i, p)
          for (let k = 0; k < 3; k++) { local[k] = Math.min(local[k], p[k]); local[k + 3] = Math.max(local[k + 3], p[k]) }
        }
      }
      const scale = Math.max(...node.getWorldMatrix().slice(0, 11).map(Math.abs))
      const size = instances.getAttribute('SCALE')
      const radius = Math.hypot(local[3] - local[0], local[4] - local[1], local[5] - local[2]) / 2 * scale
      const ring = new Uint8Array(at.getCount())
      for (let i = 0; i < ring.length; i++) {
        apply(world, at.getElement(i, p), a)
        ring[i] = ringAt(rings, a[0], a[2])
        counts[ring[i]] += tris
        const r = radius * (size ? Math.max(...size.getElement(i, [0, 0, 0]).map(Math.abs)) : 1)
        if (Number.isFinite(r)) addBox(boxes[ring[i]], [a[0] - r, a[1] - r, a[2] - r, a[0] + r, a[1] + r, a[2] + r])
      }
      plan.set(`inst:${ni}`, ring)
      return
    }
    const shared = mesh.listParents().filter(x => x.propertyType === 'Node').length > 1
    if (forced || shared || instances) {
      // Goes whole: named for a ring, or one mesh placed by several nodes.
      const box = [Infinity, Infinity, Infinity, -Infinity, -Infinity, -Infinity]
      for (const prim of mesh.listPrimitives()) {
        const pos = prim.getAttribute('POSITION')
        for (let i = 0; i < pos.getCount(); i++) {
          apply(world, pos.getElement(i, p), a)
          for (let k = 0; k < 3; k++) { box[k] = Math.min(box[k], a[k]); box[k + 3] = Math.max(box[k + 3], a[k]) }
        }
      }
      const ring = forced || ringAt(rings, (box[0] + box[3]) / 2, (box[2] + box[5]) / 2)
      whole.set(ni, ring)
      counts[ring] += tris * (at ? at.getCount() : 1)
      if (Number.isFinite(box[0])) addBox(boxes[ring], box)
      return
    }
    mesh.listPrimitives().forEach((prim, pi) => {
      if (prim.getMode() !== 4) throw new Error(`map-rings: ${name}: only triangle meshes can be cut into rings`)
      const pos = prim.getAttribute('POSITION')
      const idx = triangleIndices(prim)
      const tri = new Uint8Array(idx.length / 3)
      for (let t = 0; t < tri.length; t++) {
        apply(world, pos.getElement(idx[t * 3], p), a)
        apply(world, pos.getElement(idx[t * 3 + 1], p), b)
        apply(world, pos.getElement(idx[t * 3 + 2], p), c)
        const ring = ringAt(rings, (a[0] + b[0] + c[0]) / 3, (a[2] + b[2] + c[2]) / 3)
        tri[t] = ring
        counts[ring]++
        if (ring > 1)
          addBox(boxes[ring], [Math.min(a[0], b[0], c[0]), Math.min(a[1], b[1], c[1]), Math.min(a[2], b[2], c[2]),
            Math.max(a[0], b[0], c[0]), Math.max(a[1], b[1], c[1]), Math.max(a[2], b[2], c[2])])
      }
      plan.set(`${ni}:${pi}`, tri)
    })
  })

  // Pass 2: one file per ring that has anything in it. Accessors may be shared (gltf-transform dedup), so
  // nothing is changed in place: every cut gets new accessors.
  const parts = []
  const brought = new Set() // material names an earlier ring already sent with their pictures
  for (const ring of [1, 2, 3]) {
    if (!counts[ring]) continue
    const part = cloneDocument(doc).setLogger(QUIET)
    const used = new Set()
    const useMesh = (mesh) => { for (const prim of mesh.listPrimitives()) if (prim.getMaterial()) used.add(prim.getMaterial()) }
    part.getRoot().listNodes().forEach((node, ni) => {
      if (ring > 1) {
        // Lights and cameras come once, with ring 1.
        node.setCamera(null)
        node.setExtension('KHR_lights_punctual', null)
      }
      const mesh = node.getMesh()
      if (!mesh) return
      const copies = plan.get(`inst:${ni}`)
      if (copies) {
        const keep = []
        copies.forEach((r, i) => { if (r === ring) keep.push(i) })
        const instances = node.getExtension('EXT_mesh_gpu_instancing')
        if (!keep.length) {
          node.setMesh(null)
          node.setExtension('EXT_mesh_gpu_instancing', null)
          return
        }
        for (const semantic of instances.listSemantics()) {
          const src = instances.getAttribute(semantic)
          const size = src.getElementSize(), from = src.getArray()
          const to = new from.constructor(keep.length * size)
          keep.forEach((i, j) => to.set(from.subarray(i * size, i * size + size), j * size))
          instances.setAttribute(semantic, part.createAccessor().setType(src.getType()).setNormalized(src.getNormalized())
            .setBuffer(src.getBuffer()).setArray(to))
        }
        useMesh(mesh)
        return
      }
      if (whole.has(ni)) {
        if (whole.get(ni) === ring) useMesh(mesh)
        else {
          node.setMesh(null)
          node.setExtension('EXT_mesh_gpu_instancing', null)
        }
        return
      }
      mesh.listPrimitives().forEach((prim, pi) => {
        const tri = plan.get(`${ni}:${pi}`)
        const idx = triangleIndices(prim)
        const keep = []
        for (let t = 0; t < tri.length; t++) if (tri[t] === ring) keep.push(idx[t * 3], idx[t * 3 + 1], idx[t * 3 + 2])
        if (!keep.length) return prim.dispose()
        prim.setIndices(part.createAccessor().setType('SCALAR').setBuffer(prim.getAttribute('POSITION').getBuffer())
          .setArray(Uint32Array.from(keep)))
        compactPrimitive(prim)
        const out = prim.getIndices()
        const vertices = prim.getAttribute('POSITION').getCount()
        if (vertices <= 65535 && out.getArray() instanceof Uint32Array) out.setArray(Uint16Array.from(out.getArray()))
        if (prim.getMaterial()) used.add(prim.getMaterial())
      })
      if (!mesh.listPrimitives().length) node.setMesh(null)
    })
    for (const m of used) {
      if (!brought.has(m.getName())) continue
      for (const slot of ['BaseColor', 'Emissive', 'Normal', 'Occlusion', 'MetallicRoughness']) m[`set${slot}Texture`](null)
      for (const ext of m.listExtensions()) m.setExtension(ext.extensionName, null)
      m.setExtras({ ...m.getExtras(), ring: 'shared' })
    }
    for (const m of used) brought.add(m.getName())
    // Keep every vertex attribute: TEXCOORD_1 carries the baked light, which no glTF material names.
    await part.transform(prune({ keepAttributes: true, keepIndices: true, keepSolidTextures: true, keepLeaves: ring === 1, keepExtras: true }))
    const bytes = await io.writeBinary(part)
    const file = `${name}.r${ring}.glb`
    if (bytes.byteLength > FILE_LIMIT)
      throw new Error(`map-rings: ${file} is ${(bytes.byteLength / 1048576).toFixed(1)} MB, over Cloudflare's 25 MiB per file. Move the ring lines ("play", "near") or slim the map.`)
    const entry = { file, ring, bytes: bytes.byteLength, triangles: counts[ring] }
    if (ring > 1) entry.blocks = blocksOf(boxes[ring], maxBlocks)
    parts.push({ ...entry, data: bytes })
  }
  return parts
}
