// A single, transparent UI canvas for the turntable and its thumbnails.
// Avatar instances share the game's loaded assets. Never dispose their materials.
import { useEffect, useRef, useState } from 'react'
import { Box3, DirectionalLight, Group, HemisphereLight, Mesh, OrthographicCamera, Scene, Vector3, WebGLRenderer } from 'three'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js'
import { CHARACTERS, SKINS, type CharacterId } from '@killpot/shared'
import { Avatar, gunsReady, modelName } from '../game/avatars.ts'
import { TEXT } from './text.ts'

type Choice = { character: CharacterId; skin: number; market: boolean }
type Props = Choice & { snapshot: (id: string, src: string) => void }

function actor(character: CharacterId, skin = 0) {
  return new Avatar({ character, skin, id: 0, color: 0, address: null, bot: false, name: '', kills: 0, deaths: 0, chips: 0 })
}

// The market uses the standalone product files, not the first-person view.
async function products(add: (id: number, model: Group) => void, signal: AbortSignal) {
  const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder)
  const { weapons } = await (await fetch('/models/manifest.json', { signal })).json()
  for (const { id, weapon } of [{ id: 0, weapon: 'gun' }, ...SKINS]) {
    if (signal.aborted || !weapons?.[weapon]?.file) continue
    try {
      const { scene } = await loader.loadAsync('/models/' + weapons[weapon].file)
      const box = new Box3().setFromObject(scene)
      scene.position.sub(box.getCenter(new Vector3()))
      const model = new Group()
      model.add(scene)
      model.scale.setScalar(1 / Math.max(box.getSize(new Vector3()).length(), 0.01))
      add(id, model)
    } catch { /* A missing preview never blocks play. */ }
  }
}

function disposeProduct(product: Group) {
  product.traverse(node => {
    if (!(node instanceof Mesh)) return
    node.geometry.dispose()
    for (const material of [node.material].flat()) {
      material.map?.dispose()
      material.dispose()
    }
  })
}

type PreviewStatus = 'loading' | 'ready' | 'missing'

