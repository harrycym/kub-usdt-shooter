"""Build the drydock and first-person art from the arena contract.
Usage: blender -b --factory-startup -P assets-src/blender/forge.py
Process: batch faceted extrusions, unwrap in metres, pack independent bake charts,
export sources, then light the static hull in Cycles. See README for compression.
"""
import math, os, re, sys
from math import cos, sin, tau, pi
from pathlib import Path

import bpy
from mathutils import Vector as V

ROOT = Path(__file__).resolve().parents[2]
OUT = Path(__file__).parent
SIZE = int(os.getenv('ATLAS', '4096'))
SAMPLES = int(os.getenv('SAMPLES', '96'))
# sRGB paint, metal fraction, roughness
PALETTE = dict(
    seam=('192226', .44, .54), deck=('607071', .45, .36),
    iron=('455356', .62, .39), alloy=('95a5a1', .6, .29),
    enamel=('adb4a9', .24, .41), jade=('346766', .35, .32),
    oxide=('86463c', .39, .45), grip=('202529', .05, .73),
    ceramic=('d2d2bf', .28, .28), auric=('edbd54', .76, .24),
    white=('dffff7', 0, .3), mint=('55ffff', 0, .25),
    pot=('ff9724', 0, .3), glass=('245255', .3, .17))
LIT = ('pot', 'white', 'mint')


def clear():
    global points, polys, ids, surfaces
    bpy.ops.wm.read_factory_settings(use_empty=True)
    points, polys, ids, surfaces = [], [], [], {}


def xyz(p):
    return (p[0], -p[2], p[1])


def paint(name):
    if name not in surfaces:
        code, metal, rough = PALETTE[name]
        color = [((x / 255 + .055) / 1.055) ** 2.4 for x in bytes.fromhex(code)] + [1]
        m = bpy.data.materials.new(name)
        m.use_nodes = True
        bs = m.node_tree.nodes.get('Principled BSDF').inputs
        bs['Base Color'].default_value = color
        bs['Metallic'].default_value = metal
        bs['Roughness'].default_value = rough
        if name in LIT:
            bs['Emission Color'].default_value = color
            bs['Emission Strength'].default_value = 2.5
        surfaces[name] = m
    return list(surfaces).index(name)


def beam(mat, a, b, w, h=None, bevel=0, sides=0, taper=1., rim=0):
    a, b = V(a), V(b)
    n = (b-a).normalized()
    u = V((0, 1, 0) if abs(n.y) < .95 else (0, 0, 1)).cross(n).normalized()
    v = n.cross(u)
    x, y = w/2, (h or w)/2
    k = min(bevel, x*.96, y*.96)
    if sides:
        path = [(x*cos(tau*i/sides), y*sin(tau*i/sides)) for i in range(sides)]
    elif k:
        path = [(-x+k,-y),(x-k,-y),(x,-y+k),(x,y-k),(x-k,y),(-x+k,y),(-x,y-k),(-x,-y+k)]
    else:
        path = [(-x,-y),(x,-y),(x,y),(-x,y)]
    l = len(path)
    start = len(points)
    m = paint(mat)
    rings = [(a,1), (b,taper)]
    if rim:
        trim = min(rim, (b-a).length*.35, x*.4, y*.4)
        scale = 1-trim/max(x,y)
        rings = [(a,scale),(a+n*trim,1),(b-n*trim,taper),(b,taper*scale)]
    for p, r in rings:
        points.extend(xyz(p+(u*i+v*j)*r) for i,j in path)
    polys.append(tuple(reversed(range(start,start+l))))
    for _ in rings[1:]:
        for i in range(l):
            j, q = start+i, start+(i+1)%l
            polys.append((j,q,q+l,j+l))
        start += l
    polys.append(tuple(range(start,start+l)))
    ids.extend([m]*(2+l*(len(rings)-1)))


def box(mat,x,y,z,w,h,d,k=0,axis=2,rim=0):
    a = V((x,y,z))
    s = (w,h,d)
    offset = V(tuple(s[i]/2 if i == axis else 0 for i in range(3)))
    beam(mat,a-offset,a+offset,s[(2,0,0)[axis]],s[(1,2,1)[axis]],k,rim=rim)


