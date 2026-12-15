// Verify all breakable structures with real room inputs, prediction and snapshots.
// Usage: node --test server/test/panels.test.ts
// Process: isolate contacts, compare two guests, join late and advance the round clock.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { KEY, MATCH, STEP, TICK_RATE, blocked, raycast, type ChainPort, type RoomMessage } from '@killpot/shared'
import { INTACT, PANELS, DRYDOCK, drydockMap } from '@killpot/shared'
import { Predictor } from '../../client/src/game/predict.ts'
import { Room } from '../src/room/room.ts'

const forbidden = (): never => assert.fail('Unexpected chain use')
const chain: ChainPort = {
  newTicket: () => '0x12', playerOfTicket: forbidden, recordKill: forbidden, closeMatch: forbidden, skinsOf: forbidden,
}
function create(name: string) {
  const room = new Room({ name, map: 'drydock', chain, random: () => 0.48 })
  for (const p of room.players) {
    p.alive = false
    p.respawnAt = Number.MAX_SAFE_INTEGER
  }
  return room
}

function guest(room: Room, weapon: 'gun' | 'rifle_c' = 'gun') {
  let seq = 0, open = -1, marked = -1
  const id = room.join({send(raw) {
    const m: RoomMessage = JSON.parse(raw)
    if (m.t === 's' || m.t === 'welcome') {
      open = m.panels ?? -1
      marked = m.cracked ?? -1
    }
  }, close() {}})
  const send = (data: object) => room.message(id, JSON.stringify(data))
  send({ t: 'hello', name:'Guest', character:'human', weapon })
  const p = room.players.find(p => p.id === id)!
  function act(keys = 0, pitch = 0, yaw = -Math.PI / 2, forward = 0) {
    const c = [keys,0,forward,yaw,pitch]
    send({ t:'i', s:seq + 1, c:[c,c], v:room.step + 1 })
    seq += 2
    room.tick()
  }
  return { p, act, send, mask:() => open, marked:() => marked }
}

for (const [i, box] of PANELS.entries()) {
  test('Drydock piece: ' + box.name, () => {
    const room = create('practice')
    const a = guest(room, i % 2 ? 'gun' : 'rifle_c'), b = guest(room)
    Object.assign(b.p.state, {x:17,y:0,z:0})
    const [cx,cy,cz] = box.min.map((v,n) => (v+box.max[n])/2)
    let pitch = 0, yaw = 0, found = false
    for (const [dx,dz] of [[1,0],[-1,0],[0,1],[0,-1]]) {
      const x = cx-dx*((box.max[0]-box.min[0])/2+.85)
      const z = cz-dz*((box.max[2]-box.min[2])/2+.85)
      const y = box.min[1]
      if (blocked(x,y,z,DRYDOCK)) continue
      pitch = Math.atan2(cy-y-1.6, Math.hypot(cx-x,cz-z))
      yaw = Math.atan2(-dx,-dz)
      if (raycast(x,y+1.6,z,dx*Math.cos(pitch),Math.sin(pitch),dz*Math.cos(pitch),6,DRYDOCK)?.box !== box) continue
      Object.assign(a.p.state,{x,y,z})
      found = true
      break
    }
    assert(found)
    const bit = 1 << i
    a.act(KEY.fire,pitch,yaw)
    assert.equal(a.mask(), INTACT)
    assert.equal(b.marked(), bit)
    const c = guest(room)
    assert.equal(c.marked(), bit)
    Object.assign(c.p.state,{x:17,y:0,z:1})
    for (let n=0;n<9;n++) a.act()
    a.act(KEY.fire,pitch,yaw)
    assert.equal(a.mask(), INTACT ^ bit)
    assert.equal(b.mask(), a.mask())
    assert.equal(c.mask(), a.mask())
    assert.equal(c.marked(), 0)
    const late = guest(room)
    assert.equal(late.mask(), a.mask())
    assert.equal(a.p.chips, MATCH.chips)
    assert(!drydockMap(a.mask()).solids.includes(box))
    assert(DRYDOCK.solids.includes(box))
  })
}

