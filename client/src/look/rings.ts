// Big maps come in rings (docs/LOADING.md, made at build time by tools/split-map.mjs): Start waits for
// ring 1 (the fight zone) only. The other rings stream in afterwards, one after another, shown as plain
// blocks until they arrive.
import * as T from 'three'
import type { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'

export type MapPart = { file: string; ring: number; bytes?: number; blocks?: number[][] }

export async function loadRings(loader: GLTFLoader, base: string, parts: MapPart[]) {
  const [first, ...rest] = [...parts].sort((a, b) => a.ring - b.ring)
  if (!first) throw new Error('map has no parts')
  const root = (await loader.loadAsync(base + first.file)).scene
  // three's GLTFLoader makes a copy of a material for geometry with vertex colours, without normals or without
  // tangents (a flipped normal map), all with the same name. So match on the name and those three things.
  const kind = (g: T.BufferGeometry) => `${g.attributes.tangent ? 't' : ''}${g.attributes.color ? 'c' : ''}${g.attributes.normal ? 'n' : ''}`
  const inUse = new Map<string, T.Material>()
  // An unfinished copy of each material as it first came, for a kind that ring 1 didn't have.
  const firsts = new Map<string, { material: T.Material; tangent: boolean }>()
  const remember = (part: T.Object3D) =>
    part.traverse((o) => {
      const mesh = o as T.Mesh
      if (!mesh.isMesh || Array.isArray(mesh.material)) return
      const material = mesh.material
      const key = material.name + '|' + kind(mesh.geometry)
      // A later ring sends a material that an earlier ring already brought without its pictures.
      if (material.userData.ring === 'shared') {
        let known = inUse.get(key)
        const seed = firsts.get(material.name)
        if (!known && seed) {
          const copy = seed.material.clone() as T.MeshStandardMaterial
          copy.vertexColors = !!mesh.geometry.attributes.color
          copy.flatShading = !mesh.geometry.attributes.normal
          if (copy.normalScale && !!mesh.geometry.attributes.tangent !== seed.tangent) copy.normalScale.y *= -1
          inUse.set(key, (known = copy))
        }
        if (known) {
          if (known !== material) material.dispose()
          mesh.material = known
        }
        return
      }
      inUse.set(key, material)
      if (!firsts.has(material.name)) firsts.set(material.name, { material: material.clone(), tangent: !!mesh.geometry.attributes.tangent })
    })
  remember(root)

  // Not a standard material, so the map's finish (finish.ts, surface) leaves the blocks alone.
  const plain = new T.MeshLambertMaterial({ color: 0x2b2733 })
  const cube = new T.BoxGeometry(1, 1, 1)
  const waiting = rest.map((part) => {
    const blocks = part.blocks ?? []
    if (!blocks.length) return undefined
    const mesh = new T.InstancedMesh(cube, plain, blocks.length)
    const at = new T.Vector3(),
      size = new T.Vector3(),
      matrix = new T.Matrix4(),
      none = new T.Quaternion()
    blocks.forEach(([x0, y0, z0, x1, y1, z1], i) => {
      at.set((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2)
      size.set(Math.max(x1 - x0, 0.05), Math.max(y1 - y0, 0.05), Math.max(z1 - z0, 0.05))
      mesh.setMatrixAt(i, matrix.compose(at, none, size))
    })
    mesh.computeBoundingSphere()
    mesh.name = `ring ${part.ring} blocks`
    root.add(mesh)
    return mesh
  })

  // Call once the map's finish is ready. `ready` gets each ring before it shows (finish, shaders).
  async function more(ready: (part: T.Object3D) => Promise<void> | void) {
    for (const [i, part] of rest.entries()) {
      try {
        const scene = (await loader.loadAsync(base + part.file)).scene
        remember(scene)
        await ready(scene)
        root.add(scene)
        const blocks = waiting[i]
        if (blocks) {
          root.remove(blocks)
          blocks.dispose()
        }
      } catch (error) {
        // The blocks stay in its place.
        console.warn('Unable to load ' + part.file, error)
      }
    }
  }
  return { root, more }
}