def mesh(name, atlas=False):
    data = bpy.data.meshes.new(name)
    data.from_pydata(points, [], polys)
    obj = bpy.data.objects.new(name,data)
    bpy.context.collection.objects.link(obj)
    for m in surfaces.values():
        data.materials.append(m)
    data.polygons.foreach_set('material_index',ids)
    data.update()
    print(name, len(points), 'vertices', sum(len(f)-2 for f in polys),'triangles',flush=True)
    charts = []
    for f in data.polygons:
        vs = [V(points[i]) for i in f.vertices]
        u = (vs[1]-vs[0]).normalized()
        v = f.normal.cross(u)
        uv = [(p.dot(u),p.dot(v)) for p in vs]
        x,y = map(min,zip(*uv))
        uv = [(i-x,j-y) for i,j in uv]
        w,h = map(max,zip(*uv))
        if h>w:
            w,h = h,w
            uv = [(j,h-i) for i,j in uv]
        charts.append((f.loop_start,w,h,uv))
    base = data.uv_layers.new(name='Metal')
    for idx,w,h,uv in charts:
        for i,t in enumerate(uv):
            pitch = 2 if atlas else .235
            base.data[idx+i].uv = (t[0]/pitch,t[1]/pitch)
    if atlas:
        light = data.uv_layers.new(name='Light')
        charts.sort(key=lambda c: -c[2])
        pad = 3 if SIZE>=4096 else 2
        scale = SIZE/62
        for attempt in range(40):
            x=y=row=0
            layout=[]
            for idx,w,h,uv in charts:
                cw,ch = max(2,math.ceil(w*scale)),max(2,math.ceil(h*scale))
                if x+cw+2*pad>SIZE:
                    y+=row
                    row=x=0
                layout.append((x+pad+.5,y+pad+.5,(cw-1)/max(w,.00001),(ch-1)/max(h,.00001)))
                row=max(row,ch+2*pad)
                x+=cw+2*pad
            if y+row<=SIZE:
                break
            scale *= .925
        assert y+row<=SIZE, 'Atlas too small'
        for (idx,w,h,uv),(x,y,s,t) in zip(charts,layout):
            for i,(a,b) in enumerate(uv):
                light.data[idx+i].uv = ((x+a*s)/SIZE,(y+b*t)/SIZE)
        print('Atlas',SIZE,scale,'texels/m',flush=True)
        data.uv_layers.active_index = 0
        data.uv_layers[0].active_render = True
    bpy.context.view_layer.objects.active = obj
    obj.select_set(True)
    return obj


def export(name):
    bpy.ops.export_scene.gltf(filepath=str(OUT/(name+'.glb')),export_format='GLB',
                              export_texcoords=True,export_yup=True,export_animations=False,
                              export_lights=False,export_cameras=False)


def bounds():
    text = (ROOT/'docs/ARENA.md').read_text()
    items=[]
    for row in text.splitlines():
        if not row.startswith('| `'):
            continue
        name,x,y,z,mirror = [a.strip(' `') for a in row.strip('|').split('|')]
        x1,x2,y1,y2,z1,z2 = map(float,' to '.join((x,y,z)).split(' to '))
        items.append((name,x1,x2,y1,y2,z1,z2))
        if mirror:
            items.append((name,-x2,-x1,y1,y2,z1,z2))
    row = next(r for r in text.splitlines() if r.startswith('**Stairs**'))
    values = list(map(float,re.findall(r'-?\d+(?:\.\d+)?',row)))
    steps,x1,x2,_,_,_,dy,z1,dz,_,z2,*_ = values
    for sign in [-1,1]:
        for i in range(int(steps)):
            items.append(('tread',*sorted((x1*sign,x2*sign)),0,dy*(i+1),z1+dz*i,z2+dz*i))
    assert len(items)==48
    return items


