// Fit the licensed Sketchfab models to Killpot's shared avatar and view space.
// Usage: node assets-src/sketchfab/prepare.mjs
// Process: bake the source transforms, align each mesh, then encode WebP and Meshopt.
import { NodeIO, getBounds } from '@gltf-transform/core'
import { ALL_EXTENSIONS } from '@gltf-transform/extensions'
import { meshopt, prune, textureCompress, transformMesh, weld } from '@gltf-transform/functions'
import { MeshoptEncoder } from 'meshoptimizer'
import sharp from 'sharp'
import { Matrix4, Vector3 } from 'three'
import { writeFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'

const io = new NodeIO().registerExtensions(ALL_EXTENSIONS)
  .registerDependencies({ 'meshopt.encoder': MeshoptEncoder })
await MeshoptEncoder.ready

// Anchors are normalized in the source bounding boxes, measured from the bottom left.
for (const [id, rotation, length, x, y, tip] of [
  ['arx160', new Matrix4().makeRotationY(-Math.PI / 2), .8, .365, .40, .67],
  ['scifi2', new Matrix4(), .8, .43, .26, .59],
  ['scifi_rifle', new Matrix4(), .76, .38, .37, .75],
  ['blade', new Matrix4().makeRotationZ(Math.PI / 2).multiply(new Matrix4().makeRotationX(Math.PI / 2)), .42, .12, .45, null],
]) {
  const doc = await io.read(fileURLToPath(new URL(id + '.glb', import.meta.url)))
  const root = doc.getRoot()
  const scene = root.listScenes()[0]
  const nodes = root.listNodes().filter(n => n.getMesh())
  const group = doc.createNode(id)
  for (const n of nodes) {
    const world = new Matrix4().fromArray(n.getWorldMatrix())
    const mesh = n.getMesh()
    transformMesh(mesh, world.premultiply(rotation).toArray())
    group.addChild(doc.createNode().setMesh(mesh))
  }
  for (const n of scene.listChildren()) scene.removeChild(n)
  scene.addChild(group)
  const { min, max } = getBounds(group)
  const size = new Vector3(...max).sub(new Vector3(...min))
  const scale = length / size.z
  const anchor = new Vector3(.5, y, x).multiply(size).add(new Vector3(...min))
  const fit = new Matrix4().makeScale(scale, scale, scale).setPosition(anchor.multiplyScalar(-scale))
  for (const n of group.listChildren()) transformMesh(n.getMesh(), fit.toArray())
  if (tip !== null) scene.addChild(doc.createNode('muzzle').setTranslation([0, (tip - y) * size.y * scale, (1 - x) * length]))
  // Keep the blade's emissive texture without requiring a separate transmission render pass.
  if (id === 'blade') {
    for (const ext of root.listExtensionsUsed()) if (ext.extensionName === 'KHR_materials_transmission') ext.dispose()
    for (const mat of root.listMaterials()) mat.setAlphaMode('OPAQUE')
  }
  const resolution = id === 'blade' ? 512 : id === 'scifi_rifle' ? 640 : 1024
  await doc.transform(
    prune({ keepLeaves: true }),
    textureCompress({ encoder: sharp, targetFormat: 'webp', quality: id === 'scifi_rifle' ? 73 : 84, resize: [resolution, resolution] }),
    weld(),
    meshopt({ encoder: MeshoptEncoder, level: 'medium' }),
  )
  const extras = root.getAsset().extras
  extras.modifications = 'Killpot: game-space alignment, view anchor, WebP and Meshopt compression.'
  if (id === 'blade') extras.modifications += ' Opaque emissive finish.'
  if (id === 'scifi2') extras.author = 'SixSong (formerly No.cccccc) https://sketchfab.com/SixSong'
  const dest = new URL('../../client/public/models/sketchfab/' + id + '.glb', import.meta.url)
  const bytes = await io.writeBinary(doc)
  if (bytes.length >= 1_000_000) throw new Error(id + ' exceeds the 1 MB limit at ' + bytes.length + ' bytes')
  await writeFile(dest, bytes)
}
