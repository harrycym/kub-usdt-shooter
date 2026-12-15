import * as T from 'three'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import { RIFT } from '@killpot/shared'

const ice = 0x51faff,
  heat = 0xff8536,
  steel = 0x324c62,
  ink = 0x101b2b
const sides = [-1, 1]
const tone = (x: number) => (x < 0 ? ice : heat)
const pi = Math.PI

// A floor light map from the collision footprints. Blur once, outside the frame loop.
function contact() {
  const canvas = document.createElement('canvas')
  canvas.width = 1024
  canvas.height = 768
  const c = canvas.getContext('2d')!
  c.fillStyle = '#fff'
  c.fillRect(0, 0, 1024, 768)
  c.translate(512, 384)
  c.fillStyle = '#838383'
  c.shadowColor = 'black'
  c.shadowBlur = 31
  for (const t of sides) c.fillRect(-186, t * 240 - 55, 372, 110)
  for (const [spread, shade] of [
    [46, 0.74],
    [15, 0.82],
  ]) {
    c.shadowBlur = spread
    c.shadowColor = 'black'
    c.globalAlpha = shade
    c.fillStyle = 'black'
    c.beginPath()
    for (const { min, max } of RIFT.solids) {
      if (min[1] !== 0) continue
      c.rect(min[0] * 32 - 2, min[2] * 32 - 2, (max[0] - min[0]) * 32 + 4, (max[2] - min[2]) * 32 + 4)
    }
    c.fill()
  }
  const map = new T.CanvasTexture(canvas)
  map.flipY = false
  return map
}

// Local lighting does not change the global probes or materials used by other maps.
function alloy(source: T.MeshStandardMaterial, occlusion: T.Texture) {
  const map = source.map
  if (map) map.anisotropy = 4
  if (source.name === 'M_Light') return new T.MeshBasicMaterial({ color: 0xd8ffff })
  const mat = new T.MeshBasicMaterial({ map, color: source.color, side: T.DoubleSide, alphaTest: 0.45 })
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uContact = { value: occlusion }
    const varyings = 'varying vec3 vWorld; varying vec3 vFace;\n'
    shader.vertexShader =
      varyings +
      shader.vertexShader.replace(
        '#include <project_vertex>',
        `
      #include <project_vertex>
      mat4 m = modelMatrix * instanceMatrix;
      vWorld = (m * vec4(position,1.)).xyz;
      mat3 f = mat3(m);
      vFace = normalize(f * (normal / vec3(dot(f[0],f[0]),dot(f[1],f[1]),dot(f[2],f[2]))));
    `,
      )
    shader.fragmentShader =
      varyings +
      'uniform sampler2D uContact;\n' +
      shader.fragmentShader.replace(
        '#include <opaque_fragment>',
        `
      vec3 p = vWorld;
      vec3 n = normalize(vFace);
      vec3 eye = normalize(cameraPosition - p);
      if(dot(n,eye)<0.) n=-n;
      vec3 blue = vec3(.045,.64,1.);
      vec3 amber = vec3(1.,.24,.038);
      vec3 wing = mix(blue,amber,smoothstep(-4.,4.,p.x));
      float y = max(0.,p.y);
      float rim = pow(1.-max(0.,dot(eye,n)),3.);
      float mid = length(p.xz);
      vec2 tank = vec2(abs(p.x)-12.,p.z);
      vec2 pillar = abs(p.xz)-vec2(5.3,3.6);
      float under = (1.-smoothstep(1.5,2.5,abs(abs(p.z)-7.5))) * (1.-smoothstep(5.,7.,abs(p.x))) * (1.-smoothstep(1.8,2.4,y));
      vec3 key = normalize(vec3(-.55,.83,.42));
      vec3 light = vec3(.48,.61,.8) * (.62 + .42*n.y) + max(0.,dot(n,key)) * vec3(.59,.68,.68);
      float stripe = abs(abs(p.z)-5.62);
      light += wing*(.27+1.7/(1.+dot(pillar,pillar)) + 2.3/(1.+dot(tank,tank)));
      light += vec3(.19,.57,.83) * under;
      light += amber*3.5/(1.+mid*mid*.34);
      light += vec3(.14,.46,.68)*exp(-stripe*1.7);
      light *= .48+.52*smoothstep(.0,.9,y+abs(n.y));
      light *= 1.-.6*smoothstep(5.6,9.4,y);
      vec3 refl = reflect(-eye,n);
      vec2 high = p.xz + refl.xz * ((8.6-p.y)/max(.1,refl.y));
      float gloss = exp(-abs(abs(high.y)-4.)*.7)+.32*exp(-abs(abs(high.x)-11.)*.46);
      float ao = mix(texture2D(uContact, p.xz/vec2(32.,24.)+.5).r,1.,smoothstep(.01,.45,y));
      vec3 metal = pow(outgoingLight,vec3(1.38));
      vec3 brushed = normalize(n - .11*(dFdx(metal.r)*normalize(dFdx(p)) + dFdy(metal.r)*normalize(dFdy(p))));
      vec3 a = vec3(sign(p.x)*5.3,3.0,sign(p.z)*3.6)-p;
      vec3 b = vec3(sign(p.x)*12.,.7,0.)-p;
      vec3 d = vec3(0.,1.92,0.)-p;
      vec3 h = normalize(normalize(a)+eye);
      vec3 edge = normalize(normalize(d)+eye);
      float reflection = pow(max(dot(h,brushed),.0),35.);
      float mirror = pow(max(dot(edge,brushed),.0),32.);
      light = light*vec3(.44,.56,.69);
      light += 6.5*wing*max(dot(n,normalize(a)),0.)/(1.+dot(a,a));
      light += 7.2*wing*max(dot(n,normalize(b)),0.)/(1.+dot(b,b));
      light += 8.5*amber*max(dot(n,normalize(d)),0.)/(1.+dot(d,d));
      vec3 sheen = (.08+.48*rim)*(.32+metal)*gloss*vec3(.51,.79,1.)*max(0.,refl.y);
      sheen += (.04+.12*rim)*wing*exp(-abs(abs(p.x)-5.3)*1.6);
      sheen += .74*wing*reflection/(1.+.052*dot(a,a)) + .97*amber*mirror/(1.+.039*dot(d,d));
      sheen += vec3(.14,.45,.55)*exp(-stripe*4.9)*exp(-abs(y-2.5)*2.);
      outgoingLight = (metal*light + sheen + .032*rim*vec3(.35,.66,1.))*(.095+.905*ao);
      #include <opaque_fragment>
    `,
      )
  }
  return mat
}