def vault():
    for y,d,w,mat in [
        (.12,.24,2,'iron'),(.29,.1,1.92,'alloy'),(.38,.08,1.82,'pot'),
        (.49,.14,1.92,'seam'),(1.25,1.4,1.68,'glass'),(2,.1,1.85,'seam'),
        (2.105,.09,1.91,'pot'),(2.25,.2,2,'iron'),(2.37,.06,1.62,'alloy')]:
        box(mat,0,y,0,w,d,w,.32,1,.024)
    for a in [-1,1]:
        for b in [-1,1]:
            x,z = a*.78,b*.78
            box('alloy',x,1.27,z,.27,1.92,.27,.07,1)
            box('seam',x,1.23,z,.31,1.13,.31,.08,1)
            for y in [.64,1.82]:
                box('enamel',x,y,z,.36,.26,.36,.1,1)
            box('pot',x,1.26,b*.94,.054,.92,.025)
            box('pot',a*.94,1.26,z,.025,.92,.054)
        for j in range(9):
            y = .65+j*.15
            box('pot',a*.844,y,0,.012,.019,1.32)
            box('pot',0,y,a*.844,1.32,.019,.012)
    for r,y,m in [(1.32,2.42,'seam'),(1.2,2.43,'pot'),(1.12,2.44,'iron'),(.51,2.45,'pot')]:
        beam(m,(0,y-.022,0),(0,y,0),r,sides=32)


def freight(x,z,w,h,d):
    box('seam',x,h/2,z,w-.04,h,d-.04,.095,1)
    for s in [-1,1]:
        for axis,length,depth in [(0,d,w),(2,w,d)]:
            def plate(mat,t,y,l,b,dist,k=0):
                off = (depth*.5+dist)*s
                if axis==0:
                    box(mat,x+off,y,z+t,.048,b,l,k,0)
                else:
                    box(mat,x+t,y,z+off,l,b,.048,k)
            plate('jade' if h<2 else 'oxide',0,h/2,length-.26,h-.19,-.017,.14)
            plate('iron',0,h/2,length-.54,h*.52,.01,.085)
            for t in [-1,1]:
                plate('alloy',t*(length/2-.19),h/2,.12,h-.08,.028,.035)
                plate('enamel',t*(length/2-.31),h*.73,.07,h*.28,.03)
            for i in range(4 if h<2 else 9):
                plate('seam',0,h*.32+i*.145,length-.74,.075,.025,.025)
            plate('white',0,h-.15,.32,.028,.048)
        box('alloy',x,h-.055,z+s*(d/2-.05),w,.11,.13,.03)
    box('iron',x,h,z,w-.26,.055,d-.26,.08,1)


def bulkhead(x,z,w,h,d):
    box('seam',x,h/2,z,w,h,d)
    for side in [-1,1]:
        face = x+side*w/2
        box('iron',face+side*.02,3.5,z,.05,6.96,d-.12,.23,0)
        for i in [1.4,4.98]:
            box('enamel',face+side*.05,i,z,.05,2.44,d-.42,.19,0)
            box('jade',face+side*.078,i-.71,z,.02,.25,d-.52)
        for k in [-1,1]:
            box('alloy',face+side*.05,3.5,z+k*(d/2-.082),.09,6.98,.16,.03,1)
            box('white',face+side*.084,2.3,z+k*(d/2-.31),.022,1.63,.046)
        for j in range(4):
            box('seam',face+side*.08,2.99+j*.175,z,.035,.095,d-.51)
        for j in range(4):
            cx = x-3+j*2
            off = z+side*(d/2+.021)
            box('iron',cx,1.69,off,1.98,3.34,.06,.13)
            box('alloy',cx,1.95,off+.032*side,1.82,1.99,.021,.12)
            box('jade',cx,.61,off+.035*side,1.89,.37,.026,.09)
            box('white',cx,.29,off+.052*side,1.32,.046,.032)
            for k in [-1,1]:
                box('seam',cx+k*.8,1.97,off+.057*side,.09,1.64,.03,.03)


def turbine(side,z):
    x = side*24
    for at,r,m in [(2,9,'iron'),(1.8,8.5,'seam'),(1.72,7.6,'mint'),(1.64,7.45,'seam'),(.5,2.4,'alloy'),(.42,2,'iron'),(.38,1.1,'mint')]:
        beam(m,(x+side*at,3,z),(x+side*(at+.24),3,z),r,sides=40)
    for j in range(28):
        t = tau*j/28
        beam('iron' if j%2 else 'alloy',(x+.6*side,3+cos(t),z+sin(t)),
             (x+1.46*side,3+3.6*cos(t+.41),z+3.6*sin(t+.41)),.19,.48,.043)
    for j in range(6):
        zz=z-3.5+j*1.4
        beam('iron',(side*21,-7,zz),(side*21,15,zz),.2,sides=8)
    for y in [-.7,6.1]:
        box('white',side*22,y,z,.14,.13,6.2)


