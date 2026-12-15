import * as T from 'three'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import { BOXES } from '@killpot/shared'
import { panel } from './finish'

// Tight foot shadows supplement the wider penumbra from the bake. The signed
// distance is in metres, so a small crate and a long wall get the same falloff.
function contacts(scene: T.Object3D) {
  const mesh = new T.InstancedMesh(
    new T.PlaneGeometry(),
    new T.ShaderMaterial({
      depthWrite: false,
      transparent: true,
      vertexShader: `
      varying vec2 local;
      varying vec2 extent;
      void main(){
        extent=vec2(length(instanceMatrix[0].xyz),length(instanceMatrix[1].xyz));
        local=position.xy*extent;
        gl_Position=projectionMatrix*modelViewMatrix*instanceMatrix*vec4(position,1.);
      }`,
      fragmentShader: `
      varying vec2 local;
      varying vec2 extent;
      void main(){
        vec2 q=max(abs(local)-extent*.5+.65,0.);
        float d=length(q);
        gl_FragColor=vec4(.01,.025,.026,.64*exp(-6.7*d)*smoothstep(0.,.14,.65-d));
      }`,
    }),
    BOXES.length,
  )
  const m = new T.Object3D()
  m.rotation.x = -Math.PI / 2
  mesh.count = 0
  for (const box of BOXES) {
    if (box.min[1] > 0.01 || box.name.startsWith('stair_')) continue
    m.position.set((box.min[0] + box.max[0]) / 2, 0.024, (box.min[2] + box.max[2]) / 2)
    m.scale.set(box.max[0] - box.min[0] + 1.3, box.max[2] - box.min[2] + 1.3, 1)
    m.updateMatrix()
    mesh.setMatrixAt(mesh.count++, m.matrix)
  }
  scene.add(mesh)
}

// A single opaque draw call. Both the top plane and the sides use the exact
// bounds of the shared solids, so this also works with the original arena.
function crateSteps(scene: T.Object3D) {
  const { ctx, material } = panel(512, 640)
  material.transparent = false
  material.depthWrite = true
  material.fog = true
  const rect = (color: string, x: number, y: number, w: number, h: number) => {
    ctx.fillStyle = color
    ctx.fillRect(x, y, w, h)
  }
  // Atlas: tread, riser, then the darker side plates.
  rect('#243339', 0, 0, 512, 640)
  rect('#758886', 3, 3, 506, 175)
  rect('#39494c', 13, 8, 486, 152)
  for (let y = 16; y < 153; y += 16) {
    rect('#1c292c', 20, y, 472, 8)
    rect('#697b79', 20, y + 8, 472, 2)
  }
  for (const x of [39, 461]) rect('#becbc0', x, 8, 12, 152)
  rect('#101e24', 0, 186, 512, 256)
  rect('#45595a', 6, 192, 500, 238)
  rect('#253436', 46, 213, 420, 208)
  for (let y = 229; y < 407; y += 21) {
    rect('#121e22', 68, y, 376, 11)
    rect('#586867', 68, y + 11, 376, 2)
  }
  rect('#edac43', 0, 159, 512, 41)
  rect('#ffdb85', 0, 180, 512, 4)
  for (const x of [0, 416]) {
    for (let j = 0; j < 3; j++) {
      for (let i = 0; i < 40; i++) rect('#202828', x + 28 * j + 16 - i * 0.4, 159 + i, 14, 1)
    }
  }
  rect('#526769', 3, 448, 506, 188)
  rect('#253637', 14, 458, 484, 166)
  rect('#24918c', 18, 462, 476, 21)
  for (const x of [24, 474]) {
    for (const y of [212, 254, 286, 508, 595]) {
      rect('#10242a', x - 3, y - 3, 16, 16)
      rect('#90a49e', x, y, 10, 10)
    }
  }
  const parts = BOXES.filter((b) => b.name.startsWith('crate_step_')).map(({ min, max }) => {
    const [w, h, d] = max.map((v, i) => v - min[i])
    const g = new T.BoxGeometry(w, h, d)
    const uv = g.getAttribute('uv')
    const normal = g.getAttribute('normal')
    for (let i = 0; i < uv.count; i++) {
      const top = normal.getY(i) > 0
      const front = normal.getZ(i) > 0
      const start = top ? 2 : front ? 183 : 446
      const span = top ? 179 : front ? h * 252 : 190
      uv.setY(i, 1 - (start + (1 - uv.getY(i)) * span) / 640)
    }
    return g.translate(min[0] + w / 2, min[1] + h / 2, min[2] + d / 2)
  })
  const steps = new T.Mesh(mergeGeometries(parts), material)
  steps.name = 'CrateSteps'
  scene.add(steps)
}

