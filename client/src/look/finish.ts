import * as T from 'three'

export function panel(w: number, h: number) {
  const canvas = document.createElement('canvas')
  canvas.width = w
  canvas.height = h
  const ctx = canvas.getContext('2d')!
  const map = new T.CanvasTexture(canvas)
  map.colorSpace = T.SRGBColorSpace
  map.anisotropy = 4
  const material = new T.MeshBasicMaterial({
    map,
    transparent: true,
    depthWrite: false,
    toneMapped: false,
    fog: false,
  })
  return { ctx, map, material }
}

export function digits(color: string, hologram: boolean) {
  const { ctx, map, material } = panel(512, 256)
  const mesh = new T.Mesh(new T.PlaneGeometry(2, 1), material)
  let value = -1
  function set(n: number) {
    n = Math.max(0, Math.floor(n))
    if (n === value) return
    value = n
    ctx.clearRect(0, 0, 512, 256)
    if (hologram) {
      const bg = ctx.createLinearGradient(0, 0, 512, 0)
      for (const [at, a] of [
        [0, 0],
        [0.18, 0.74],
        [0.82, 0.74],
        [1, 0],
      ])
        bg.addColorStop(at, 'rgba(24,19,13,' + a + ')')
      ctx.fillStyle = bg
      ctx.fillRect(0, 16, 512, 220)
    }
    ctx.fillStyle = color
    ctx.shadowColor = color
    ctx.shadowBlur = hologram ? 23 : 11
    ctx.textBaseline = 'middle'
    ctx.textAlign = 'center'
    ctx.font = '900 224px monospace'
    ctx.fillText(String(n).padStart(hologram ? 1 : 2, '0'), 256, 133, 420)
    if (hologram) {
      ctx.shadowBlur = 4
      for (const y of [13, 239]) ctx.fillRect(130, y, 252, 3)
      ctx.globalCompositeOperation = 'destination-out'
      ctx.fillStyle = 'rgba(0,0,0,.24)'
      for (let y = 0; y < 256; y += 5) ctx.fillRect(0, y, 512, 1)
      ctx.globalCompositeOperation = 'source-over'
    }
    map.needsUpdate = true
  }
  set(0)
  return { mesh, set }
}

export function glowTexture() {
  const { ctx, map, material } = panel(128, 128)
  const g = ctx.createRadialGradient(64, 64, 0, 64, 64, 64)
  for (const [stop, a] of [
    [0, 1],
    [0.14, 0.57],
    [0.38, 0.17],
    [0.78, 0.035],
    [1, 0],
  ])
    g.addColorStop(stop, 'rgba(255,255,255,' + a + ')')
  ctx.fillStyle = g
  ctx.fillRect(0, 0, 128, 128)
  material.dispose()
  return map
}

// Tileable value noise at five wavelengths. R stores fine relief, G stores
// roughness, B stores the broad stains. Sample all three from the same tile.
export function steel() {
  let seed = 76237
  const rand = () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296
  const size = 512
  const data = new Uint8Array(size * size * 4)
  const stain = new Float32Array(size * size)
  for (const cells of [4, 8, 16, 32, 64]) {
    const grid = Float32Array.from({ length: cells * cells }, () => rand() - 0.5)
    const sample = (x: number, y: number) => grid[(y % cells) * cells + (x % cells)]
    for (let i = 0; i < stain.length; i++) {
      const a = ((i % size) * cells) / size,
        b = (Math.floor(i / size) * cells) / size
      const x = Math.floor(a),
        y = Math.floor(b)
      const u = a - x,
        v = b - y
      stain[i] +=
        ((1 - v) * ((1 - u) * sample(x, y) + u * sample(x + 1, y)) +
          v * ((1 - u) * sample(x, y + 1) + u * sample(x + 1, y + 1))) /
        Math.sqrt(cells)
    }
  }
  let grain = 0
  for (let i = 0; i < stain.length; i++) {
    if (i % size === 0) grain = rand() - 0.5
    const n = rand() - 0.5
    data[i * 4] = 128 + n * 40 + grain * 13
    data[i * 4 + 1] = T.MathUtils.clamp(163 + stain[i] * 162 + n * 43, 36, 255)
    data[i * 4 + 2] = T.MathUtils.clamp(208 + stain[i] * 55 + n * 22 + grain * 9, 90, 255)
    data[i * 4 + 3] = 255
  }
  for (let i = 0; i < 1400; i++) {
    const x = rand() * size,
      y = rand() * size,
      dx = rand() * 2 - 1,
      k = rand() ** 4 * 43
    for (let d = 0; d < k; d++) {
      const p = 4 * ((Math.floor(y + d) % size) * size + (Math.floor(x + dx * d + size) % size))
      data[p] = 192
      data[p + 1] = 107
      data[p + 2] = rand() > 0.2 ? 241 : 76
    }
  }
  const tex = new T.DataTexture(data, size, size)
  tex.wrapS = tex.wrapT = T.RepeatWrapping
  tex.minFilter = T.LinearMipmapLinearFilter
  tex.magFilter = T.LinearFilter
  tex.generateMipmaps = true
  tex.anisotropy = 4
  tex.needsUpdate = true
  return tex
}