function sign(west: boolean) {
  const c = document.createElement('canvas')
  c.width = 1024
  c.height = 256
  const ctx = c.getContext('2d')!
  const accent = west ? '#62fbff' : '#ff943f'
  ctx.fillStyle = '#07131e'
  ctx.fillRect(0, 0, 1024, 256)
  ctx.fillStyle = accent
  ctx.fillRect(0, 0, 246, 256)
  ctx.font = '1000 222px Arial'
  ctx.fillStyle = '#061221'
  ctx.fillText(west ? 'A' : 'B', 41, 209)
  ctx.fillStyle = '#e9fbff'
  ctx.font = '900 124px Arial'
  ctx.fillText(west ? 'CRYO' : 'FUSION', 290, 145)
  ctx.fillStyle = accent
  ctx.font = 'bold 40px monospace'
  ctx.fillText(west ? '01  /  STORAGE' : '02  /  REACTOR', 297, 209)
  for (let i = 0; i < 4; i++) ctx.fillRect(900 + i * 25, 40, 12, 171)
  const map = new T.CanvasTexture(c)
  map.colorSpace = T.SRGBColorSpace
  map.anisotropy = 4
  return new T.MeshBasicMaterial({ map })
}

// One instance batch per primitive. All dimensions, including the stair runs, are in metres.
function assemble(library: T.Group, glow: T.Texture) {
  const lab = new T.Group()
  lab.add(skyline())
  const shadow = contact()
  const cube = new T.BoxGeometry()
  const disk = new T.CylinderGeometry(0.5, 0.5, 1, 32)
  const solid = new T.MeshBasicMaterial()
  const painted = alloy(new T.MeshStandardMaterial(), shadow)
  const sheets = new Map<T.Material, T.Material>()
  const batches = new Map<
    string,
    { mesh: T.BufferGeometry; mat: T.Material; poses: T.Matrix4[]; colors: number[] }
  >()
  const unit = new T.Object3D()
  const batch = (mesh: T.BufferGeometry, mat: T.Material, pose: T.Matrix4, color: number) => {
    const key = mesh.uuid + mat.uuid
    let b = batches.get(key)
    if (!b) {
      b = { mesh, mat, poses: [], colors: [] }
      batches.set(key, b)
    }
    b.poses.push(pose.clone())
    b.colors.push(color)
  }
  function block(
    x: number,
    y: number,
    z: number,
    w: number,
    h: number,
    d: number,
    color: number,
    lit = false,
    shape: T.BufferGeometry = cube,
    yaw = 0,
  ) {
    unit.position.set(x, y, z)
    unit.scale.set(w, h, d)
    unit.rotation.set(0, yaw, 0)
    unit.updateMatrix()
    batch(shape, lit ? solid : painted, unit.matrix, color)
  }
  function fit(
    name: string,
    x: number,
    y: number,
    z: number,
    w: number,
    h: number,
    d: number,
    yaw = 0,
    flip = false,
  ) {
    const original = library.getObjectByName(name)
    if (!original) throw Error('Unknown Rift module ' + name)
    const part = new T.Group()
    const model = original.clone()
    model.rotation.set(0, yaw, flip ? pi : 0)
    part.add(model)
    const bounds = new T.Box3().setFromObject(part, true)
    const extent = bounds.getSize(new T.Vector3())
    model.position.sub(bounds.getCenter(new T.Vector3()))
    part.position.set(x, y, z)
    part.scale.set(w / (extent.x || 1), h && extent.y > 0.0001 ? h / extent.y : 1, d / (extent.z || 1))
    part.updateMatrixWorld(true)
    return part
  }
  function put(...args: Parameters<typeof fit>) {
    const part = fit(...args)
    part.traverse((m) => {
      if (!(m instanceof T.Mesh) || m.material.name === 'M_Glass') return
      if (!sheets.has(m.material)) sheets.set(m.material, alloy(m.material, shadow))
      batch(m.geometry, sheets.get(m.material)!, m.matrixWorld, 0xffffff)
    })
  }
  function flare(x: number, y: number, z: number, size: number, color: number, opacity = 0.32) {
    const s = new T.Sprite(
      new T.SpriteMaterial({
        map: glow,
        color,
        depthWrite: false,
        blending: T.AdditiveBlending,
        transparent: true,
        opacity,
      }),
    )
    s.position.set(x, y, z)
    s.scale.setScalar(size)
    lab.add(s)
  }
  // A sealed pressure hull and two service galleries with a separate upper window band.
  for (let x = -14; x < 16; x += 4) {
    for (let z = -10; z < 12; z += 4) {
      const floor = Math.abs(z) === 6 ? 'DarkPlates' : Math.abs(x) === 2 ? 'CenterPlate' : '3Plates'
      put('Platform_' + floor, x, 0, z, 4, 0, 4, pi / 2)
      put('Platform_DarkPlates', x, 9, z, 4, 0, 4, 0, true)
    }
  }
  for (const s of sides) {
    const c = tone(s)
    const plaque = sign(s < 0)
    for (const t of sides) {
      const panel = new T.Mesh(new T.PlaneGeometry(5.6, 1.4), plaque)
      panel.position.set(10 * s, 4.75, 11.73 * t)
      if (t > 0) panel.rotation.y = pi
      lab.add(panel)
      block(10 * s, 4.75, 11.82 * t, 5.85, 1.6, 0.14, ink)
      block(10 * s, 3.93, 11.71 * t, 5.7, 0.035, 0.04, c, true)
    }
    for (const end of [true, false]) {
      const span = end ? 12 : 16
      const yaw = end ? (s < 0 ? 0 : pi) : (s * pi) / 2
      for (let u = -span + 2; u < span; u += 4) {
        function wall(name: string, height: number, depth: number, y: number) {
          const v = s * ((end ? 16 : 12) + depth / 2 - 0.04)
          put(name, end ? v : u, y, end ? u : v, end ? depth : 4, height, end ? 4 : depth, yaw)
        }
        wall('WallAstra_Straight', 3.6, 0.94, 1.8)
        wall('WallWindow_Straight', 2.55, 0.34, 4.875)
        wall('WallBand_Straight', 2.85, 0.34, 7.575)
        const v = s * (end ? 16.99 : 12.99)
        block(end ? v : u, 1.8, end ? u : v, end ? 0.15 : 4, 3.6, end ? 4 : 0.15, ink)
        block(end ? v : u, 7.57, end ? u : v, end ? 0.15 : 4, 2.85, end ? 4 : 0.15, ink)
        const sideColor = end ? c : tone(u)
        for (const y of [0.25, 3.48, 6.28]) {
          const edge = (end ? 15.94 : 11.94) * s
          block(end ? edge : u, y, end ? u : edge, end ? 0.1 : 3.75, 0.048, end ? 3.75 : 0.1, sideColor, true)
        }
        const a = (end ? 15.98 : 11.98) * s
        block(end ? a : u - 2, 4.5, end ? u - 2 : a, 0.24, 9, 0.24, steel)
      }
    }
    for (const t of sides) {
      const yaw = (-s * pi) / 2
      put('Door_Frame_A', s * 15.93, 1.74, t * 7.5, 0.32, 3.48, 4.15, yaw)
      for (const q of sides) put('Door_Simple', s * 15.88, 1.42, t * 7.5 + q * 0.84, 0.12, 2.84, 1.67, yaw * q)
      block(s * 15.79, 1.36, t * 7.5, 0.04, 2.56, 0.05, c, true)
      block(s * 15.78, 3.15, t * 7.5, 0.04, 0.09, 2.3, c, true)
      put('Prop_Fan_Small', s * 10, 8.73, t * 7.5, 3.85, 0.5, 3.85, 0, true)
      put('Prop_Light_Wide', s * 6, 8.36, t * 4, 3.2, 0.3, 0.72)
      block(s * 6, 8.22, t * 4, 2.91, 0.07, 0.49, 0xc7faff, true)
      // Recessed floor route markers and short luminous chevrons at the stair entrances.
      block(s * 10.8, 0.008, t * 5.35, 9.6, 0.014, 0.068, c, true)
      block(s * 10.8, 0.008, t * 9.6, 9.6, 0.014, 0.068, c, true)
      for (let j = 0; j < 3; j++)
        for (const q of sides)
          block(s * (10.7 + j * 0.52), 0.012, t * 7.5 + q * 0.43, 0.19, 0.018, 1.04, c, true, cube, s * q * 0.52)
    }
    block(0, 8.6, s * 4, 32, 0.45, 0.87, ink)
    block(0, 8.36, s * 4, 31, 0.048, 0.12, 0x83f8ff, true)
    block(s * 11, 8.75, 0, 0.92, 0.45, 24, steel)
    block(s * 11, 8.49, 0, 0.18, 0.12, 23.5, c, true)
  }

  const specimens: { part: T.Group; y: number }[] = []
  function vessel(x: number, h: number) {
    const main = x === 0
    const color = main ? 0xffb331 : tone(x)
    const top = main ? h : 5.7
    const radius = 1.18
    for (const y of [0.2, top - 0.2]) {
      block(x, y, 0, 2.6, 0.4, 2.6, steel, false, disk)
      block(x, y, 0, 2.61, 0.066, 2.61, color, true, disk)
      block(x, y + (y < 1 ? 0.19 : -0.19), 0, 2.36, 0.1, 2.36, main ? 0xffd456 : color, true, disk)
    }
    if (!main) put('Column_Round', x, (h + top) / 2, 0, 2.45, h - top, 2.45)
    for (const r of sides)
      for (const q of sides) {
        block(x + 1.05 * r, top / 2, 1.05 * q, 0.28, top, 0.28, steel)
        block(x + 1.05 * r, top / 2, 1.2 * q, 0.074, top * 0.84, 0.04, color, true)
        block(x + 1.2 * r, top / 2, 1.05 * q, 0.04, top * 0.84, 0.074, color, true)
      }
    const glass = new T.Mesh(
      new T.CylinderGeometry(radius, radius, top - 0.72, 40, 1, true),
      new T.ShaderMaterial({
        uniforms: { tint: { value: new T.Color(color) } },
        transparent: true,
        depthWrite: false,
        blending: T.AdditiveBlending,
        vertexShader: `varying vec3 vN,vE;varying vec2 vUv;void main(){
        vec4 p=modelViewMatrix*vec4(position,1.);
        vUv=uv;vN=normalMatrix*normal;vE=-p.xyz;gl_Position=projectionMatrix*p;}`,
        fragmentShader: `varying vec3 vN,vE;varying vec2 vUv;uniform vec3 tint;void main(){
        float edge=pow(1.-clamp(dot(normalize(vN),normalize(vE)),0.,1.),2.);
        float stripe=pow(abs(2.*vUv.y-1.),6.);
        gl_FragColor=vec4(tint,.065+.6*edge+.46*stripe+.055*step(.92,fract(vUv.y*43.)));
        #include <colorspace_fragment>
      }`,
      }),
    )
    glass.position.set(x, top / 2, 0)
    lab.add(glass)
    const part = main
      ? fit('Alien_Oculichrysalis', 0, 1.18, 0, 0.81, 1.31, 0.81)
      : fit('Alien_Cyclop', x, top / 2, 0, 1.6, 3.12, 1.8)
    part.traverse((m) => {
      if (!(m instanceof T.Mesh)) return
      const eyes = m.material.name.includes('Eyes')
      m.material = eyes
        ? new T.MeshBasicMaterial({ color: 0xfff198 })
        : new T.MeshStandardMaterial({
            color: main ? 0xff6732 : 0x64bed8,
            emissive: main ? 0x912108 : 0x093753,
            roughness: 0.29,
            metalness: 0.17,
            vertexColors: !!m.geometry.attributes.color,
          })
    })
    specimens.push({ part, y: part.position.y })
    lab.add(part)
    flare(x, 0.55, 0, 5, color, 0.44)
    flare(x, top - 0.42, 0, 4, color, 0.36)
  }
  for (const { name, min, max } of RIFT.solids) {
    const [x, y, z] = min.map((v, i) => (v + max[i]) / 2)
    const [w, h, d] = min.map((v, i) => max[i] - v)
    const s = Math.sign(x),
      t = Math.sign(z),
      c = tone(x)
    if (name.startsWith('tank') || name === 'sample') vessel(x, h)
    if (name.startsWith('post')) {
      put('Column_Hollow', x, y, z, w, h, d)
      for (const level of [0.3, 2.81, 3.01, 6.7, 8.2]) {
        block(x, level, z, w + 0.06, 0.17, d + 0.06, ink, false, disk)
        block(x, level, z, w + 0.08, 0.064, d + 0.08, c, true, disk)
      }
      flare(x, 2.9, z, 3, c)
    }
    if (name.startsWith('case') || name.startsWith('cargo')) {
      put(name.startsWith('case') ? 'Prop_Crate4' : 'Prop_Crate3', x, y, z, w, h, d, (s * pi) / 2)
      block(x, h - 0.12, z, w - 0.018, 0.032, d - 0.018, c, true)
    }
    if (name.startsWith('rail')) {
      block(x, y, z, w, h, d, steel)
      block(x, max[1] - 0.05, z, w, 0.095, d + 0.01, c, true)
      block(x, y, z, w * 0.86, 0.26, d + 0.016, ink)
      for (let j = -3; j <= 3; j++) block(x + j * 0.31, y, z, 0.13, 0.12, d + 0.03, c, true)
    }
    if (name.startsWith('deck')) {
      // Recessed panels on the underside and along the stairwell bulkheads.
      for (const a of sides) {
        put('WallBand_Straight', a * 5.97, 1.09, z, 0.06, 2.18, d, a > 0 ? pi : 0)
        block(a * 5.93, 1.43, z, 0.044, 0.064, d - 0.05, tone(a), true)
        block(a * 5.93, 0.19, z, 0.044, 0.042, d - 0.05, tone(a), true)
        put('Platform_DarkPlates', a * 3, min[1] - 0.002, z, 6, 0, d, 0, true)
        block(a * 1.43, 0.007, z, 0.045, 0.01, d, tone(a), true)
        for (let j = 0; j < 4; j++) block(a * (1.8 + j * 1.07), min[1] - 0.025, z, 0.08, 0.048, d - 0.04, steel)
      }
      block(x, y - 0.008, z, w, h - 0.016, d, steel)
      for (const i of [-4, 0, 4]) put('Platform_X', i, max[1], z, 4, 0, d)
      for (const a of sides) {
        block(x, y, z + (a * d) / 2, w, 0.075, 0.05, ice, true)
        block(x, min[1] - 0.018, z + a * 1.35, w - 0.08, 0.036, 0.2, 0x73efff, true)
        block(x, max[1] + 0.008, z + a * 1.62, w, 0.014, 0.064, 0xffb32d, true)
      }
    }
    if (name.startsWith('step')) {
      // The original stairs include overhanging lips. Back the sides with the exact risers.
      block(x, y - 0.055, z, w, h - 0.11, d - 0.04, ink)
      block(x + s * (w / 2 - 0.081), h - 0.021, z, 0.055, 0.05, d - 0.18, c, true)
      if (name.endsWith('11')) put('Platform_Stairs_4Wide', s * 8, 1.325, z, 4, 2.65, 3.6, (s * pi) / 2)
    }
  }
  for (const { mesh, mat, poses, colors } of batches.values()) {
    const instances = new T.InstancedMesh(mesh, mat, poses.length)
    for (const [i, m] of poses.entries()) {
      instances.setMatrixAt(i, m)
      instances.setColorAt(i, new T.Color(colors[i]))
    }
    lab.add(instances)
  }

  const ring = new T.Group()
  for (let i = 0; i < 3; i++) {
    const r = 2.1 + i * 0.42
    const hoop = new T.Mesh(
      new T.TorusGeometry(r, i === 1 ? 0.26 : 0.056, 8, 72),
      new T.MeshBasicMaterial({ color: i === 1 ? steel : ice }),
    )
    hoop.rotation.x = pi / 2
    ring.add(hoop)
  }
  ring.position.y = 7.8
  lab.add(ring)
  const geometry = new T.BufferGeometry()
  const points = new Float32Array(192 * 3)
  const seeds = new Float32Array(192)
  for (let i = 0; i < 192; i++) {
    const a = i * 2.39996,
      radius = 0.75 + (0.33 * (i % 5)) / 5
    points[i * 3] = 12 * ((i % 3) - 1) + radius * Math.cos(a)
    points[i * 3 + 2] = radius * Math.sin(a)
    seeds[i] = (i * 0.35473) % 1
  }
  geometry.setAttribute('position', new T.BufferAttribute(points, 3))
  const bubbles = new T.Points(
    geometry,
    new T.PointsMaterial({ color: 0xdfffff, size: 0.036, transparent: true, opacity: 0.82, depthWrite: false }),
  )
  bubbles.frustumCulled = false
  lab.add(bubbles)
  function update(time: number) {
    for (const { part, y } of specimens) {
      part.rotation.y =
        (part.position.x > 0 ? -1 : 1) * (1.45 + 0.33 * Math.sin(time * 0.62)) +
        (part.position.x ? 0 : time * 0.46)
      part.position.y = y + Math.sin(time * 1.63 + part.position.x) * 0.098
    }
    for (let i = 0; i < 192; i++)
      points[i * 3 + 1] = 0.45 + ((seeds[i] + time * (0.07 + 0.04 * (i % 5))) % 1) * (i % 3 === 1 ? 1.5 : 4.8)
    geometry.attributes.position.needsUpdate = true
    ring.position.y = 7.8 + Math.sin(time * 0.72) * 0.09
  }
  update(0)
  return { lab, update }
}