test('Knife, both predicted and authoritative passage, reset and isolated rooms', () => {
  const room = create('one'), a = guest(room), b = guest(room)
  const other = guest(create('elsewhere'))
  const i = PANELS.findIndex(b => b.name === 'bridge_1')
  const z = 7.54
  Object.assign(b.p.state,{x:5,y:3,z:8.4})
  Object.assign(a.p.state,{x:-3,y:3,z})
  a.send({t:'equip',weapon:'pulse'})
  for (let n=0;n<6;n++) a.act()
  a.act(KEY.fire)
  assert.equal(a.p.weapon, 'pulse')
  assert.equal(a.mask(), INTACT, 'out of range')
  for (let n=0;n<21;n++) a.act(0,0,-Math.PI/2,100)
  assert(a.p.state.x < -0.5 && a.p.state.x > -0.52)
  a.act(KEY.fire)
  assert.equal(a.mask(), INTACT ^ (1<<i))
  assert.equal(b.mask(), a.mask())
  assert.equal(other.mask(), INTACT)
  const client = new Predictor()
  client.map = drydockMap(a.mask())
  client.place(a.p.state.x,3,z,'human','pulse')
  Object.assign(client.state,a.p.state)
  for(let n=0;n<20;n++){
    const cmd = {keys:0,right:0,forward:100,yaw:-Math.PI/2,pitch:0}
    for(let j=0;j<2;j++) client.advance(STEP,()=>cmd,false,()=>{})
    a.act(0,0,-Math.PI/2,100)
    assert(Math.abs(a.p.state.x-client.state.x)<1e-6)
  }
  assert(a.p.state.x>2)
  room.step = MATCH.seconds*TICK_RATE-1
  for(const p of room.players) p.lastActive=p.lastHeard=room.time
  room.tick()
  assert.equal(room.phase,'break')
  room.step += MATCH.breakSeconds*TICK_RATE-1
  for(const p of room.players) p.lastActive=p.lastHeard=room.time
  room.tick()
  assert.equal(room.phase,'play')
  assert.equal(a.mask(),INTACT)
  assert.equal(b.marked(),0)
})

test('Warmup and forged damage do not change the map', () => {
  const room = create('trio-demo'), a = guest(room)
  Object.assign(a.p.state,{x:-2,y:3,z:7.54})
  a.send({t:'break',panels:0})
  for(let i=0;i<24;i++) a.act(KEY.fire)
  assert.equal(a.mask(),INTACT)
  assert.equal(a.marked(),0)
})

test('A player on a disappearing crate falls onto the existing floor', () => {
  const room=create('practice'), a=guest(room), b=guest(room)
  Object.assign(b.p.state,{x:-11.5,y:1.3,z:0,ground:true})
  Object.assign(a.p.state,{x:-14,y:0,z:0})
  for (let i=0;i<10;i++) a.act(KEY.fire,-0.4)
  assert(!(a.mask() & 1))
  for (let n=0;n<25;n++) b.act()
  assert.equal(b.p.state.y,0)
  assert(b.p.state.ground)
})

test('Both free knife models remove cover and bots follow the new layout', () => {
  for (const weapon of ['blade','pulse']) {
    const room = create('practice'), a = guest(room)
    Object.assign(a.p.state, {x:-13.38, y:0, z:-3.75})
    a.send({t:'equip',weapon})
    for(let n=0;n<7;n++) a.act()
    a.act(KEY.fire)
    assert.equal(a.p.weapon,weapon)
    assert.equal(a.mask(),INTACT ^ (1<<20))
    for(const bot of room.players.filter(p=>p.bot)) bot.respawnAt=room.step
    for(let n=0;n<100;n++) a.act()
    assert.equal(a.mask(),INTACT ^ (1<<20))
    assert.equal(a.marked(),0)
  }
})

test('Other maps retain their own layouts without Drydock state', () => {
  for (const map of ['foundry','tilt','rift'] as const) {
    const room = new Room({ name:'arena', map, chain, random:()=>.42 })
    const layout = room.map
    const a = guest(room)
    for(let n=0;n<12;n++) a.act(KEY.fire)
    assert.equal(room.map,layout)
    assert.equal(a.mask(),-1)
    assert.equal(a.marked(),-1)
    assert.ok(!layout.solids.some(b => PANELS.includes(b) && b.name.startsWith('dock')))
  }
})