export function surface(root: T.Object3D, detail: T.Texture, light?: T.Texture) {
  const mats = new Set<T.MeshStandardMaterial>()
  root.traverse((child) => {
    if (!(child instanceof T.Mesh)) return
    const m = child.material as T.MeshStandardMaterial
    // Once per material: a map in rings (rings.ts) hands later rings the materials ring 1 already has.
    if (!m.isMeshStandardMaterial || mats.has(m) || m.userData.finished) return
    mats.add(m)
    m.userData.finished = true
    if (m.emissive.getHex()) {
      m.emissiveIntensity = m.name === 'pot' ? 1.7 : 2.9
      return
    }
    if (m.name === 'glass') {
      m.transparent = true
      m.opacity = 0.46
      m.depthWrite = false
      m.roughness = 0.145
      m.metalness = 0.32
    }
    if (light) {
      m.lightMap = light
      m.lightMapIntensity = 3.6
    }
    m.metalness *= 0.69
    m.roughness = Math.min(0.92, m.roughness * 1.54)
    if (m.name === 'deck') {
      m.roughness = 0.47
      m.metalness = 0.55
    }
    m.roughnessMap = detail
    m.bumpScale = light ? 0.00185 : 0.00028
    m.customProgramCacheKey = () => (m.name === 'deck' ? 'deck' : light ? 'plating' : 'gauntlet')
    m.onBeforeCompile = (shader) => {
      shader.fragmentShader = shader.fragmentShader.replace(
        '#include <color_fragment>',
        `
        #include <color_fragment>
        float patina = texture2D(roughnessMap,vRoughnessMapUv).b;
        diffuseColor.rgb *= vec3(.94,1.,.98) * (patina * 1.15 - .12);
      `,
      )
      if (m.name === 'deck') {
        // Mirror the finite overhead strips at the correct parallax on the
        // wet floor. One grid lookup covers both halls, with no screen pass.
        shader.vertexShader =
          'varying vec3 deckPoint;\n' +
          shader.vertexShader.replace(
            '#include <project_vertex>',
            `
          #include <project_vertex>
          deckPoint=(modelMatrix*vec4(transformed,1.)).xyz;
        `,
          )
        shader.fragmentShader =
          'varying vec3 deckPoint;\n' +
          shader.fragmentShader
            .replace(
              '#include <roughnessmap_fragment>',
              `
          #include <roughnessmap_fragment>
          float damp = 1. - smoothstep(.4,.76,texture2D(roughnessMap,deckPoint.xz*.125).g);
          roughnessFactor=mix(roughnessFactor,.115,damp*.87);
          diffuseColor.rgb*=1.-.29*damp;
        `,
            )
            .replace(
              '#include <opaque_fragment>',
              `
          #ifdef USE_ENVMAP
            vec3 eye=cameraPosition-deckPoint;
            vec2 ceiling=deckPoint.xz-eye.xz*(6.19-deckPoint.y)/max(.05,eye.y);
            float col=clamp(floor((abs(ceiling.x)-5.)/2.4+.5),0.,5.);
            float across=abs(abs(ceiling.x)-(5.+col*2.4));
            vec4 rows=abs(ceiling.y-vec4(-6.9,-1.8,3.6,7.32));
            float along=min(min(rows.x,rows.y),min(rows.z,rows.w));
            float blur=.16+roughnessFactor*2.9;
            vec2 miss=max(vec2(across,along)-vec2(.225,1.27),0.);
            float gleam=exp(-dot(miss,miss)/(blur*blur));
            float facing=clamp(normalize(eye).y,0.,1.);
            float fresnel=.045+.955*pow(1.-facing,5.);
            float sameHall=step(16.,ceiling.x*deckPoint.x);
            outgoingLight+=vec3(.77,.98,1.)*gleam*fresnel*sameHall*(.18+1.5*damp)*(.12/blur);
          #endif
          #include <opaque_fragment>
        `,
            )
      }
      if (!light) {
        // Fixed soft boxes in view space keep the tool legible at any heading.
        shader.fragmentShader = shader.fragmentShader.replace(
          '#include <opaque_fragment>',
          `
          vec3 key = normalize(vec3(-.45,.84,.3));
          float edge = pow(1.-max(0., dot(normal,normalize(vViewPosition))),3.);
          float spec = pow(max(0.,dot(normal,normalize(key+normalize(vViewPosition)))),16.);
          outgoingLight += diffuseColor.rgb * (.28 + .97*max(0.,dot(normal,key)));
          outgoingLight += vec3(.57,.81,.84) * (.15*edge + .52*spec);
          #include <opaque_fragment>
        `,
        )
      }
    }
  })
  return (high: boolean, reflection?: T.Texture) => {
    for (const m of mats) {
      if (m.emissive.getHex()) continue
      m.bumpMap = high ? detail : null
      m.envMap = high && reflection ? reflection : null
      m.envMapIntensity = m.name === 'deck' ? 1.01 : 0.24
      m.needsUpdate = true
    }
  }
}