export function Preview({ character, skin, market, snapshot }: Props) {
  const canvas = useRef<HTMLCanvasElement>(null)
  const choice = useRef<Choice>({ character, skin, market })
  const turn = useRef({ x: 0, offset: 0, held: false })
  const [status, setStatus] = useState<PreviewStatus>('loading')
  useEffect(() => {
    choice.current = { character, skin, market }
    turn.current.offset = 0
  }, [character, skin, market])

  useEffect(() => {
    const el = canvas.current!
    let renderer: WebGLRenderer
    try { renderer = new WebGLRenderer({ canvas: el, alpha: true, antialias: true }) }
    catch { setStatus('missing'); return }
    const scene = new Scene()
    const camera = new OrthographicCamera(-1, 1, 1, -1, 0.01, 20)
    const key = new DirectionalLight(0xf3faff, 2.7)
    key.position.set(-3, 5, 4)
    const rim = new DirectionalLight(0x93ddff, 4)
    rim.position.set(1, 2, -3)
    const edge = new DirectionalLight(0xffad50, 1.5)
    edge.position.set(4, 0.5, 1)
    scene.add(key, rim, edge, new HemisphereLight(0xe4f4ff, 0x657897, 1.35))

    function draw(model: Group, width: number, height: number, y: number, span: number, x = 0) {
      const half = span / 2
      camera.position.set(x, y, 6)
      camera.top = half
      camera.bottom = -half
      camera.right = half * width / height
      camera.left = -camera.right
      camera.updateProjectionMatrix()
      if (el.width !== width || el.height !== height) renderer.setSize(width, height, false)
      scene.add(model)
      renderer.render(scene, camera)
      scene.remove(model)
    }

    const catalog = new Map<number, Group>()
    const abort = new AbortController()
    void products((id, model) => {
      if (abort.signal.aborted) disposeProduct(model)
      else catalog.set(id, model)
    }, abort.signal).catch(() => {})
    const photos = new Set<string>()
    function thumbnail() {
      for (const id of CHARACTERS) {
        // Refresh early portraits once the complete loadout is available.
        const key = id + gunsReady()
        if (photos.has(key) || modelName(id) === 'dummy') continue
        const portrait = actor(id)
        portrait.update(0, 0, 0, 0, Math.PI - 0.46, -0.45, 0)
        draw(portrait.root, 164, 164, 1.49, 0.71)
        photos.add(key)
        snapshot(id, el.toDataURL())
        return
      }
      for (const [id, product] of catalog) {
        if (photos.has(String(id))) continue
        product.rotation.set(0.05, 1.33, 0.02)
        draw(product, 264, 116, 0, 0.49)
        photos.add(String(id))
        snapshot(String(id), el.toDataURL())
        return
      }
    }

    const edgePoint = new Vector3()
    let avatar: Avatar | undefined
    let lastActor = ''
    let last = 0
    let time = 0
    const start = performance.now()
    const reduced = matchMedia('(prefers-reduced-motion: reduce)')
    let currentStatus: PreviewStatus | undefined
    function report(next: PreviewStatus) {
      if (next === currentStatus) return
      currentStatus = next
      setStatus(next)
    }

    let frame: number
    function render(now: number) {
      frame = requestAnimationFrame(render)
      if (now - last < 32 || !el.clientWidth || !el.clientHeight) return
      const dt = Math.min(0.05, (now - last) / 1000)
      last = now
      if (!reduced.matches && !turn.current.held) time += dt
      thumbnail()
      const { market, character, skin } = choice.current
      const ratio = Math.min(Math.max(1.5, devicePixelRatio), 2, 1080 / el.clientHeight)
      const w = Math.round(el.clientWidth * ratio), h = Math.round(el.clientHeight * ratio)
      const product = catalog.get(skin)
      if (market && product) {
        product.rotation.set(0.12, Math.PI / 2 + turn.current.offset + Math.sin(time * 0.65 + 0.65) * 0.56, 0.06)
        draw(product, w, h, 0, Math.max(0.62, 1.09 * h / w))
      } else if (!market && modelName(character) !== 'dummy') {
        const id = character + skin + gunsReady()
        if (lastActor !== id) { avatar = actor(character, skin); lastActor = id }
        avatar!.update(reduced.matches ? 0 : dt, 0, 0, 0, turn.current.offset - 0.55 + Math.sin(time * 0.7) * 0.23 - Math.PI, -0.42, 0)
        // Keep the entire silhouette in frame at side angles without zooming during a drag.
        const span = Math.max(2.04, 1.84 * h / w)
        const edgeX = avatar!.muzzle(edgePoint).x
        const pan = Math.sign(edgeX) * Math.max(0, Math.abs(edgeX) + 0.24 - span * w / h / 2)
        draw(avatar!.root, w, h, 0.9, span, pan)
      } else {
        renderer.clear()
        report(now - start < 8500 ? 'loading' : 'missing')
        return
      }
      report('ready')
    }
    frame = requestAnimationFrame(render)
    return () => {
      cancelAnimationFrame(frame)
      abort.abort()
      catalog.forEach(disposeProduct)
      renderer.dispose()
    }
  }, [snapshot])

  return (
    <div className="turntable" data-status={status}>
      <div className="plinth" />
      <canvas ref={canvas} aria-label={TEXT.turn}
        onPointerDown={e => {
          e.currentTarget.setPointerCapture(e.pointerId)
          turn.current.held = true
          turn.current.x = e.clientX
        }}
        onPointerMove={e => {
          if (!e.currentTarget.hasPointerCapture(e.pointerId)) return
          turn.current.offset += (e.clientX - turn.current.x) * 0.014
          turn.current.x = e.clientX
        }}
        onLostPointerCapture={() => { turn.current.held = false }}
      />
      {status !== 'ready' && <span role="status">{status === 'loading' ? TEXT.loading : TEXT.noPreview}</span>}
    </div>
  )
}
