// A short, tapered streak follows the animated prop in mount or avatar space.
import { BufferAttribute, BufferGeometry, DoubleSide, Mesh, MeshBasicMaterial, Vector3, type Object3D } from 'three'

const count = 14
const finish = new MeshBasicMaterial({
  vertexColors: true, transparent: true, depthWrite: false, side: DoubleSide, toneMapped: false,
})
finish.forceSinglePass = true

export class Ribbon {
  private readonly geometry = new BufferGeometry()
  private readonly position = new BufferAttribute(new Float32Array(count * 6), 3)
  private readonly tint = new BufferAttribute(new Float32Array(count * 8), 4)
  private readonly mesh = new Mesh(this.geometry, finish)
  private readonly edge = new Vector3()
  private readonly inner = new Vector3()
  private readonly age = new Float32Array(count)
  private size = 0

  constructor(parent: Object3D) {
    const indices = []
    for (let i = 0; i < 2 * (count - 1); i += 2) indices.push(i, i + 1, i + 2, i + 2, i + 1, i + 3)
    this.geometry.setIndex(indices)
    this.geometry.setAttribute('position', this.position)
    this.geometry.setAttribute('color', this.tint)
    this.mesh.frustumCulled = this.mesh.visible = false
    parent.add(this.mesh)
  }

  clear(): void {
    this.size = 0
    this.mesh.visible = false
  }

  dispose(): void { this.geometry.dispose() }

  update(item: Object3D, dt: number, carrier?: Object3D): void {
    const lifespan = carrier ? 0.105 : 0.065
    const prop = item.children[0]
    const length = prop.userData.bladeLength
    if (length) {
      prop.updateMatrix()
      this.edge.set(0, 0, length).applyMatrix4(prop.matrix)
      this.inner.set(0, 0, length * 0.55).applyMatrix4(prop.matrix)
    } else {
      this.edge.set(0.138, 0.16, 0.099)
      this.inner.set(0.052, 0.115, 0.046)
    }
    for (let node: Object3D | undefined = item; node; node = node === item ? carrier : undefined) {
      node.updateMatrix()
      this.edge.applyMatrix4(node.matrix)
      this.inner.applyMatrix4(node.matrix)
    }
    this.size = Math.min(count, this.size + 1)
    for (let j = this.size - 1; j > 0; j--) {
      this.age[j] = this.age[j - 1] + dt
      if (this.age[j] > lifespan) { this.size = j; continue }
      this.position.copyAt(j * 2, this.position, j * 2 - 2)
      this.position.copyAt(j * 2 + 1, this.position, j * 2 - 1)
    }
    this.position.setXYZ(0, this.edge.x, this.edge.y, this.edge.z)
    this.position.setXYZ(1, this.inner.x, this.inner.y, this.inner.z)
    for (let j = 0; j < this.size; j++) {
      const fade = 1 - this.age[j] / lifespan
      this.tint.setXYZW(j * 2, 1, 0.16, 0.075, (carrier ? 0.82 : 0.56) * fade)
      this.tint.setXYZW(j * 2 + 1, 0.57, 0.01, 0.02, 0)
    }
    this.position.needsUpdate = this.tint.needsUpdate = true
    this.geometry.setDrawRange(0, 6 * (this.size - 1))
    this.mesh.visible = this.size > 1
  }
}
