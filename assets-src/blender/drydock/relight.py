"""Bake the Drydock work lights on the original UV1 charts. No mesh export.
Usage: blender -b --factory-startup --python-exit-code 1 -P relight.py -- source.glb out.png
Process: import the original uncompressed arena, rig visible fixtures and bake diffuse irradiance only.
"""
import sys, os, time
from pathlib import Path
import bpy
from mathutils import Vector
src, dst = [Path(p).resolve() for p in sys.argv[sys.argv.index('--')+1:]]
assert src.is_file() and not dst.exists()
t0=time.monotonic()
bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.gltf(filepath=str(src),merge_vertices=False)
sc=bpy.context.scene
meshes=[m for m in sc.objects if m.type=='MESH']
assert len(meshes)==1
obj=meshes[0]
uv=obj.data.uv_layers
obj.data.calc_loop_triangles()
print('Drydock',len(obj.data.loop_triangles),[x.name for x in uv],flush=True)
assert len(uv)==2 and len(obj.data.loop_triangles)==80952
bpy.context.view_layer.objects.active=obj
obj.select_set(True)
sc.render.engine='CYCLES'
prefs=bpy.context.preferences.addons['cycles'].preferences
for accelerator in ('METAL','OPTIX','CUDA','HIP'):
    try:
        prefs.compute_device_type=accelerator
        prefs.refresh_devices()
    except TypeError:
        continue
    if any(d.type==accelerator for d in prefs.devices):
        for d in prefs.devices:
            d.use=d.type==accelerator
        sc.cycles.device='GPU'
        print('Device',accelerator,flush=True)
        break
sc.cycles.samples=int(os.environ.get('SAMPLES',96))
sc.cycles.max_bounces=3
sc.cycles.diffuse_bounces=2
sc.cycles.use_denoising=True
sc.cycles.seed=71
def pos(p):
    return Vector((p[0],-p[2],p[1]))
def strip(name, at, target, watts, tint, size, length):
    data=bpy.data.lights.new(name,'AREA')
    data.energy=watts
    data.color=tint
    data.shape='RECTANGLE'
    data.size=size
    data.size_y=length
    o=bpy.data.objects.new(name,data)
    sc.collection.objects.link(o)
    o.location=pos(at)
    o.rotation_euler=(pos(target)-o.location).to_track_quat('-Z','Y').to_euler()
# Mirror both ends. Source positions follow the actual strips on the deck and roof.
cold=(.54,.80,1)
turquoise=(.22,.86,1)
warm=(1,.34,.063)
for side in (-1,1):
    for j in range(6):
        x=side*(5+j*2.4)
        for z in (-6.9,-1.8,3.6,7.32):
            power=(222 if j%2==0 else 76) if z!=7.32 else (210 if j%2==0 else 66)
            tint=cold if z!=7.32 else (1,.66,.32)
            strip('Gantry',(x,6.10,z),(x-.55*side,0,z),power,tint,.42,2.35)
    for z in (-5,4):
        strip('Dock glass',(side*19,4.9,z),(side*11,1.1,z),1020,(.36,.7,1),3,4)
    for j in range(7):
        x=side*(5+2*j)
        strip('Under deck',(x,2.595,7.48),(x,0,7.35),44 if j%2==0 else 20,(.48,.82,1),.15,1.52)
    for z in (-3.75,3.75):
        for d in (-.94,.94):
            strip('Lintel',(4.14*side,2.32,z+d),(6*side,1,z+d),13,(.63,.95,1),.13,1.28)
    for offset in (-1,1):
        strip('Vault spill',(1.03*side,1.81,.51*offset),(side*1.6,.12,2*offset),86,warm,.7,1.08)
        strip('Vault foot',(1.035*side,.41,.45*offset),(1.79*side,0,.64*offset),21,warm,.7,.14)
        for x in (side*1,side*3):
            strip('Pump room',(x,3.075,-7+offset*1.38),(x,.3,-7+offset*1.04),84 if abs(x)==3 else 36,turquoise,1.44,.14)
            strip('Vault overhead',(x,4.36,offset*1.38),(x,.5,offset*1.1),56 if abs(x)==3 else 22,(.74,.91,1),1.42,.14)
    for z in (-2.5,2.5):
        strip('Vault trim',(side*1.6,.30,z*.96),(side*1.6,.02,z*.65),34,warm,1.8,.12)
    strip('Header',(side*.98,2.22,0),(side*2.1,2.85,0),95,warm,.15,1.64)
    for z in (-1,1):
        strip('Center beacon',(side*.39,1.68,z*1.01),(side*.6,1.25,z*2.41),110,warm,1,.52)
    strip('Stairs',(side*16,5.78,4.17),(side*16.9,1.9,4),105,(1,.74,.46),1,1.8)
atlas=bpy.data.images.new('Drydock_UV1',4096,4096,alpha=False,float_buffer=True)
for mat in obj.data.materials:
    nt=mat.node_tree
    node=nt.nodes.new('ShaderNodeTexImage')
    node.image=atlas
    nt.nodes.active=node
uv.active_index=1
uv[1].active_render=True
print(len(sc.objects)-1,'fixtures',sc.cycles.samples,'samples',flush=True)
bpy.ops.object.bake(type='DIFFUSE',pass_filter={'DIRECT','INDIRECT'},margin=3,margin_type='EXTEND',uv_layer=uv[1].name)
atlas.file_format='PNG'
atlas.filepath_raw=str(dst)
atlas.save()
print('Saved',dst,'after',round(time.monotonic()-t0,2),'s',flush=True)
