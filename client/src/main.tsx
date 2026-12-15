import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { PerspectiveCamera, Scene, WebGLRenderer } from 'three'
import { createLook } from './look/index.ts'
import { WalletProvider } from './wallet/index.tsx'
import './style.css'

const canvas = document.querySelector<HTMLCanvasElement>('#game')!
const renderer = new WebGLRenderer({ canvas, antialias: true })
const scene = new Scene()
const camera = new PerspectiveCamera(75, 1, 0.05, 200)
camera.position.set(-15, 1.6, 0)
camera.rotation.y = -Math.PI / 2
scene.add(camera)

const look = await createLook({ renderer, scene, camera, quality: 'high' })
const resize = () => {
  camera.aspect = innerWidth / innerHeight
  camera.updateProjectionMatrix()
  look.resize(innerWidth, innerHeight)
}
addEventListener('resize', resize)
resize()

let last = performance.now()
renderer.setAnimationLoop((now) => {
  look.update((now - last) / 1000)
  last = now
  look.render()
})

createRoot(document.querySelector('#ui')!).render(
  <StrictMode>
    <WalletProvider>{null}</WalletProvider>
  </StrictMode>,
)
