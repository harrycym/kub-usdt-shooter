/** Inspect the live Look viewer on desktop and touch-sized Chromium.
 * Usage: node assets-src/blender/check-look.mjs <new-output-dir> [http://localhost:5175]
 * Process: run against the development build, capture each angle, time frames,
 * exercise effects, verify the asset requests and fail on budget or shader errors.
 */
import { chromium } from 'playwright'
import assert from 'node:assert/strict'
import { mkdir, stat, writeFile } from 'node:fs/promises'
import { join } from 'node:path'

const [out, base = 'http://localhost:5175'] = process.argv.slice(2)
assert(out, 'Give a new output directory for the captures')
await mkdir(out)
const browser = await chromium.launch(
  process.platform === 'darwin' ? { channel: 'chromium', args: ['--enable-gpu', '--use-angle=metal'] } : {},
)
const report = []
const errors = []
const capture = (page, name) => page.screenshot({ path: join(out, name + '.jpg'), quality: 94 })

async function inspect(mobile) {
  const [width, height] = mobile ? [844, 390] : [1920, 1080]
  const quality = mobile ? 'mobile' : 'high'
  const p = await browser.newPage({
    viewport: { width, height },
    deviceScaleFactor: 1,
    isMobile: mobile,
    hasTouch: mobile,
  })
  p.on('pageerror', (e) => errors.push(e.message))
  p.on('console', (msg) => {
    if (msg.type() === 'error') errors.push(msg.text())
  })
  p.on('response', (r) => {
    if (r.status() >= 400) errors.push([r.status(), r.url()])
  })
  await p.goto(base + '/look.html?clean&view=12&quality=' + quality)
  await p.waitForSelector('canvas[data-ready=true]')
  const assets = await p.evaluate(() =>
    performance
      .getEntriesByType('resource')
      .filter((e) => e.name.includes('/models/'))
      .map((e) => [e.name, e.decodedBodySize]),
  )
  assert.equal(assets.length, 5, 'Expected manifest, arena, lightmap and two view models')
  // Resource timing can report zero for a cached image. Use the local file
  // as the upper bound and reject a server returning a different asset.
  let bytes = 0
  for (const [url, n] of assets) {
    const file = join('client/public', new URL(url).pathname)
    const size = (await stat(file)).size
    if (n) assert.equal(n, size, file)
    bytes += size
  }
  assert(bytes > 0 && bytes < 10000000)
  const stats = await p.evaluate(async () => {
    const { renderer, scene } = window.preview
    const gl = renderer.getContext()
    const ext = gl.getExtension('WEBGL_debug_renderer_info')
    const frames = []
    let prev = await new Promise(requestAnimationFrame)
    for (let i = 0; i < 65; i++) {
      const now = await new Promise(requestAnimationFrame)
      if (i >= 5) frames.push(now - prev)
      prev = now
    }
    frames.sort((a, b) => a - b)
    const materials = []
    scene.traverse((o) => {
      if (o.material?.lightMap)
        materials.push([
          o.material.name,
          o.material.lightMap.channel,
          o.material.lightMap.image.width,
          !!o.geometry.attributes.uv1,
          !!o.material.envMap,
        ])
    })
    return {
      gpu: ext ? gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) : 'hidden',
      width: gl.drawingBufferWidth,
      height: gl.drawingBufferHeight,
      medianMs: frames[30],
      p95Ms: frames[56],
      materials,
    }
  })
  assert.equal(stats.width, width)
  assert.equal(stats.height, height)
  assert(stats.materials.length >= 6)
  for (const [, channel, size, uv, reflections] of stats.materials) {
    assert.equal(channel, 1)
    assert.equal(size, mobile ? 2048 : 4096)
    assert(uv)
    assert.equal(reflections, !mobile)
  }
  const views = []
  for (const id of [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 13, 12]) {
    const snapshot = await p.evaluate(async (i) => {
      const { go, renderer } = window.preview
      go(i)
      for (let n = 0; n < 12; n++) await new Promise(requestAnimationFrame)
      const { calls, triangles } = renderer.info.render
      return { id: i, triangles, calls, gl: renderer.getContext().getError() }
    }, id)
    views.push(snapshot)
    assert.equal(snapshot.gl, 0)
    assert(snapshot.triangles > 30000 && snapshot.triangles < 150000 && snapshot.calls < 100)
    await capture(p, width + '-' + id)
  }
  if (mobile) await p.touchscreen.tap(422, 195)
  else await p.keyboard.press('m')
  await p.keyboard.press('g')
  await p.waitForTimeout(200)
  await capture(p, width + '-gold')
  await p.keyboard.press('v')
  await p.waitForFunction(() => window.preview.scene.getObjectByName('PreviewPilot')?.visible)
  await capture(p, width + '-pilot')
  await p.keyboard.press('v')
  await p.waitForTimeout(130)
  await capture(p, width + '-dissolve')
  await p.waitForTimeout(730)
  assert(await p.evaluate(() => !window.preview.scene.getObjectByName('PreviewPilot').visible))
  const burst = await p.evaluate(() => {
    const { camera, renderer, look } = window.preview
    renderer.setAnimationLoop(null)
    look.weapon.setSkin('default')
    look.weapon.fire()
    for (let i = 0; i < 48; i++) {
      const hit = camera.position.clone().set(-4.1, 1 + i * 0.03, -3.4)
      look.fx.shot(camera.position, hit, i % 2 === 0)
      look.fx.impact(hit, camera.position.clone().set(-1, 0, 0))
    }
    look.update(0.016)
    look.render()
    const { calls, triangles, points } = renderer.info.render
    return { calls, triangles, points, gl: renderer.getContext().getError() }
  })
  assert(burst.triangles < 150000 && burst.calls < 100 && burst.points > 500 && !burst.gl)
  await capture(p, width + '-burst')
  await p.evaluate(() => {
    const { look } = window.preview
    look.weapon.reload(1.5)
    for (let i = 0; i < 40; i++) look.update(0.016)
    look.render()
  })
  await capture(p, width + '-reload')
  await p.evaluate(() => {
    const { look, renderer } = window.preview
    for (let i = 0; i < 70; i++) look.update(0.016)
    look.render()
    renderer.getContext().finish()
  })
  await capture(p, width + '-settled')
  report.push({ quality, stats, assets, bytes, views, burst })
  console.log(quality, stats.gpu, stats.medianMs, stats.p95Ms, bytes, burst)
  await p.close()
}

try {
  await inspect(false)
  await inspect(true)
  assert.deepEqual(errors, [])
} finally {
  await writeFile(join(out, 'report.json'), JSON.stringify({ report, errors }, null, 2))
  await browser.close()
}
