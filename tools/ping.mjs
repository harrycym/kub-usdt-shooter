// Measures the ping and the rhythm of a room. Usage: node tools/ping.mjs [url] [seconds]
const url = new URL('/ws', process.argv[2] ?? 'http://localhost:5173')
url.protocol = url.protocol.replace('http', 'ws')
url.searchParams.set('room', 'room-986')
const seconds = Number(process.argv[3] ?? 20)
const t0 = performance.now()
const ws = new WebSocket(url)
const pings = []
const gaps = []
let first = 0
let firstStep = 0
let last = 0
let lastStep = 0
ws.onmessage = (e) => {
  const now = performance.now()
  const m = JSON.parse(e.data)
  if (m.t === 'pong') pings.push(now - m.c)
  if (m.t !== 's') return
  if (last) gaps.push(now - last)
  else { first = now; firstStep = m.k }
  last = now
  lastStep = m.k
}
ws.onerror = (e) => { console.error('Socket error', e.message ?? ''); process.exit(1) }
ws.onclose = () => { console.error('Room closed during measurement'); process.exit(1) }
ws.onopen = () => {
  console.log(`connected in ${Math.round(performance.now() - t0)} ms`)
  // The room sends snapshots only after hello. A ping alone does not take a seat.
  ws.send(JSON.stringify({ t: 'hello', name: 'Ping' }))
  setInterval(() => ws.send(JSON.stringify({ t: 'ping', c: performance.now() })), 250)
  setTimeout(() => {
    if (!pings.length || !gaps.length || lastStep <= firstStep || performance.now() - last > 1000) {
      console.error('No continuous stream of room snapshots')
      process.exit(1)
    }
    const at = (list, q) => [...list].sort((a, b) => a - b)[Math.floor(list.length * q)]?.toFixed(1)
    console.log(`ping ms: median ${at(pings, 0.5)}, 95% ${at(pings, 0.95)}, worst ${at(pings, 0.999)} (${pings.length})`)
    console.log(`steps per second: ${(((lastStep - firstStep) / (last - first)) * 1000).toFixed(2)}`)
    console.log(`gap between steps ms: median ${at(gaps, 0.5)}, 95% ${at(gaps, 0.95)}, worst ${at(gaps, 0.999)}`)
    process.exit(0)
  }, seconds * 1000)
}