def fittings():
    # Shallow conduits along the playable perimeter. Their brackets, lenses and
    # recessed service doors stay within the collision plane tolerance.
    for s in (-1,1):
        z=9*s
        for i in range(3):
            y=5.77+.145*i
            beam('oxide' if i==1 else 'alloy',(-18,y,z-.042*s),(18,y,z-.042*s),.097,sides=8)
        for j in range(12):
            x=-16.5+3*j
            box('seam',x,5.915,z-.045*s,.15,.5,.103,.037)
            box('alloy',x,5.915,z-.094*s,.108,.48,.01)
        for j in range(18):
            x=-17+2*j
            for y in [1.33,4.2]:
                # Vents are recessed in the light painted wall cassettes.
                box('seam',x+.46,y+.46,z-.081*s,.44,.264,.02,.04)
                for k in range(4):
                    box('iron',x+.46,y+.38+k*.055,z-.094*s,.38,.022,.01)
                for a in [-1,1]:
                    box('iron',x+a*.79,y+.45,z-.078*s,.032,.51,.029)
                    box('alloy',x+a*.79,y+.18,z-.089*s,.071,.032,.017)
        # Raised route and stair sides: a different cadence than the low passage.
        for j in range(4):
            x=s*4.089
            z=5.5+j
            box('seam',x,1.41,z,.015,.41,.64,.058,0)
            for k in range(5):
                box('iron',x+s*.008,1.279+.065*k,z,.005,.023,.58)
            beam('jade',(s*4.091,1.95,z-.28),(s*4.091,2.25,z+.28),.012,.11)
            box('white',x,2.58,z,.011,.034,.36)
        for i in range(1,12):
            h=(i+1)*.25
            z=1.4+.4*i
            x=s*15.981
            box('seam',x,h*.5,z,.035,h-.06,.356,.06,0)
            box('jade',x-.024*s,h*.5,z,.027,h-.16,.283,.05,0)
            box('alloy',x-.038*s,h-.18,z,.038,.077,.18)
        for j in range(7):
            x=s*(5+2*j)
            box('iron',x,2.802,5.977,1.98,.19,.05,.04)
            for k in range(4):
                box('seam',x-.69+.46*k,2.793,5.941,.21,.079,.027,.024)
            box('iron',x,2.739,7.49,.21,.18,2.97,.042)
            box('white',x,2.655,7.49,.105,.038,1.66)
        # The lower passage and the vault have recessed service pipes.
        for z in ([-5,-2.5,2.5] if s==1 else []):
            face=1 if z==-2.5 else -1
            for j in range(2):
                beam('iron' if j==0 else 'alloy',(-4,.47+j*.12,z+face*.059),
                     (4,.47+j*.12,z+face*.059),.078,sides=8)
            for j in range(4):
                box('iron',-3+j*2,.53,z+face*.06,.11,.28,.073)
        # Box truss in the unoccupied space above each bank of lights.
        for i in range(5):
            x=s*(5+i*2.4)
            for z in [-5.1,.74,5.32]:
                beam('alloy',(x,6.14,z),(x+s*1.2,6.91,z),.13,.14)
                beam('alloy',(x+s*1.2,6.91,z),(x+s*2.4,6.14,z),.13,.14)
                box('iron',x+s*1.2,6.13,z,2.4,.115,.19)
        # Vertical switchgear on the hall piers and narrow alignment lamps.
        for z in [-3.75,3.75]:
            for i in [-1,1]:
                x=s*4.086
                box('seam',x,4.96,z+i*.745,.02,1.41,.094)
                for y in [4.41,5.52]:
                    box('alloy',s*4.093,y,z+i*.745,.011,.113,.061)
            for y in [1.02,2.25,4.6,5.86]:
                for k in [-1,1]:
                    beam('iron',(s*4.068,y,z+.62*k),(s*4.092,y,z+.62*k),.053,sides=6)
        for j in range(5):
            for z in [-7.17,1.91,5.49]:
                x=s*(5.15+j*2.18)
                box('seam',x,.008,z,.8,.008,.22,.041,1)
                for k in range(7):
                    box('iron',x+.104*(k-3),.016,z,.052,.01,.171)
        # Thick pressure seals and diagonal cables behind the end windows.
        for j in [-1,1]:
            for y in [1.06,5.44]:
                box('seam',s*18.18,y,j*4.48,.38,.17,8.99)
                box('alloy',s*18.04,y,j*4.48,.155,.055,8.99)
            for i in range(3):
                z=j*(i*3+1.5)
                for k in [-1,1]:
                    beam('iron',(s*18.22,.81,z+1.38*k),(s*18.22,1.53,z+.64*k),.14,.27,.036)
                    beam('iron',(s*18.22,5.74,z+1.38*k),(s*18.22,5.06,z+.64*k),.14,.27,.036)
                box('white',s*18.048,1.19,z,.12,.031,.71)
        for k in range(8):
            x=s*(20.8+k*.41)
            beam('iron',(x,-6,-9+k*.6),(x,11,6+k*.61),.1,sides=7)
    # Projection rings and clamps sit on the glass housing.
    for i in range(24):
        a=i*tau/24
        x,z=.725*cos(a),.725*sin(a)
        beam('iron',(x,2.384,z),(x,2.426,z),.078,sides=8)
    for s in [-1,1]:
        for j in [-1,1]:
            for y in [.58,1.91]:
                box('alloy',s*.84,y,j*.51,.15,.1,.33,.03,0)
                box('alloy',j*.51,y,s*.84,.33,.1,.15,.03)