function wayfinding(scene: T.Object3D) {
  // Worn, two-pass floor paint. The central path and both side routes point inward.
  const { ctx, material } = panel(768, 256)
  ctx.strokeStyle = '#b1c7bc'
  ctx.lineWidth = 27
  for (let i = 0; i < 3; i++) {
    const x = i * 118 + 329
    ctx.beginPath()
    ctx.moveTo(x, 44)
    ctx.lineTo(x + 70, 128)
    ctx.lineTo(x, 212)
    ctx.stroke()
  }
  ctx.fillStyle = '#afc7bb'
  for (let i = 0; i < 8; i++) ctx.fillRect(45 + i * 30, 115, 14, 26)
  for (let i = 0; i < 4100; i++)
    ctx.clearRect((i * 151.7) % 768, (i * i * 1.61) % 256, 1 + (i % 5), 1 + (i % 4))
  material.opacity = 0.68
  const arrows = new T.InstancedMesh(new T.PlaneGeometry(2.22, 0.74), material, 10)
  const mark = new T.Object3D()
  arrows.count = 0
  for (const s of [-1, 1]) {
    for (const [x, y, z] of [
      [6.55, 0, 0],
      [9, 0, -7.1],
      [14, 0, 3.78],
      [8.5, 3, 7.5],
      [2, 3, 7.5],
    ]) {
      mark.position.set(s * x, y + 0.049, z)
      mark.rotation.set(-Math.PI / 2, 0, s === 1 ? Math.PI : 0)
      mark.updateMatrix()
      arrows.setMatrixAt(arrows.count++, mark.matrix)
    }
  }
  scene.add(arrows)
}

function pressureGlass(scene: T.Object3D, tile: T.Texture) {
  const windows = new T.InstancedMesh(
    new T.PlaneGeometry(17.96, 4.95),
    new T.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      uniforms: { tile: { value: tile } },
      vertexShader: `
      varying vec2 vUv;
      varying vec3 viewRay;
      void main(){
        vec4 world=modelMatrix*instanceMatrix*vec4(position,1.);
        viewRay=cameraPosition-world.xyz;
        vUv=uv;
        gl_Position=projectionMatrix*viewMatrix*world;
      }`,
      fragmentShader: `
      uniform sampler2D tile;
      varying vec2 vUv;
      varying vec3 viewRay;
      void main(){
        vec2 pane=vec2(fract(vUv.x*6.),vUv.y);
        vec2 edge=min(pane,1.-pane);
        float frame=1.-smoothstep(.0,.095,min(edge.x,edge.y));
        vec2 st=vUv*vec2(8.,1.7);
        float dirt=texture2D(tile,st).g;
        float run=texture2D(tile,st*vec2(6.,.24)).b;
        float gloss=pow(1.-abs(normalize(viewRay).x),3.);
        float a=.084+.12*frame+.19*gloss+.33*max(0.,run-.77)+.1*dirt*frame;
        gl_FragColor=vec4(.47,.71,.73,a);
      }`,
    }),
    2,
  )
  const pane = new T.Object3D()
  for (let i = 0; i < 2; i++) {
    pane.position.set(i === 0 ? -18 : 18, 3.25, 0)
    pane.rotation.y = i === 0 ? Math.PI / 2 : -Math.PI / 2
    pane.updateMatrix()
    windows.setMatrixAt(i, pane.matrix)
  }
  scene.add(windows)
}

export function detailPass(scene: T.Object3D, tile: T.Texture, glow: T.Texture) {
  contacts(scene)
  crateSteps(scene)
  wayfinding(scene)
  pressureGlass(scene, tile)
  const halo = new T.Mesh(
    new T.PlaneGeometry(5.7, 5.7),
    new T.MeshBasicMaterial({
      color: 0xff7e18,
      map: glow,
      transparent: true,
      depthWrite: false,
      blending: T.AdditiveBlending,
      opacity: 0.77,
    }),
  )
  halo.rotation.x = -Math.PI / 2
  halo.position.y = 0.03
  scene.add(halo)
  const iris = new T.Mesh(
    new T.CylinderGeometry(0.55, 0.55, 1.46, 24),
    new T.MeshBasicMaterial({ color: 0x1b2828 }),
  )
  iris.position.y = 1.25
  const coils = new T.InstancedMesh(
    new T.TorusGeometry(0.59, 0.025, 6, 32),
    new T.MeshBasicMaterial({ color: 0xff9e26 }),
    8,
  )
  const m = new T.Object3D()
  m.rotation.x = Math.PI / 2
  for (let i = 0; i < 8; i++) {
    m.position.y = 0.675 + 0.16 * i
    m.updateMatrix()
    coils.setMatrixAt(i, m.matrix)
  }
  scene.add(iris, coils)
  const geo = new T.BufferGeometry()
  const dots = new Float32Array(380 * 3)
  for (let j = 0; j < dots.length; j += 3) {
    dots[j] = Math.sin(j * 33.41) * 16.8
    dots[j + 1] = 0.45 + ((j * 1.7) % 5.4)
    dots[j + 2] = 8.7 * Math.cos(j * 3.97)
  }
  geo.setAttribute('position', new T.BufferAttribute(dots, 3))
  const dust = new T.Points(
    geo,
    new T.PointsMaterial({
      color: 0xc3e6e5,
      map: glow,
      transparent: true,
      depthWrite: false,
      blending: T.AdditiveBlending,
      size: 0.048,
      opacity: 0.45,
    }),
  )
  scene.add(dust)
  return (t: number, high: boolean) => {
    dust.position.set(0.38 * Math.sin(0.28 * t), 0.25 * Math.sin(0.51 * t), 0.18 * Math.cos(0.33 * t))
    geo.setDrawRange(0, high ? 380 : 110)
    halo.material.opacity = 0.69 + 0.08 * Math.sin(2 * t)
  }
}
