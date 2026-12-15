// Bake a small, standalone module library from Quaternius Modular SciFi MegaKit Standard.
// Usage: node assets-src/rift/pack.mjs <extracted Standard directory>
// Process: pick static meshes, resolve external textures, deduplicate and pack as WebP GLB.
import { readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join, basename } from 'node:path'
import { Document, NodeIO, Logger } from '@gltf-transform/core'
import { EXTTextureWebP } from '@gltf-transform/extensions'
import { mergeDocuments, dedup, prune, unpartition } from '@gltf-transform/functions'
import sharp from 'sharp'
import validator from 'gltf-validator'
const files = new Map(
  readdirSync(process.argv[2], { recursive: true }).map((f) => [basename(f), join(process.argv[2], f)]),
)
const modules = [
  'Platform_3Plates',
  'Platform_DarkPlates',
  'Platform_CenterPlate',
  'Platform_X',
  'Platform_Stairs_4Wide',
  'WallAstra_Straight',
  'WallBand_Straight',
  'WallWindow_Straight',
  'Column_Round',
  'Column_Hollow',
  'Prop_Crate3',
  'Prop_Crate4',
  'Prop_Fan_Small',
  'Prop_Light_Wide',
  'Door_Frame_A',
  'Door_Simple',
  'Alien_Oculichrysalis',
  'Alien_Cyclop',
]
const io = new NodeIO().registerExtensions([EXTTextureWebP])
const doc = new Document().setLogger(new Logger(Logger.Verbosity.ERROR))
const scene = doc.createScene('Rift')
doc.getRoot().setDefaultScene(scene)
const converted = new Map()
for (const name of modules) {
  const json = JSON.parse(readFileSync(files.get(name + '.gltf'), 'utf8'))
  const multi = json.meshes.length > 1
  // Static samples in suspension use the original bind pose.
  delete json.skins
  delete json.animations
  delete json.extensionsUsed
  delete json.extensionsRequired
  if (multi) {
    const children = json.scenes[0].nodes
    for (const node of json.nodes) node.name = name + '_' + node.name
    json.scenes = [{ nodes: [json.nodes.push({ name, children }) - 1] }]
  } else {
    json.nodes = [{ mesh: 0, name }]
    json.scenes = [{ nodes: [0] }]
  }
  const resources = {}
  for (const b of json.buffers) resources[b.uri] = readFileSync(files.get(basename(b.uri)))
  for (const p of json.meshes.flatMap((m) => m.primitives)) {
    delete p.attributes.JOINTS_0
    delete p.attributes.WEIGHTS_0
  }
  for (const mat of json.materials) {
    delete mat.extensions
    delete mat.normalTexture
    delete mat.occlusionTexture
    delete mat.emissiveTexture
    if (mat.pbrMetallicRoughness) delete mat.pbrMetallicRoughness.metallicRoughnessTexture
  }
  const needed = new Set(
    json.materials
      .map((m) => m.pbrMetallicRoughness?.baseColorTexture?.index)
      .filter((i) => i != null)
      .map((i) => json.textures[i].source),
  )
  for (const [i, img] of (json.images || []).entries()) {
    const key = basename(img.uri)
    if (!needed.has(i)) {
      resources[img.uri] = new Uint8Array()
      continue
    }
    if (!converted.has(key))
      converted.set(
        key,
        await sharp(files.get(key))
          .resize({ width: 2048, withoutEnlargement: true })
          .webp({ quality: 90 })
          .toBuffer(),
      )
    resources[img.uri] = converted.get(key)
    img.mimeType = 'image/webp'
  }
  const part = await io.readJSON({ json, resources })
  for (const texture of part.getRoot().listTextures()) texture.setMimeType('image/webp').setURI('')
  const map = mergeDocuments(doc, part)
  const s = map.get(part.getRoot().listScenes()[0])
  scene.addChild(s.listChildren()[0])
  s.dispose()
}
doc.createExtension(EXTTextureWebP).setRequired(true)
await doc.transform(prune({ keepAttributes: true }), dedup(), unpartition())
const data = await io.writeBinary(doc)
const result = await validator.validateBytes(data)
console.log(
  modules.length,
  'modules',
  converted.size,
  'textures',
  data.length,
  'bytes',
  result.issues.numErrors,
  'errors',
  result.issues.numWarnings,
  'warnings',
)
if (result.issues.numErrors) {
  console.error(result.issues.messages.filter((m) => m.severity === 0).slice(0, 4))
  process.exit(1)
}
writeFileSync('client/public/maps/rift.glb', data)
