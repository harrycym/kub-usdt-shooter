// Iron Orbit stays on one player across lobby visits, even when the lobby unmounts.
import { useEffect } from 'react'
import { useGame } from '../game/store.ts'

const volume = 0.35
let song: HTMLAudioElement | undefined
let fade: number | undefined

function pause() {
  window.clearInterval(fade)
  song?.pause()
}

function play() {
  if (document.hidden) return
  window.clearInterval(fade)
  if (!song) {
    song = new Audio('/audio/iron_orbit_lobby.mp3')
    song.loop = true
  }
  song.volume = volume
  // A browser can require another gesture after a tab switch or a denied play().
  if (song.paused) void song.play().catch(() => {})
}

function fadeOut() {
  const player = song
  if (!player || player.paused || player.readyState < 2 || document.hidden) return pause()
  const start = performance.now()
  window.clearInterval(fade)
  fade = window.setInterval(() => {
    const left = 1 - (performance.now() - start) / 1000
    if (left <= 0 || document.hidden) return pause()
    player.volume = volume * left
  }, 25)
}

export function useLobbyMusic(active: boolean) {
  const muted = useGame(s => s.muted)
  useEffect(() => {
    if (muted) return pause()
    if (!active) return
    const visibility = () => { if (document.hidden) pause(); else if (song) play() }
    if (song) play()
    window.addEventListener('click', play, true)
    window.addEventListener('keydown', play, true)
    document.addEventListener('visibilitychange', visibility)
    return () => {
      window.removeEventListener('click', play, true)
      window.removeEventListener('keydown', play, true)
      document.removeEventListener('visibilitychange', visibility)
      fadeOut()
    }
  }, [active, muted])
}