def hull():
    box('seam',0,-.105,0,36,.15,18)
    box('seam',0,7.14,0,36,.28,18)
    for i in range(18):
        x=-17+i*2
        for j in range(9):
            z=-8+2*j
            box('deck',x,-.04,z,1.987,.08,1.985,.049,1)
            for s in [-1,1]:
                box('iron',x+s*.81,.002,z,.034,.005,1.98)
                if j%2==0:
                    box('seam',x+s*.89,.003,z+.77,.052,.007,.21)
        for s in [-1,1]:
            z=8.975*s
            box('iron',x,3.52,z,1.973,6.91,.056,.15)
            for y in [1.33,4.2]:
                box('alloy',x,y,z-.035*s,1.78,2.35,.033,.15)
                box('jade',x,y-.61,z-.054*s,1.64,.3,.025)
                box('seam',x,y+.85,z-.06*s,1.36,.115,.02,.04)
            box('seam',x-.95,3.5,z-.03*s,.11,6.99,.084)
            box('white',x,2.71,z-.043*s,1.5,.066,.05)
    for s in [-1,1]:
        for z in [-2.18,2.18,-5.25,5.22]:
            box('enamel',10.86*s,.007,z,13.62,.009,.073)
            for j in range(9):
                box('jade',(4.5+1.5*j)*s,.008,z+.09,.86,.009,.082)
        # Deep machine bays. The collision plane remains a sealed window.
        x = s*18
        for y,h in [(.39,.78),(6.35,1.3)]:
            box('iron',x+s*.25,y,0,.5,h,18)
            box('alloy',x,y+(h/2-.13)*(1 if y<1 else -1),0,.12,.17,18)
        for z in [-9,-6,-3,0,3,6,9]:
            box('iron',x,3.25,z,.16,5,.21,.044,1)
            box('white',x-s*.08,3.25,z,.025,2.43,.044)
        box('seam',x+11*s,3,0,.4,32,60)
        for z in [-5,5]:
            turbine(s,z)
        for j in range(6):
            x=s*(5+2.4*j)
            box('iron',x,6.66,0,.37,.62,18,.1)
            for z in [-6.9,-1.8,3.6,7.32]:
                box('seam',x,6.34,z,.78,.26,2.98,.095)
                box('white',x,6.19,z,.45,.049,2.54,.049,1)
        for j in range(11):
            z=-8.4+j*1.56
            beam('iron' if j%3 else 'oxide',(s*4,6.77,z),(s*18,6.77,z),.41,sides=10)
            for a in [5.5,10.7,15.5]:
                beam('alloy',(s*a,6.77,z),(s*(a+.13),6.77,z),.49,sides=10)
            for i in range(10):
                def wire(t):
                    return (s*(5+4.8*t),6.92-(.46+.37*sin(j)**2)*sin(pi*t),z+.51)
                beam('seam',wire(i/10),wire((i+1)/10),.048,sides=5)
        for x in [-3,-1,1,3]:
            for y,z in [(3.2,-7),(4.5,0)]:
                box('iron',x,y-.033,z,1.98,.053,3.88,.15,1)
                box('white',x,y-.067,z+s*1.38,1.6,.036,.14)
    for name,x1,x2,y1,y2,z1,z2 in bounds():
        x,y,z = (x1+x2)/2,(y1+y2)/2,(z1+z2)/2
        w,h,d = x2-x1,y2-y1,z2-z1
        if name=='west_wall':
            continue
        if name=='pot':
            vault()
        elif name.endswith('_crate') or name=='container':
            freight(x,z,w,h,d)
        elif name.endswith('_block'):
            bulkhead(x,z,w,h,d)
        elif name.startswith('railing'):
            for level in [3.09,3.55,3.95]:
                box('alloy',x,level,z,w,.093,d,.028,0)
            for k in range(5):
                box('iron',x-2+k,3.5,z,.096,1,d,.025,1)
                if k<4:
                    beam('jade',(x-2+k,3.08,z),(x-1+k,3.94,z),.063,.08)
        elif name=='tread':
            box('iron',x,y,z,w,h,d)
            box('alloy',x,y2,z,w,.034,d-.022)
            box('white',x,y2-.043,z1,w-.31,.027,.024)
        elif name in ('bridge','catwalk'):
            box('seam',x,y,z,w,h,d)
            for k in range(round(w*6)):
                box('deck',x1+(k+.5)/6,3.008,z,.127,.026,d)
            for k in range(round(w)):
                box('alloy',x1+k+.04,3.016,z,.075,.022,d)
            for p in [-1,1]:
                box('jade',x,3.02,z+p*(d/2-.12),w,.033,.16)
                box('white',x,2.87,z+p*d/2,w,.043,.038)
            if name=='bridge':
                for s in [-1,1]:
                    for j in range(4):
                        box('iron',4*s,1.42,5.5+j,.09,2.75,.98,.08,0)
                        box('alloy',4.057*s,1.42,5.5+j,.057,2.26,.74,.12,0)
        elif name=='pillar':
            box('iron',x,y,z,w,h,d,.14,1)
            for level in [.32,2.86,5.85]:
                box('jade',x,level,z,1.11,.4,1.11,.14,1)
            for s in [-1,1]:
                box('enamel',x+s*.5,1.62,z,.09,1.92,.59,.1,0)
                box('white',x,1.62,z+s*.51,.104,1.8,.03)
        else:
            box('seam',x,y,z,w,h,d)


