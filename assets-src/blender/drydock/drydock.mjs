/** Apply dock markings to a separate GLB, preserving all original mesh buffers.
 * Usage: from a Killpot checkout, node /path/to/source/drydock.mjs original.glb output.glb
 * Process: decode positions for chart selection, add UV2 and embedded PBR maps, then assert invariants.
 */
import fs from 'node:fs'
import {createRequire} from 'node:module'
import {resolve} from 'node:path'
import {pathToFileURL} from 'node:url'
import assert from 'node:assert/strict'
import {paintDock} from './materials.mjs'
import {createHash} from 'node:crypto'
const require=createRequire(resolve('package.json'))
const {MeshoptDecoder:de,MeshoptEncoder:en}=await import(pathToFileURL(require.resolve('meshoptimizer')))
const {chromium}=require('playwright')
await Promise.all([de.ready,en.ready])
const [src,dest]=process.argv.slice(2)
assert(src&&dest&&resolve(src)!==resolve(dest)&&!fs.existsSync(dest))
const b=fs.readFileSync(src), n=b.readUInt32LE(12), j=JSON.parse(b.toString('utf8',20,20+n)), bin=b.subarray(n+28)
assert.equal(j.meshes.length,1)
assert.equal(j.textures?.length||0,0)
const node=j.nodes.find(o=>o.mesh===0)
assert(!node.rotation&&!node.matrix&&node.scale)
const prims=j.meshes[0].primitives
const old=structuredClone(j), parts=[bin], counts={}
let length=bin.length
function append(buf){
  const off=length, pad=(4-buf.length%4)%4
  parts.push(buf,Buffer.alloc(pad));length+=buf.length+pad
  return off
}
function decode(a){
  const view=j.bufferViews[a.bufferView], e=view.extensions.EXT_meshopt_compression, out=Buffer.alloc(e.byteStride*e.count)
  de.decodeGltfBuffer(out,e.count,e.byteStride,bin.subarray(e.byteOffset,e.byteOffset+e.byteLength),e.mode,e.filter)
  const read={5120:'readInt8',5121:'readUInt8',5122:'readInt16LE',5123:'readUInt16LE',5125:'readUInt32LE',5126:'readFloatLE'}[a.componentType]
  const size={5120:1,5121:1,5122:2,5123:2,5125:4,5126:4}[a.componentType]
  const scale=a.normalized?({5120:127,5121:255,5122:32767,5123:65535}[a.componentType]):1
  return (i,k=0)=>out[read]((a.byteOffset||0)+i*e.byteStride+size*k)/scale
}
const browser=await chromium.launch({channel:'chromium',args:['--disable-background-networking']})
let atlas
try{
  const page=await browser.newPage()
  await page.context().setOffline(true)
  atlas=(await page.evaluate(paintDock)).map(data=>Buffer.from(data,'base64'))
}finally{await browser.close()}
j.images=[];j.textures=[];j.samplers=[{magFilter:9729,minFilter:9987,wrapS:10497,wrapT:10497}]
for(const [i,texture] of atlas.entries()){
  const view=j.bufferViews.push({buffer:0,byteOffset:append(texture),byteLength:texture.length})-1
  j.images.push({name:['Dock paint','Brushed metal','Deck grip','Upper dock bulkhead'][i],mimeType:'image/jpeg',bufferView:view})
  j.textures.push({source:i,sampler:0})
}
function paint(p,name){
  const acc=k=>j.accessors[p.attributes[k]],pos=decode(acc('POSITION')),normal=decode(acc('NORMAL'))
  const idx=j.accessors[p.indices],index=decode(idx), count=acc('POSITION').count
  const point=i=>[0,1,2].map(k=>pos(i,k)*node.scale[k]+(node.translation?.[k]||0))
  const parent=Int32Array.from({length:count},(_,i)=>i)
  function root(i){while(parent[i]!==i){parent[i]=parent[parent[i]];i=parent[i]}return i}
  for(let f=0;f<idx.count;f+=3){
    const head=root(index(f))
    for(let a=1;a<=2;a++)parent[root(index(f+a))]=head
  }
  const groups=new Map()
  for(let i=0;i<count;i++){const a=root(i);if(!groups.has(a))groups.set(a,[]);groups.get(a).push(i)}
  const uv=Buffer.alloc(count*4)
  for(const ids of groups.values()){
    const points=ids.map(point)
    const lo=[0,1,2].map(k=>Math.min(...points.map(p=>p[k])))
    const hi=[0,1,2].map(k=>Math.max(...points.map(p=>p[k])))
    const [x,y,z]=lo.map((a,k)=>(hi[k]+a)/2),[w,h,d]=lo.map((a,k)=>hi[k]-a)
    const [nx,ny,nz]=[0,1,2].map(k=>normal(ids[0],k))
    const sx=Math.abs(x),sz=Math.abs(z),side=Math.abs(nx)>.97,front=Math.abs(nz)>.97
    const varid=Math.abs(Math.round(x*11+z*13+y*23))
    if(name==='seam'){
      const panel=front&&nz>.97&&Math.abs(z-5)<.012&&w>7.8&&h>6.8
      if(panel)counts.bulkhead=(counts.bulkhead||0)+1
      for(let q=0;q<ids.length;q++){
        const u=panel ? .01+.98*(points[q][0]+4)/8:.5
        const v=panel ? .03+(7-points[q][1])/8:.951
        uv.writeUInt16LE(Math.round(65535*u),ids[q]*4)
        uv.writeUInt16LE(Math.round(65535*v),ids[q]*4+2)
      }
      continue
    }
    let tile=({deck:13,alloy:12,iron:13,jade:14,enamel:12})[name]
    let horizontal=false
    if(name==='deck'&&ny>.95&&w>1.6&&d>1.6){
      tile=sz>5?9:sz<2.25&&sx<5?10:8
      horizontal=true
    }
    if(name==='deck'&&ny>.95&&y>2.9&&sz>5)tile=varid%6===0?12:13
    if(name==='alloy'&&front&&h>1.55&&w>1.4){
      if(z< -4.8&&y<3){
        tile=(sx<1.6&&((x>0&&nz>0)||(x<0&&nz<0)))||(sx>9&&sx<11.5&&nz>0)?1:5
      }else if(z>4.8&&y>3){
        tile=Math.abs(sx-3)<.32||Math.abs(sx-11)<.32?2:(sx>4&&sx<6||sx>12&&sx<14?11:6)
      }else if(sz<2.63&&sx<4){
        tile=sx>2?3:7
      }else tile=varid%3?4:0
    }
    if(name==='alloy'&&side&&Math.abs(sx-4.06)<.052&&z>5&&h>1.75&&d>.6)tile=z>6&&z<8?11:6
    if(name==='enamel'&&side&&h>2&&d>1.4)tile=0
    if(name==='jade'&&z>4.85&&(y>1.8||sx>15.7))tile=15
    if(name==='jade'&&sx>15.7&&z>1.19&&z<6.02)tile=15
    if(name==='jade'&&sz<2.55&&sx<4.05&&y<.95)tile=15
    if(name==='iron'&&side&&h>1.9&&d>1.6&&sx>13&&z< -4)tile=13
    counts[tile]=(counts[tile]||0)+1
    const axis=horizontal?0:side?2:0, vaxis=horizontal?2:1
    const sign=horizontal?1:side?-Math.sign(nx):Math.sign(nz)||1
    for(let q=0;q<ids.length;q++){
      const point=points[q]
      const [u,v]=[axis,vaxis].map((k,b)=>{
        const scalar=(point[k]-lo[k])/Math.max(hi[k]-lo[k],.0001)-.5
        if(tile>=12)return .5+.24*Math.min(1,hi[k]-lo[k])*scalar
        return .5+.95*scalar*(b?(horizontal?1:-1):sign)
      })
      uv.writeUInt16LE(Math.round((tile%4+u)*65535/4),ids[q]*4)
      uv.writeUInt16LE(Math.round(((tile>>2)+v)*65535/4),ids[q]*4+2)
    }
  }
  emit(p,'TEXCOORD_2',uv,count,'VEC2',5123)
  if(name==='deck'||name==='iron'||name==='alloy'){
    // Positions and UV0 are split at the flat panel edges. Accumulate triangle
    // directions within each chart and orthogonalise against the decoded normals.
    const tex=decode(acc('TEXCOORD_0')), tan=new Float64Array(count*6)
    for(let t=0;t<idx.count;t+=3){
      const a=index(t),b=index(t+1),c=index(t+2)
      const u=tex(b)-tex(a),v=tex(b,1)-tex(a,1),s=tex(c)-tex(a),r=tex(c,1)-tex(a,1)
      const det=u*r-s*v
      if(Math.abs(det)<1e-12)continue
      const p0=point(a),p1=point(b),p2=point(c)
      for(let k=0;k<3;k++){
        const dx=p1[k]-p0[k], dy=p2[k]-p0[k]
        for(const i of [a,b,c]){
          tan[i*6+k]+=(r*dx-v*dy)/det
          tan[i*6+k+3]+=(u*dy-s*dx)/det
        }
      }
    }
    const dot=(a,b)=>a[0]*b[0]+a[1]*b[1]+a[2]*b[2]
    const cross=(a,b)=>[a[1]*b[2]-a[2]*b[1],a[2]*b[0]-a[0]*b[2],a[0]*b[1]-a[1]*b[0]]
    const unit=a=>a.map(x=>x/(Math.hypot(...a)||1))
    const tangent=Buffer.alloc(4*count)
    for(let i=0;i<count;i++){
      const N=unit([0,1,2].map(k=>normal(i,k))),T=tan.subarray(i*6,i*6+3),B=tan.subarray(i*6+3,i*6+6)
      let d=unit(N.map((v,k)=>T[k]-v*dot(T,N)))
      if(Math.hypot(...d)<.5)d=unit(cross(N,Math.abs(N[1])<.9?[0,1,0]:[1,0,0]))
      d.forEach((x,k)=>tangent.writeInt8(Math.round(127*x),4*i+k))
      tangent.writeInt8(dot(cross(N,d),B)<0?-127:127,4*i+3)
    }
    emit(p,'TANGENT',tangent,count,'VEC4',5120)
  }
}
function emit(p,semantic,uv,count,type,componentType){
  const encoded=Buffer.from(en.encodeGltfBuffer(uv,count,4,'ATTRIBUTES'))
  const check=Buffer.alloc(uv.length)
  de.decodeGltfBuffer(check,count,4,encoded,'ATTRIBUTES');assert(uv.equals(check))
  const fallback=j.buffers[1];assert(fallback.extensions.EXT_meshopt_compression.fallback)
  const offset=(fallback.byteLength+3)&~3
  const bufferView=j.bufferViews.push({buffer:1,byteOffset:offset,byteLength:uv.length,target:34962,byteStride:4,extensions:{EXT_meshopt_compression:{buffer:0,byteOffset:append(encoded),byteLength:encoded.length,byteStride:4,mode:'ATTRIBUTES',count}}})-1
  fallback.byteLength=offset+uv.length
  p.attributes[semantic]=j.accessors.push({bufferView,componentType,count,type,normalized:true})-1
}
const settings={seam:[.44,.54],deck:[.49,.42],alloy:[.51,.275],enamel:[.21,.41],iron:[.61,.35],jade:[.32,.34]}
for(const p of prims){
  const m=j.materials[p.material], key=m.name
  if(!settings[key])continue
  paint(p,key)
  const [metallicFactor,roughnessFactor]=settings[key]
  m.pbrMetallicRoughness={baseColorFactor:[1,1,1,1],metallicFactor,roughnessFactor,baseColorTexture:{index:key==='seam'?3:0,texCoord:2}}
  if(key==='alloy'||key==='deck'||key==='iron')m.normalTexture={index:key==='deck'?2:1,texCoord:0,scale:key==='deck'?.54:.41}
}
for(const id of [1,2,3,8,9,10,15,'bulkhead'])assert(counts[id]>0,'missing tile '+id+': '+JSON.stringify(counts))
j.buffers[0].byteLength=length
const raw=Buffer.from(JSON.stringify(j)), text=Buffer.concat([raw,Buffer.alloc((4-raw.length%4)%4,32)])
const header=Buffer.alloc(20),chunk=Buffer.alloc(8)
header.write('glTF');header.writeUInt32LE(2,4);header.writeUInt32LE(28+text.length+length,8)
header.writeUInt32LE(text.length,12);header.write('JSON',16)
chunk.writeUInt32LE(length,0);chunk.write('BIN\0',4)
const output=Buffer.concat([header,text,chunk,...parts])
const tris=prims.reduce((n,p)=>n+j.accessors[p.indices].count/3,0)
assert(tris===80952&&output.length<6000000&&output.length===header.readUInt32LE(8))
assert.deepEqual(j.accessors.slice(0,old.accessors.length),old.accessors)
assert.deepEqual(j.bufferViews.slice(0,old.bufferViews.length),old.bufferViews)
assert(output.subarray(28+text.length,28+text.length+bin.length).equals(bin))
assert(prims.every(p=>p.attributes.TEXCOORD_1!==undefined))
fs.writeFileSync(dest,output,{flag:'wx'})
console.log(JSON.stringify({tris,materials:prims.length,counts,atlas:atlas.map(t=>t.length),bytes:output.length,originalBufferSHA256:createHash('sha256').update(bin).digest('hex')},null,2))
