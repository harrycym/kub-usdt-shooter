/** Build original tileable surface maps and a 4 by 4 dock paint atlas procedurally.
 * Usage: called by drydock.mjs in its isolated offline Chromium context.
 * Process: draw stencils, panels and metal grain at fixed scale, then encode glTF textures.
 */
export function paintDock(){
  let seed=74621
  const rnd=()=>((seed=Math.imul(seed,1664525)+1013904223>>>0)/4294967296)
  function surface(n){const canvas=document.createElement('canvas');canvas.width=canvas.height=n;return canvas.getContext('2d',{alpha:false,willReadFrequently:true})}
  const ctx=surface(2048)
  const jpg=(c,q)=>c.canvas.toDataURL('image/jpeg',q).split(',')[1]
  const box=(x,y,w,h,col)=>{ctx.fillStyle=col;ctx.fillRect(x,y,w,h)}
  function path(pts,color,width=0){
    ctx.beginPath();pts.forEach(([x,y],i)=>i?ctx.lineTo(x,y):ctx.moveTo(x,y))
    if(width){ctx.lineWidth=width;ctx.strokeStyle=color;ctx.stroke()}else{ctx.closePath();ctx.fillStyle=color;ctx.fill()}
  }
  function label(s,x,y,size,color,max=400){
    ctx.font='900 '+size+'px "Arial Black",Arial,sans-serif';ctx.fillStyle=color
    ctx.textBaseline='middle';ctx.textAlign='center';ctx.fillText(s,x,y,max)
  }
  function stripes(y,h,ink,paint,step=58){
    ctx.save();ctx.beginPath();ctx.rect(0,y,512,h);ctx.clip();box(0,y,512,h,ink)
    for(let x=-h;x<600;x+=step)path([[x,y],[x+step*.47,y],[x+step*.47-h*.65,y+h],[x-h*.65,y+h]],paint)
    ctx.restore()
  }
  function circle(x,y,r,color){ctx.beginPath();ctx.arc(x,y,r,0,Math.PI*2);ctx.fillStyle=color;ctx.fill()}
  const ivory='#eee9cc',amber='#f5ab32',blue='#10708a',navy='#1b2f38',ice='#8cdee1',black='#111c22'
  // 0 hull, 1 lower duct, 2 bridge, 3 vault. 4 to 7 unmarked alternates.
  // 8 to 11 floor plates. 12 to 15 are unbroken swatches for thin parts.
  const paints=['#9eafac','#27465c','#c44c24','#4c5556','#91a29e','#458598','#ab4627','#796853','#637278','#51636b','#616366','#38464b','#899ca2','#425058','#157773','#ca5728']
  for(let id=0;id<16;id++){
    ctx.save();ctx.translate((id%4)*512,(id>>2)*512)
    box(0,0,512,512,paints[id])
    const deck=id>=8&&id<11
    if(id<12){
      // Recessed seam, exposed lower lip and a double reveal.
      const g=ctx.createLinearGradient(0,0,0,512)
      for(const [t,col] of [[0,'#070e1799'],[.10,'#0a12162e'],[.22,'#fffde909'],[.76,'#0005080b'],[.96,'#1a151269'],[1,'#080c1199']])g.addColorStop(t,col)
      box(0,0,512,512,g)
      const rim=(k,col,width)=>path([[k+29,k],[512-k-29,k],[512-k,k+29],[512-k,512-k-29],[512-k-29,512-k],[k+29,512-k],[k,512-k-29],[k,k+29],[k+29,k]],col,width)
      rim(29,'#101d2380',5);rim(33,'#f7ffff57',2)
      if(!deck){
        for(const y of [54,448]){box(138,y,236,5,'#15232990');box(138,y+5,236,1,'#d9feff6b')}
        for(const x of [46,463]){box(x,168,3,164,'#23333d99');box(x+3,168,1,164,'#d2e2df75')}
      }
      if(id===11){
        box(34,95,444,36,'#b85225')
        box(34,131,444,6,amber)
        box(34,362,444,18,'#a2481f')
        for(let j=0;j<6;j++)box(134+j*44,395,23,7,'#9cb0b0')
      }
      if(id===1||id===2){
        const up=id===2
        box(30,112,452,257,up?'#a0391f':'#21617b')
        for(const y of [166,224]){
          const h=up?-45:45, o=up?28:-20
          path([[170,y+o],[256,y+o+h],[342,y+o]],up?ivory:ice,24)
        }
        label(up?'BRIDGE':'LOWER',256,308,61,ivory,346)
        stripes(383,23,navy,up?amber:ice,50)
      }
      if(id===3){
        circle(256,218,122,amber);circle(256,218,102,navy)
        for(let k=0;k<12;k++){ctx.save();ctx.translate(256,218);ctx.rotate(k*Math.PI/6);box(-4,-131,8,18,navy);ctx.restore()}
        path([[256,149],[315,183],[315,251],[256,285],[197,251],[197,183]],amber)
        path([[256,173],[294,195],[294,239],[256,261],[218,239],[218,195]],navy)
        label('VAULT',256,392,56,ivory,284)
      }
      if(id===4||id===5||id===6||id===7){
        const c=[ivory,ice,amber,'#f1a535'][id-4]
        box(32,330,448,49,'#19252c88');box(32,379,448,6,c)
        for(let j=0;j<4;j++)box(65+j*17,342,8,24,c)
        if(id===7||id===6)stripes(96,25,navy,c,52)
        if(id===5)for(let k=0;k<4;k++)box(106,142+k*34,300,6,'#0e354280')
        if(id===7)for(const x of [112,385]){box(x,135,14,170,black);box(x,137,2,167,ivory)}
      }
      if(deck){
        for(const x of [65,445]){box(x,44,3,424,'#1d2d3599');box(x+3,44,1,420,'#ccdde055')}
        for(const y of [43,458])for(const x of [82,322]){
          box(x-3,y-3,112,17,'#283236');box(x,y,106,11,'#111e25')
          for(let t=0;t<10;t++)box(x+t*11,y,3,11,'#778485')
        }
        if(id===9||id===10){let accent=id===10?amber:ice
          for(let j=0;j<6;j++)box(105+j*20,385,6,27,accent)
          box(104,423,294,3,accent)
        }
        // Interrupted tracks from equipment travelling down the two service lanes.
        for(let j=0;j<82;j++) {
          const y=55+rnd()*405,x=84+rnd()*350
          box(x,y,10+rnd()*56,.35+rnd(),rnd()>.55?'#d6d8c340':'#0b182540')
        }
      }
      for(const x of [55,457])for(const y of [55,457]){
        circle(x,y,9,'#101d20ac');circle(x,y+1,7,'#b8bfba');circle(x,y,6,'#576162');circle(x,y,3,'#1a2327')
        for(let j=0;j<24;j++)box(x+rnd()*18-9,y+7,1+rnd(),rnd()*rnd()*107,'#48220b16')
      }
    }
    // Rolling direction, accumulation at joints and occasional exposed primer.
    for(let i=0;i<2400;i++){
      const x=rnd()*512,y=rnd()*512
      box(x,y,Math.min(512-x,4+rnd()*78),.25+rnd()*.8,rnd()<.5?'#dbe9e511':'#151b220f')
    }
    for(let i=0;i<510;i++){
      const x=rnd()*512,y=rnd()*512
      const edge=Math.min(x,y,512-x,512-y)
      if(edge>49&&rnd()>.2)continue
      const len=rnd()**3*28+1
      box(x,y,Math.min(512-x,len),.7+rnd()*1.3,'#141d20aa')
      box(x,y+1.6,Math.min(512-x,len*.72),.6,'#e3e6dcb5')
    }
    ctx.restore()
  }
  const a=ctx.getImageData(0,0,2048,2048),d=a.data
  const n=128,lut=Float32Array.from({length:n*n},()=>rnd()-.5)
  function noise(x,y){const i=x|0,j=y|0,u=x-i,v=y-j,l=(a,b)=>lut[(a&127)+((b&127)<<7)];return (1-v)*((1-u)*l(i,j)+u*l(i+1,j))+v*((1-u)*l(i,j+1)+u*l(i+1,j+1))}
  for(let y=0;y<2048;y++)for(let x=0;x<2048;x++){
    const off=4*(x+2048*y),u=x%512,v=y%512,border=Math.min(u,v,511-u,511-v)
    const grain=(rnd()-.5)*8+noise(x/87,y/94)*15+noise(x/16,y/21)*8+noise(x/3,y/3)*5
    const leak=Math.max(0,noise(x/7,y/85)-.13)*Math.max(0,1-border/120)*90
    const depth=border<32?Math.max(0,noise(x/4,y/4)+.75)*(32-border)*1.5:0
    for(let k=0;k<3;k++)d[off+k]+=grain-leak*(k===0?.45:1)-depth
  }
  ctx.putImageData(a,0,0)
  function normal(floor){
    const n=1024,c=surface(n),im=c.createImageData(n,n),out=im.data
    const field=new Float32Array(n*n)
    for(let y=0;y<n;y++)for(let x=0;x<n;x++){
      const u=((x+y+2048)%64)-32,v=((y-x+2048)%64)-32
      const diamond=Math.max(0,1-Math.abs(u)/4-Math.abs(v)/24)
      const ridges=Math.max(0,1-Math.abs(v)/4-Math.abs(u)/24)
      const tread=((Math.floor((x+y)/64)+Math.floor((y-x)/64))&1)?ridges:diamond
      field[y*n+x]=(floor?Math.min(.43,tread)*2.0:0)+.058*noise(x/32,y)+.025*rnd()
    }
    for(let y=0;y<n;y++)for(let x=0;x<n;x++){
      const i=y*n+x
      const dx=field[y*n+((x-1)&1023)]-field[y*n+((x+1)&1023)]
      const dy=field[((y+1)&1023)*n+x]-field[((y-1)&1023)*n+x]
      const t=127/Math.hypot(dx,dy,1)
      out[4*i]=128+t*dx;out[4*i+1]=128+t*dy;out[4*i+2]=128+t;out[4*i+3]=255
    }
    c.putImageData(im,0,0);return jpg(c,.83)
  }
  // Eight metres of exposed structure between the high catwalks.
  function bridge(){
    const c=surface(1024)
    const rect=(x,y,w,h,col)=>{c.fillStyle=col;c.fillRect(x,y,w,h)}
    rect(0,0,1024,1024,'#192226')
    const grad=c.createLinearGradient(0,77,0,557)
    for(const [v,col] of [[0,'#2a393d'],[.23,'#475b62'],[.58,'#63787c'],[.82,'#445459'],[1,'#253039']])grad.addColorStop(v,col)
    rect(11,68,1002,483,grad)
    for(let i=0;i<8;i++){
      const x=13+125*i
      rect(x,68,5,484,'#172127');rect(x+5,72,2,474,'#97a7a2')
      for(const y of [198,443]){
        rect(x+15,y,98,64,'#192328')
        for(let j=0;j<6;j++){
          rect(x+18,y+3+10*j,92,5,'#364347');rect(x+18,y+2+10*j,92,2,'#657579')
        }
      }
      for(const dx of [15,112])for(const y of [182,276,423,519]){
        c.beginPath();c.arc(x+dx,y,3.6,0,Math.PI*2);c.fillStyle='#121a1e';c.fill()
        rect(x+dx-2,y-2,4,3,'#97a2a4')
      }
    }
    for(const y of [140,166,531]){
      rect(10,y,1004,11,'#141f26');rect(10,y+10,1004,3,'#8b978e')
    }
    rect(155,279,714,148,'#1a2529');rect(158,282,708,140,'#28393f')
    rect(158,282,708,3,'#95a6a1');rect(159,416,706,6,'#ec752b')
    for(const x of [35,877]){
      for(let k=0;k<3;k++){
        const start=x+31*k
        c.fillStyle='#ed7329';c.beginPath();c.moveTo(start,394);c.lineTo(start+20,394)
        c.lineTo(start+50,314);c.lineTo(start+30,314);c.fill()
      }
    }
    c.font='900 102px "Arial Black",Arial,sans-serif';c.fillStyle='#e0e4d7'
    c.textBaseline='middle';c.textAlign='center'
    c.fillText('DRYDOCK',512,355,602)
    for(let i=0;i<12800;i++){
      const x=12+rnd()*996,y=72+rnd()*470
      rect(x,y,rnd()*18,.45+rnd(),rnd()>.5?'#f2efce16':'#080f161f')
    }
    for(let i=0;i<500;i++){
      const x=16+125*(i%8)+rnd()*19
      rect(x,132+rnd()*360,rnd()*4,10+rnd()*70,'#2d170912')
    }
    return jpg(c,.88)
  }
  return [jpg(ctx,.79),normal(false),normal(true),bridge()]
}