def bake(obj):
    scene = bpy.context.scene
    scene.render.engine='CYCLES'
    prefs=bpy.context.preferences.addons['cycles'].preferences
    for mode in ['METAL','OPTIX','CUDA','HIP']:
        try:
            prefs.compute_device_type=mode
            prefs.refresh_devices()
        except TypeError:
            continue
        if any(d.type==mode for d in prefs.devices):
            for dev in prefs.devices:
                dev.use = dev.type==mode
            scene.cycles.device='GPU'
            print('Cycles',mode,flush=True)
            break
    scene.cycles.samples=SAMPLES
    scene.cycles.max_bounces=3
    scene.cycles.diffuse_bounces=2
    scene.cycles.use_denoising=True
    def light(pos,energy,width,tint,target=None):
        lamp=bpy.data.lights.new('Strip','AREA')
        lamp.energy=energy
        lamp.color=tint
        lamp.shape='DISK'
        lamp.size=width
        o=bpy.data.objects.new('Strip',lamp)
        scene.collection.objects.link(o)
        o.location=xyz(pos)
        if target:
            o.rotation_euler=(V(xyz(target))-o.location).to_track_quat('-Z','Y').to_euler()
    for side in [-1,1]:
        for x in [5,9.8,14.6]:
            for z in [-7,-1.8,3.6,7.32]:
                light((side*x,5.96,z),195 if z==3.6 else 248,1.62,(.73,.97,1))
        for z in [-5,4]:
            light((side*19,5,z),820,3,(.48,.78,.94),(side*12,1,z))
        light((side*11,2.5,7.6),83,1.4,(.59,.83,.94))
        light((side*1.5,3.3,0),124,1.6,(1,.41,.076))
        light((side*2.9,4.22,0),135,1.5,(.76,1,.98))
        light((side*2.25,2.94,-7),126,1.9,(.68,.89,1))
    atlas=bpy.data.images.new('Bake',SIZE,SIZE,alpha=False,float_buffer=True)
    for mat in surfaces.values():
        nodes=mat.node_tree.nodes
        tex=nodes.new('ShaderNodeTexImage')
        tex.image=atlas
        nodes.active=tex
    obj.data.uv_layers.active_index=1
    obj.data.uv_layers[1].active_render=True
    bpy.ops.object.bake(type='DIFFUSE',pass_filter={'DIRECT','INDIRECT'},margin=3,
                        margin_type='EXTEND',uv_layer='Light')
    atlas.filepath_raw=str(OUT/'map_arena_light.png')
    atlas.file_format='PNG'
    atlas.save()
    print('Saved',atlas.filepath_raw,flush=True)