export function environment(scene: T.Scene, renderer: T.WebGLRenderer) {
  scene.background = new T.Color(0x0c191b)
  scene.fog = new T.FogExp2(0x456267, 0.027)
  const key = new T.DirectionalLight(0xeaffff, 0.59)
  key.position.set(-3, 8, 4)
  // A constant diffuse irradiance term for unbaked actors, including mobile.
  const probe = new T.LightProbe()
  probe.sh.coefficients[0].set(0.89, 1.02, 1.0)
  probe.sh.coefficients[1].set(0.29, 0.37, 0.39)
  scene.add(probe)
  let target: T.WebGLCubeRenderTarget | undefined
  let capture: T.CubeCamera | undefined
  let first: { shown: Map<T.Object3D, boolean>; fog: T.Scene['fog']; background: T.Scene['background'] } | undefined
  // again: the map, once its last ring is in (rings.ts). Take the reflection again exactly as the first time
  // (same objects, fog and sky: no players, gun, tracers or other map), plus the rings that have arrived.
  return (high: boolean, again?: T.Object3D) => {
    if (!high) {
      scene.remove(key)
      return
    }
    scene.add(key)
    if (!target) {
      target = new T.WebGLCubeRenderTarget(128, {
        generateMipmaps: true,
        minFilter: T.LinearMipmapLinearFilter,
      })
      capture = new T.CubeCamera(0.08, 70, target)
      capture.position.set(-8, 1.65, 0)
      const shown = new Map<T.Object3D, boolean>()
      scene.traverse((o) => shown.set(o, o.visible))
      first = { shown, fog: scene.fog, background: scene.background }
      capture.update(renderer, scene)
    } else if (again && capture && first) {
      const arrived = new Set<T.Object3D>()
      again.traverse((o) => { if (!first!.shown.has(o)) arrived.add(o) })
      const now: [T.Object3D, boolean][] = []
      scene.traverse((o) => now.push([o, o.visible]))
      for (const [o] of now) if (!arrived.has(o)) o.visible = !(o as T.Camera).isCamera && (first.shown.get(o) ?? false)
      const { fog, background } = scene
      scene.fog = first.fog
      scene.background = first.background
      capture.update(renderer, scene)
      scene.fog = fog
      scene.background = background
      for (const [o, visible] of now) o.visible = visible
    }
    return target.texture
  }
}
