// tools/split-map.mjs: big maps cut into rings at build time (docs/LOADING.md).
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { fileURLToPath } from 'node:url'
import { Document } from '@gltf-transform/core'
import { EXTMeshGPUInstancing, KHRLightsPunctual } from '@gltf-transform/extensions'
import { getBounds } from '@gltf-transform/functions'
import { FILE_LIMIT, mapIO, splitMap } from '../split-map.mjs'

const ARENA = fileURLToPath(new URL('../../client/public/models/map_arena.glb', import.meta.url))
// 1x1 PNG: enough to stand for a picture.
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64')

// Every triangle of a cut mesh must lie in its file's ring (centre seen from above, as the build decides).
function inRing(doc, ring, { play: [minX, minZ, maxX, maxZ], near }) {
  const ringOf = (x, z) => {
    const d = Math.hypot(Math.max(minX - x, 0, x - maxX), Math.max(minZ - z, 0, z - maxZ))
    return d === 0 ? 1 : near === undefined || d <= near ? 2 : 3
  }
  const at = (m, v) => [0, 1, 2].map((r) => m[r] * v[0] + m[4 + r] * v[1] + m[8 + r] * v[2] + m[12 + r])
  let checked = 0
  for (const node of doc.getRoot().listNodes()) {
    const mesh = node.getMesh()
    let named = false
    for (let n = node; n; n = n.getParentNode()) named ||= /^r[123]_/.test(n.getName())
    if (!mesh || named || node.getExtension('EXT_mesh_gpu_instancing')) continue
    if (mesh.listParents().filter((x) => x.propertyType === 'Node').length > 1) continue
    const world = node.getWorldMatrix()
    for (const prim of mesh.listPrimitives()) {
      const pos = prim.getAttribute('POSITION'), idx = prim.getIndices().getArray()
      for (let t = 0; t < idx.length; t += 3) {
        const v = [0, 1, 2].map((k) => at(world, pos.getElement(idx[t + k], [0, 0, 0])))
        assert.equal(ringOf((v[0][0] + v[1][0] + v[2][0]) / 3, (v[0][2] + v[1][2] + v[2][2]) / 3), ring, `${node.getName()} triangle ${t / 3}`)
        checked++
      }
    }
  }
  return checked
}

const triangles = (doc) =>
  doc.getRoot().listNodes().reduce((n, node) =>
    n + (node.getMesh()?.listPrimitives().reduce((k, p) => k + p.getIndices().getCount() / 3, 0) ?? 0), 0)

// A street seen from above: play area x and z in [-10, 10]; the floor strip runs from x = -60 to 60.
function street() {
  const doc = new Document()
  const buffer = doc.createBuffer()
  const scene = doc.createScene('Scene')
  const picture = doc.createTexture('paint').setImage(PNG).setMimeType('image/png')
  const floor = doc.createMaterial('floor').setBaseColorTexture(picture)
  const twin = doc.createMaterial('floor') // same name twice: the second becomes floor~2
  const tower = doc.createMaterial('tower')
  const acc = (type, array) => doc.createAccessor().setType(type).setArray(array).setBuffer(buffer)
  // 12 squares of 10 m along x (24 triangles), two of them with the twin material.
  const pos = [], uv1 = [], idx = []
  for (let i = 0; i < 12; i++) {
    const x = -60 + i * 10
    pos.push(x, 0, -5, x + 10, 0, -5, x + 10, 0, 5, x, 0, 5)
    uv1.push(0, 0, 1, 0, 1, 1, 0, 1)
    const v = i * 4
    idx.push(v, v + 1, v + 2, v, v + 2, v + 3)
  }
  const strip = doc.createPrimitive().setMaterial(floor)
    .setAttribute('POSITION', acc('VEC3', new Float32Array(pos)))
    .setAttribute('TEXCOORD_1', acc('VEC2', new Float32Array(uv1)))
    .setIndices(acc('SCALAR', new Uint16Array(idx.slice(0, 60))))
  const strip2 = doc.createPrimitive().setMaterial(twin)
    .setAttribute('POSITION', strip.getAttribute('POSITION'))
    .setAttribute('TEXCOORD_1', strip.getAttribute('TEXCOORD_1'))
    .setIndices(acc('SCALAR', new Uint16Array(idx.slice(60))))
  scene.addChild(doc.createNode('street').setMesh(doc.createMesh('street').addPrimitive(strip).addPrimitive(strip2)))
  // One box mesh used by two nodes: it goes whole, by where each node's box is.
  const box = doc.createPrimitive().setMaterial(tower)
    .setAttribute('POSITION', acc('VEC3', new Float32Array([0, 0, 0, 1, 0, 0, 1, 8, 0, 0, 8, 0])))
    .setIndices(acc('SCALAR', new Uint16Array([0, 1, 2, 0, 2, 3])))
  const block = doc.createMesh('block').addPrimitive(box)
  scene.addChild(doc.createNode('near tower').setMesh(block).setTranslation([2, 0, 2]))
  scene.addChild(doc.createNode('far tower').setMesh(block).setTranslation([200, 0, 0]))
  // A sign over the play area that the map maker sends to ring 3 by its name.
  const sign = doc.createPrimitive().setMaterial(tower)
    .setAttribute('POSITION', acc('VEC3', new Float32Array([0, 10, 0, 2, 10, 0, 2, 12, 0])))
    .setIndices(acc('SCALAR', new Uint16Array([0, 1, 2])))
  const group = doc.createNode('r3_signs')
  group.addChild(doc.createNode('sign').setMesh(doc.createMesh('sign').addPrimitive(sign)))
  scene.addChild(group)
  return doc
}