if __name__=='__main__' and not os.getenv('GUN_ONLY'):
    clear()
    hull()
    fittings()
    arena=mesh('Drydock',True)
    export('map_arena')
    if not os.getenv('SKIP_BAKE'):
        bake(arena)


def gauntlet(support):
    # Model +X is the player's left after the view model turns towards -Z.
    s = 1 if support else -1
    z = .31 if support else -.006
    y = -.037 if support else -.055
    wrist = V((s*.079,y-.036,z-.055))
    elbow = V((.43,-.24,-.226) if support else (-.284,-.206,-.34))
    def at(t):
        return wrist.lerp(elbow,t)
    beam('grip',at(-.062),elbow,.092,.1,sides=12,taper=1.53)
    for i in range(6):
        t=i*.027
        beam('iron',at(t),at(t+.017),.112,.111,sides=12,rim=.002)
    for t,b,diam,m in [(.16,.22,.129,'alloy'),(.22,.25,.126,'mint'),(.25,.32,.141,'seam'),
                         (.32,.54,.145,'enamel'),(.55,.75,.155,'iron'),(.76,1,.163,'alloy')]:
        beam(m,at(t),at(b),diam,diam*.98,.038,taper=1.052,rim=.006)
    for j in [-1,1]:
        offset = V((.043*j,.069,0))
        beam('seam',at(.33)+offset,at(.71)+offset,.029,.014,.005)
        for i in range(6):
            a = .36+i*.052
            beam('alloy',at(a)+offset,at(a+.023)+offset,.033,.022,.004)
    palm=V((s*.045,y,z))
    beam('grip',wrist,palm+V((0,.02,.036)),.096,.089,.029,taper=.92,rim=.009)
    beam('iron',wrist+V((s*.022,.019,.018)),palm+V((s*.026,.029,.022)),.071,.052,.017,rim=.009)
    for i in range(4):
        if support:
            fz = z+(i-1.5)*.023
            joints=[(.061,y+.008,fz),(.027,y-.018,fz),(-.018,y-.018,fz),(-.052,y+.008,fz),(-.055,y+.039,fz)]
        else:
            fy=y+.04-i*.022
            joints=[(-.048,fy,z+.014),(-.03,fy,z+.041),(.001,fy,z+.052),(.029,fy,z+.038),(.035,fy,z+.015)]
        for j,(p,q) in enumerate(zip(joints,joints[1:])):
            beam('grip',p,q,.024,.023,sides=8,rim=.002)
            if j in [0,2]:
                beam('iron',V(p).lerp(V(q),.12),V(p).lerp(V(q),.86),.026,.026,sides=8)
    thumb=[palm+V((s*.012,.012,-.029)), V((s*.076,y+.06,z-.031)), V((s*.073,y+.08,z+.002)),V((s*.065,y+.082,z+.036))]
    for j,(p,q) in enumerate(zip(thumb,thumb[1:])):
        beam('iron' if j==1 else 'grip',p,q,.037,.039,sides=10,rim=.004)


