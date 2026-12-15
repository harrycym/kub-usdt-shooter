import * as T from 'three'
import { detailPass } from './details'
import { panel } from './finish'

function stencils(scene: T.Object3D) {
  for (const side of [-1, 1]) {
    const { ctx, material } = panel(768, 384)
    const letter = side === -1 ? 'A' : 'B'
    ctx.fillStyle = '#203536'
    ctx.fillRect(19, 51, 14, 280)
    ctx.fillRect(741, 51, 8, 280)
    ctx.font = '900 296px sans-serif'
    ctx.textAlign = 'center'
    ctx.fillText(letter, 297, 292)
    ctx.font = '900 41px monospace'
    ctx.fillText('DECK', 556, 125)
    ctx.font = '900 115px monospace'
    ctx.fillText('07', 556, 237)
    for (let i = 0; i < 15; i++) ctx.fillRect(469 + i * 12, 265, 3 + (i % 6), 28)
    material.opacity = 0.82
    material.depthTest = true
    material.polygonOffset = true
    material.polygonOffsetFactor = -1
    for (const z of [-3.75, 3.75]) {
      const sign = new T.Mesh(new T.PlaneGeometry(1.81, 0.905), material)
      sign.position.set(4.084 * side, 1.63, z)
      sign.rotation.y = (side * Math.PI) / 2
      scene.add(sign)
    }
  }
}

// Two jointed loaders opposite the windows. All moving parts are outside play.
function loaders(scene: T.Object3D) {
  const parts = new T.InstancedMesh(
    new T.CylinderGeometry(0.5, 0.5, 1, 10),
    new T.MeshStandardMaterial({ color: 0x6a797b, metalness: 0.42, roughness: 0.37 }),
    60,
  )
  parts.frustumCulled = false
  scene.add(parts)
  const m = new T.Object3D(),
    axis = new T.Vector3(0, 1, 0),
    d = new T.Vector3()
  const paint = new T.Color()
  const segment = (a: T.Vector3, b: T.Vector3, r: number, c: number) => {
    d.subVectors(b, a)
    m.position.lerpVectors(a, b, 0.5)
    m.scale.set(r, d.length(), r)
    m.quaternion.setFromUnitVectors(axis, d.normalize())
    m.updateMatrix()
    parts.setColorAt(parts.count, paint.setHex(c))
    parts.setMatrixAt(parts.count++, m.matrix)
  }
  function update(time: number) {
    parts.count = 0
    for (const s of [-1, 1]) {
      for (const j of [-1, 1]) {
        const z = j * 4.7
        const x = s * 19.9
        const t = time * 0.35 + s + j
        const a = new T.Vector3(x, 7, z - 2)
        const b = new T.Vector3(x, 3.7 + 0.42 * Math.cos(t), z - 1.2 + 0.56 * Math.sin(t))
        const c = new T.Vector3(x, 2.9 + Math.sin(t * 0.81), z + 1.6 + 0.58 * Math.sin(t))
        segment(a, b, 0.69, 0xc1d2cf)
        segment(b, c, 0.52, 0x213438)
        segment(b.clone().lerp(c, 0.08), b.clone().lerp(c, 0.63), 0.65, 0xe8f5f0)
        for (const p of [b, c]) {
          segment(p.clone().setX(x - 0.48), p.clone().setX(x + 0.48), 0.9, 0x223435)
          segment(p.clone().setX(x - 0.51), p.clone().setX(x + 0.51), 0.57, 0xbdede8)
        }
        for (const v of [-1, 1]) {
          const end = c.clone().add(new T.Vector3(0, -0.74, v * 0.57))
          segment(c, end, 0.21, 0x98a6a5)
          segment(end, end.clone().add(new T.Vector3(0, -0.55, -v * 0.26)), 0.17, 0xbfcac8)
        }
      }
    }
    parts.instanceMatrix.needsUpdate = true
  }
  update(0)
  return update
}