test('a street map is cut into three rings, nothing lost or doubled', async () => {
  const io = await mapIO()
  const source = await io.writeBinary(street())
  const parts = await splitMap(io, source, 'maps/street', { play: [-10, -10, 10, 10], near: 25 })
  assert.deepEqual(parts.map((p) => p.file), ['maps/street.r1.glb', 'maps/street.r2.glb', 'maps/street.r3.glb'])
  const docs = await Promise.all(parts.map((p) => io.readBinary(p.data)))
  // Ring 1: the 2 floor squares over the play area (4 triangles) + the near tower (2).
  const counts = docs.map(triangles)
  assert.equal(counts.reduce((a, b) => a + b), 24 + 2 + 2 + 1, 'every triangle lands in exactly one ring')
  assert.deepEqual(parts.map((p) => p.triangles), counts)
  assert.equal(counts[0], 4 + 2)
  docs.forEach((doc, i) => inRing(doc, i + 1, { play: [-10, -10, 10, 10], near: 25 }))
  for (const [i, doc] of docs.entries()) {
    const box = getBounds(doc.getRoot().listScenes()[0])
    const ring = i + 1
    for (const node of doc.getRoot().listNodes()) {
      if (!node.getMesh()) continue
      const name = node.getName()
      if (name === 'far tower') assert.equal(ring, 3)
      if (name === 'near tower') assert.equal(ring, 1)
      if (name === 'sign') assert.equal(ring, 3, 'r3_ in a parent name sends it to ring 3')
    }
    if (ring === 1) assert.ok(box.min[0] >= -10 && box.max[0] <= 10, 'ring 1 stays over the play area')
    // The light map's UVs survive even though no glTF material names them.
    for (const mesh of doc.getRoot().listMeshes())
      for (const prim of mesh.listPrimitives())
        if (prim.getMaterial()?.getName().startsWith('floor')) assert.ok(prim.getAttribute('TEXCOORD_1'))
  }
  // The picture travels once, in ring 1; ring 2 sends the floor again without it, marked shared.
  assert.equal(docs[0].getRoot().listTextures().length, 1)
  for (const doc of docs.slice(1)) {
    assert.equal(doc.getRoot().listTextures().length, 0)
    const floor = doc.getRoot().listMaterials().find((m) => m.getName() === 'floor')
    if (floor) assert.equal(floor.getExtras().ring, 'shared')
  }
  // The twin got its own name, so the game can't mix the two up.
  const names = docs.flatMap((d) => d.getRoot().listMaterials().map((m) => m.getName()))
  assert.ok(names.includes('floor~2'))
  // Plain blocks stand in for rings 2 and 3 until they arrive.
  assert.equal(parts[0].blocks, undefined)
  for (const part of parts.slice(1)) {
    assert.ok(part.blocks.length > 0)
    for (const [x0, , , x1] of part.blocks) assert.ok(x0 <= x1)
  }
  assert.ok(parts[2].blocks.some(([x0]) => x0 >= 199), 'a block where the far tower will be')
})

test('without "near", everything outside the play area is ring 2', async () => {
  const io = await mapIO()
  const parts = await splitMap(io, await io.writeBinary(street()), 'street', { play: [-10, -10, 10, 10] })
  assert.deepEqual(parts.map((p) => p.ring), [1, 2, 3], 'r3_ still asks for ring 3')
  assert.equal(parts[2].triangles, 1)
})

test('a play area that is not four numbers is refused', async () => {
  const io = await mapIO()
  const source = await io.writeBinary(street())
  await assert.rejects(splitMap(io, source, 'street', { play: [0, 0, 1] }), /"play" must be/)
  await assert.rejects(splitMap(io, source, 'street', { play: [5, 0, 1, 1] }), /"play" must be/)
})