def blaster(fp,gold):
    clear()
    shell='auric' if gold else 'ceramic'
    trim='auric' if gold else 'jade'
    box('grip',0,-.037,.004,.052,.154,.074,.013,1,.005)
    box('seam',0,.069,.17,.119,.123,.546,.029,2,.014)
    box('iron',0,.046,.32,.092,.139,.166,.021,2,.006)
    for z,d,r,m in [(.405,.125,.113,'seam'),(.449,.032,.144,trim),(.498,.056,.124,'alloy'),
                     (.532,.034,.118,'mint'),(.56,.052,.127,'iron'),(.592,.031,.083,'seam'),
                     (.61,.014,.066,'mint')]:
        beam(m,(0,.071,z-d/2),(0,.071,z+d/2),r,sides=12,rim=.003)
    for s in [-1,1]:
        box(shell,s*.063,.076,.026,.032,.12,.241,.022,0,.004)
        box('iron',s*.081,.074,.021,.012,.083,.184,.016,0)
        box('mint',s*.088,.055,.018,.003,.006,.122)
        box(trim,s*.057,.079,.329,.035,.116,.236,.014,0,.005)
        box('seam',s*.076,.093,.314,.008,.053,.176,.009,0)
        for j in range(7):
            z=.25+j*.021
            beam('alloy',(s*.082,.07,z),(s*.082,.117,z+.014),.009,.011,.003)
        beam('alloy',(s*.045,.11,.115),(s*.045,.11,.492),.021,sides=8)
        box('mint',s*.053,.141,.292,.009,.005,.218)
        box('iron',s*.047,.137,.056,.037,.044,.273,.008,2,.006)
        box(shell,s*.048,.145,.061,.034,.035,.209,.009,2,.005)
        for j in range(3):
            box('seam',s*.047,.163,.092+j*.022,.034,.003,.008)
    box('seam',0,.144,.32,.072,.029,.325,.009,2,.005)
    for i in range(9):
        box('alloy',0,.16,.232+i*.026,.071,.009,.012,.003,0)
    box('iron',0,.124,.48,.079,.112,.039,.015,2,.005)
    box('mint',0,.167,.457,.013,.016,.004)
    # Recessed readout flanked by light guides.
    box('iron',0,.078,-.098,.151,.146,.067,.024,2,.008)
    box(trim,0,.078,-.13,.142,.127,.019,.024,2,.004)
    box('grip',0,.079,-.142,.126,.105,.016,.018,2,.003)
    box('seam',0,.085,-.151,.099,.072,.005,.01)
    for s in [-1,1]:
        box('mint',s*.057,.078,-.151,.004,.048,.004)
        for y in [.038,.123]:
            beam('alloy',(s*.044,y,-.154),(s*.044,y,-.149),.009,sides=6)
    for j in range(7):
        box('alloy',(j-3)*.011,.038,-.151,.006,.006,.003)
    for sign in [-1,1]:
        for i in range(4):
            z=.009+i*.018
            beam('seam',(sign*.086,.086,z),(sign*.086,.106,z-.006),.0045,.004)
        for z in [-.047,.081]:
            for y in [.06,.099]:
                beam('alloy',(sign*.086,y,z),(sign*.089,y,z),.008,sides=6)
                beam('seam',(sign*.089,y,z),(sign*.09,y,z),.004,sides=6)
        box('seam',sign*.049,.163,.013,.017,.003,.055,.004,1)
        box('mint',sign*.049,.165,.013,.005,.002,.047)
        for i in range(4):
            box('alloy',sign*.069,.055+i*.014,-.112,.015,.006,.024)
        if fp:
            for i in range(6):
                z=.247+i*.023
                box('seam',sign*.023,.165,z,.013,.005,.009,.002)
            for y in [.039,.123]:
                beam('seam',(sign*.044,y,-.155),(sign*.044,y,-.154),.005,sides=6)
                beam('alloy',(sign*.044,y,-.156),(sign*.044,y,-.155),.002,sides=6)
            for i in range(5):
                box('grip',sign*.057,.06+.009*i,-.153,.005,.001,.002)
    if fp:
        gauntlet(False)
        gauntlet(True)
    obj=mesh('Arc')
    for name,pos in [('muzzle',(0,.071,.618)),('readout',(0,.085,-.155))]:
        node=bpy.data.objects.new(name,None)
        node.parent=obj
        node.location=xyz(pos)
        bpy.context.collection.objects.link(node)
    export('gun'+('_fp' if fp else '')+('_gold' if gold else ''))


if __name__=='__main__':
    for first in [False,True]:
        for gilded in [False,True]:
            blaster(first,gilded)
