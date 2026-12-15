// The stock GLB batches every freight stack into the dock's material groups.
// Extract only triangles entirely inside a cargo volume, leaving the deck and hull intact.
import * as T from 'three'
import { BOXES, cargo } from '@killpot/shared'

export function separateCargo(map: T.Object3D) {
  const toggles: ((active: boolean) => void)[] = []
  const volumes = BOXES.filter(b => cargo(b.name) && !b.name.startsWith('crate_step_'))
    .map(({ min, max }) => new T.Box3(new T.Vector3(...min), new T.Vector3(...max)).expandByScalar(0.095))
  map.updateMatrixWorld(true)
  const point = new T.Vector3()
  let removed = 0
  map.traverse(child => {
    if (!(child instanceof T.Mesh)) return
    const g: T.BufferGeometry = child.geometry
    const vertex = g.getAttribute('position')
    const src = g.index
    const above = new Uint8Array(vertex.count)
    const tags = new Int8Array(vertex.count)
    for (let i = 0; i < vertex.count; i++) {
      point.fromBufferAttribute(vertex, i).applyMatrix4(child.matrixWorld)
      if (point.y > 0.038) above[i] = 1
      if (point.y < -0.03 || point.y > 2.7) continue
      tags[i] = 1 + volumes.findIndex(v => v.containsPoint(point))
    }
    const length = src?.count ?? vertex.count
    const indices = []
    for (let i = 0; i < length; i += 3) {
      const a = src ? src.getX(i) : i, b = src ? src.getX(i + 1) : i + 1, c = src ? src.getX(i + 2) : i + 2
      if (tags[a] && tags[a] === tags[b] && tags[a] === tags[c]
        && (above[a] || above[b] || above[c])) removed++
      else indices.push(a, b, c)
    }
    if (indices.length !== length) {
      g.setIndex(indices)
      const stripped = g.index
      toggles.push(active => g.setIndex(active ? stripped : src))
    }
  })
  map.userData.cargoTriangles = removed
  return (active: boolean) => { for (const apply of toggles) apply(active) }
}