export function createRift(glow: T.Texture) {
  const root = new T.Group()
  root.name = 'Rift'
  // Retain solid silhouettes during loading or a failed fetch.
  const hull = new T.InstancedMesh(new T.BoxGeometry(), new T.MeshLambertMaterial(), RIFT.solids.length)
  for (const [i, { min, max }] of RIFT.solids.entries()) {
    const size = min.map((v, j) => max[j] - v)
    const p = min.map((v, j) => (v + max[j]) / 2)
    hull.setColorAt(i, new T.Color(max[1] === 0 ? steel : i % 2 === 0 ? 0x558296 : 0x8d7772))
    hull.setMatrixAt(i, new T.Matrix4().makeScale(size[0], size[1], size[2]).setPosition(p[0], p[1], p[2]))
  }
  root.add(hull)
  let tick: ((t: number) => void) | undefined
  void new GLTFLoader()
    .loadAsync('/maps/rift.glb')
    .then((asset) => {
      const { lab, update } = assemble(asset.scene, glow)
      root.remove(hull)
      hull.dispose()
      hull.geometry.dispose()
      hull.material.dispose()
      root.add(lab)
      tick = update
      root.userData.ready = true
    })
    .catch((error) => console.error('Rift assets unavailable', error))
  return {
    root,
    update(time: number) {
      tick?.(time)
    },
  }
}