export function atmosphere(scene: T.Object3D, camera: T.Camera, glow: T.Texture, noise: T.Texture) {
  stencils(scene)
  const details = detailPass(scene, noise, glow)
  const arms = loaders(scene)
  const mist = new T.InstancedMesh(
    new T.PlaneGeometry(),
    new T.ShaderMaterial({
      uniforms: { clock: { value: 0 }, tile: { value: noise } },
      depthWrite: false,
      transparent: true,
      blending: T.AdditiveBlending,
      vertexShader: `
      varying vec2 vUv;
      varying float fade;
      void main(){
        vUv=uv;
        vec4 p=modelViewMatrix*instanceMatrix*vec4(position,1.);
        fade=smoothstep(.25,2.,-p.z)*.16;
        gl_Position=projectionMatrix*p;
      }`,
      fragmentShader: `
      varying vec2 vUv;
      varying float fade;
      uniform float clock;
      uniform sampler2D tile;
      void main(){
        vec2 uv=vUv+vec2(clock*.036,-clock*.012);
        float a=texture2D(tile,uv).g*texture2D(tile,uv*1.8-clock*.04).g;
        float radial=max(0.,1.-4.*dot(vUv-.5,vUv-.5));
        gl_FragColor=vec4(.61,.84,.83,fade*a*radial*radial);
      }`,
    }),
    54,
  )
  const lights = new T.InstancedMesh(
    new T.PlaneGeometry(),
    new T.MeshBasicMaterial({
      color: 0xc8ffff,
      transparent: true,
      depthWrite: false,
      blending: T.AdditiveBlending,
      opacity: 0.22,
      map: glow,
    }),
    96,
  )
  const lamps: T.Vector3[] = []
  for (const side of [-1, 1]) {
    for (let j = 0; j < 6; j++)
      for (const z of [-6.9, -1.8, 3.6, 7.32]) lamps.push(new T.Vector3(side * (5 + j * 2.4), 6.09, z))
    for (let j = 0; j < 18; j++) lamps.push(new T.Vector3(j * 2 - 17, 2.71, 8.83 * side))
  }
  const drops = new T.InstancedMesh(
    new T.PlaneGeometry(),
    new T.MeshBasicMaterial({
      color: 0xd4ffff,
      transparent: true,
      depthWrite: false,
      opacity: 0.51,
    }),
    120,
  )
  for (const m of [lights, mist, drops]) {
    scene.add(m)
    m.frustumCulled = false
  }

  const beam = new T.Mesh(
    new T.CylinderGeometry(1.27, 0.37, 1.55, 48, 1, true),
    new T.ShaderMaterial({
      uniforms: { clock: { value: 0 } },
      transparent: true,
      depthWrite: false,
      blending: T.AdditiveBlending,
      side: T.DoubleSide,
      forceSinglePass: true,
      vertexShader: `
      varying vec2 vUv;
      void main(){vUv=uv;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}`,
      fragmentShader: `
      uniform float clock;
      varying vec2 vUv;
      void main(){
        float pulse=.68+.32*sin(vUv.x*119.38+clock*2.);
        gl_FragColor=vec4(1.,.45,.035,.29*pulse*pow(1.-vUv.y,2.));
      }`,
    }),
  )
  beam.position.y = 3.22
  scene.add(beam)
  const m = new T.Object3D()
  function put(pool: T.InstancedMesh, w: number, h: number) {
    m.scale.set(w, h, 1)
    m.updateMatrix()
    pool.setMatrixAt(pool.count++, m.matrix)
  }
  return (t: number, high: boolean) => {
    arms(t)
    details(t, high)
    mist.material.uniforms.clock.value = t
    beam.material.uniforms.clock.value = t
    lights.count = mist.count = drops.count = 0
    m.quaternion.copy(camera.quaternion)
    for (const p of lamps) {
      if (p.distanceToSquared(camera.position) > (high ? 260 : 91)) continue
      m.position.copy(p)
      put(lights, 4.6, 2.02)
    }
    for (let i = 0; i < (high ? 30 : 14); i++) {
      m.position.set(15 * Math.cos(i * 1.8) + Math.sin(t * 0.29 + i), 0.17, 7.2 * Math.sin(i * 13))
      put(mist, 6, 1.4)
    }
    for (const side of [-1, 1]) {
      for (const z of [-6.42, 3.18]) {
        for (let i = 0; i < (high ? 6 : 3); i++) {
          const age = (t * 0.46 + i / 6) % 1
          m.position.set(side * (11.3 + 0.38 * Math.sin(i + age)), 0.18 + age * 1.36, z + 0.49 * age)
          put(mist, 1.3 + age * 0.8, 1.28 + age * 0.7)
        }
        for (let i = 0; i < (high ? 30 : 11); i++) {
          const age = (t * 0.84 + i * 0.739) % 1
          m.position.set(
            side * (11.3 + 0.23 * Math.cos(i)),
            6.2 - age * age * 6.16,
            z + 0.26 * Math.sin(i * 5),
          )
          put(drops, 0.009, 0.02 + 0.154 * age)
        }
      }
    }
    for (const pool of [mist, lights, drops]) pool.instanceMatrix.needsUpdate = true
  }
}