test('the real arena splits with every triangle, its pictures once, and its shape intact', async () => {
  const io = await mapIO()
  const whole = await io.read(ARENA)
  const parts = await splitMap(io, ARENA, 'map_arena', { play: [-10, -10, 10, 10], near: 12 })
  const docs = await Promise.all(parts.map((p) => io.readBinary(p.data)))
  assert.equal(docs.map(triangles).reduce((a, b) => a + b), triangles(whole))
  assert.equal(docs[0].getRoot().listTextures().length, whole.getRoot().listTextures().length)
  for (const doc of docs.slice(1)) assert.equal(doc.getRoot().listTextures().length, 0)
  const all = getBounds(whole.getRoot().listScenes()[0])
  const min = [Infinity, Infinity, Infinity], max = [-Infinity, -Infinity, -Infinity]
  for (const doc of docs) {
    const b = getBounds(doc.getRoot().listScenes()[0])
    for (let i = 0; i < 3; i++) { min[i] = Math.min(min[i], b.min[i]); max[i] = Math.max(max[i], b.max[i]) }
  }
  for (let i = 0; i < 3; i++) {
    assert.ok(Math.abs(min[i] - all.min[i]) < 1e-3 && Math.abs(max[i] - all.max[i]) < 1e-3)
  }
  for (const p of parts) assert.ok(p.bytes < FILE_LIMIT)
  assert.ok(docs.reduce((n, doc, i) => n + inRing(doc, i + 1, { play: [-10, -10, 10, 10], near: 12 }), 0) === triangles(whole))
  // The finish (client/src/look/finish.ts) picks materials by these names.
  const names = new Set(docs.flatMap((d) => d.getRoot().listMaterials().map((m) => m.getName())))
  for (const n of ['deck', 'glass', 'pot']) assert.ok(names.has(n))
})

test('meshes sharing one index list (gltf-transform dedup) keep their own triangles', async () => {
  const doc = new Document()
  const buffer = doc.createBuffer()
  const acc = (type, array) => doc.createAccessor().setType(type).setArray(array).setBuffer(buffer)
  const indices = acc('SCALAR', new Uint16Array([0, 1, 2, 0, 2, 3, 4, 5, 6, 4, 6, 7]))
  const quads = (x1, x2) => new Float32Array([x1, 0, 0, x1 + 1, 0, 0, x1 + 1, 0, 1, x1, 0, 1, x2, 0, 0, x2 + 1, 0, 0, x2 + 1, 0, 1, x2, 0, 1])
  const scene = doc.createScene()
  for (const [name, x1, x2] of [['a', 2, 50], ['b', 60, 3]]) {
    const prim = doc.createPrimitive().setAttribute('POSITION', acc('VEC3', quads(x1, x2))).setIndices(indices)
    scene.addChild(doc.createNode(name).setMesh(doc.createMesh(name).addPrimitive(prim)))
  }
  const io = await mapIO()
  const rings = { play: [-10, -10, 10, 10], near: 25 }
  const parts = await splitMap(io, await io.writeBinary(doc), 'dedup', rings)
  assert.deepEqual(parts.map((p) => [p.ring, p.triangles]), [[1, 4], [3, 4]])
  for (const part of parts) assert.equal(inRing(await io.readBinary(part.data), part.ring, rings), 4)
})

test('GPU-instanced props are split copy by copy, and lights stay in ring 1', async () => {
  const doc = new Document()
  const buffer = doc.createBuffer()
  const acc = (type, array) => doc.createAccessor().setType(type).setArray(array).setBuffer(buffer)
  const prim = doc.createPrimitive()
    .setAttribute('POSITION', acc('VEC3', new Float32Array([0, 0, 0, 1, 0, 0, 0, 3, 0])))
    .setIndices(acc('SCALAR', new Uint16Array([0, 1, 2])))
  const ext = doc.createExtension(EXTMeshGPUInstancing).setRequired(true)
  const batch = ext.createInstancedMesh().setAttribute('TRANSLATION', acc('VEC3', new Float32Array([1, 0, 1, 80, 0, 0, 0, 0, -90])))
  const scene = doc.createScene()
  scene.addChild(doc.createNode('lamps').setMesh(doc.createMesh('lamp').addPrimitive(prim)).setExtension('EXT_mesh_gpu_instancing', batch))
  const lights = doc.createExtension(KHRLightsPunctual)
  scene.addChild(doc.createNode('sun').setExtension('KHR_lights_punctual', lights.createLight('sun').setType('directional')))
  const io = await mapIO()
  const parts = await splitMap(io, await io.writeBinary(doc), 'lamps', { play: [-10, -10, 10, 10], near: 25 })
  assert.deepEqual(parts.map((p) => [p.ring, p.triangles]), [[1, 1], [3, 2]])
  const docs = await Promise.all(parts.map((p) => io.readBinary(p.data)))
  const copies = (d) => d.getRoot().listNodes().map((n) => n.getExtension('EXT_mesh_gpu_instancing')).filter(Boolean)
    .map((b) => Array.from(b.getAttribute('TRANSLATION').getArray()))
  assert.deepEqual(copies(docs[0]), [[1, 0, 1]])
  assert.deepEqual(copies(docs[1]), [[80, 0, 0, 0, 0, -90]])
  const sunCount = (d) => d.getRoot().listNodes().filter((n) => n.getExtension('KHR_lights_punctual')).length
  assert.deepEqual(docs.map(sunCount), [1, 0])
  assert.equal(parts[1].blocks.length, 2)
})