// A panoramic dusk skyline seen through the actual openings in the outer hull.
function skyline() {
  const canvas = document.createElement('canvas')
  canvas.width = 4096
  canvas.height = 768
  const c = canvas.getContext('2d')!
  let seed = 121
  const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647
  const sky = c.createLinearGradient(0, 0, 0, 768)
  for (const [u, rgb] of [
    [0, '#040819'],
    [0.27, '#192d63'],
    [0.445, '#5670a4'],
    [0.56, '#e1a8ac'],
    [0.66, '#fbac72'],
    [1, '#070d26'],
  ] as const)
    sky.addColorStop(u, rgb)
  c.fillStyle = sky
  c.fillRect(0, 0, 4096, 768)
  for (let i = 0; i < 3800; i++) {
    c.fillStyle = 'rgba(238,252,255,' + rnd() + ')'
    c.fillRect(4096 * rnd(), 430 * rnd(), 1 + rnd(), 1 + rnd())
  }
  for (const x of [425, 2370]) {
    const haze = c.createRadialGradient(x, 327, 118, x, 327, 269)
    haze.addColorStop(0, '#ffd094')
    haze.addColorStop(0.24, '#ff785863')
    haze.addColorStop(1, '#c56beb00')
    c.fillStyle = haze
    c.fillRect(x - 270, 51, 540, 552)
    const disk = c.createLinearGradient(x - 74, 213, x + 40, 459)
    disk.addColorStop(0, '#111435')
    disk.addColorStop(0.74, '#543859')
    disk.addColorStop(1, '#f69067')
    c.fillStyle = disk
    c.beginPath()
    c.arc(x, 327, 124, 0, pi * 2)
    c.fill()
    c.strokeStyle = '#ffdaab'
    c.lineWidth = 2
    c.stroke()
  }
  for (let layer = 0; layer < 3; layer++) {
    for (let x = 0; x < 4096;) {
      const w = 10 + Math.floor(55 * rnd()),
        y = 510 - Math.pow(rnd(), 3) * 190 + layer * 46
      c.fillStyle = ['#6d5875', '#423956', '#23243e'][layer]
      c.fillRect(x, y, w, 768 - y)
      c.fillRect(x + w * 0.2, y - 6, w * 0.6, 8)
      if (w > 31) {
        c.fillRect(x + w * 0.6, y - 44, 2, 45)
        c.fillStyle = '#ff915e'
        c.fillRect(x + w * 0.6 - 1, y - 45, 4, 3)
      }
      for (let u = 4; u < w - 4; u += 6)
        for (let v = y + 7; v < 622; v += 9)
          if (rnd() < 0.33) {
            c.fillStyle = rnd() < 0.5 ? '#ffe6a8' : '#a6e5ff'
            c.fillRect(x + u, v, 3, 2)
          }
      x += w + 1
    }
  }
  const map = new T.CanvasTexture(canvas)
  map.colorSpace = T.SRGBColorSpace
  const backdrop = new T.Mesh(
    new T.CylinderGeometry(56, 56, 66, 96, 1, true),
    new T.MeshBasicMaterial({ map, side: T.BackSide, fog: false }),
  )
  backdrop.position.y = 13
  return backdrop
}
