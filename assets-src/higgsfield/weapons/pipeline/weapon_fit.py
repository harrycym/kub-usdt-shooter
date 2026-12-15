# Lleva el arma al marco de gun.glb: empuñadura en el origen, cañón hacia +Z, Y arriba, largo ~0.80 m; reduce y exporta.
import bpy, sys, math, mathutils, bmesh
argv=sys.argv[sys.argv.index("--")+1:]; done,src,out,tris=argv[0],argv[1],argv[2],int(argv[3])
GRIP=float(argv[4]) if len(argv)>4 else 0.74; LEN=0.80
bpy.ops.wm.read_factory_settings(use_empty=True); bpy.ops.import_scene.gltf(filepath=src)
ms=[o for o in bpy.data.objects if o.type=="MESH"]
bpy.ops.object.select_all(action="DESELECT")
for o in ms: o.select_set(True)
bpy.context.view_layer.objects.active=ms[0]
if len(ms)>1: bpy.ops.object.join()
g=bpy.context.view_layer.objects.active
for o in [o for o in bpy.data.objects if o!=g]: bpy.data.objects.remove(o)
g.parent=None; bpy.ops.object.transform_apply(location=True,rotation=True,scale=True)
bm=bmesh.new(); bm.from_mesh(g.data); bmesh.ops.remove_doubles(bm,verts=bm.verts,dist=0.0003); bm.to_mesh(g.data); bm.free()
vs=[v.co.copy() for v in g.data.vertices]
lo=mathutils.Vector([min(v[i] for v in vs) for i in range(3)]); hi=mathutils.Vector([max(v[i] for v in vs) for i in range(3)])
# Blender: glTF Y-up -> Z-up. Largo en X (boca en -X), alto en Z.
L=hi.x-lo.x; s=LEN/L
gx=lo.x+GRIP*L; gz=lo.z+0.42*(hi.z-lo.z); gy=(lo.y+hi.y)/2
M=mathutils.Matrix.Translation((-gx,-gy,-gz))
R=mathutils.Matrix.Rotation(math.radians(90),4,"Z")  # -X (boca) -> -Y en Blender = +Z en glTF
g.data.transform(mathutils.Matrix.Scale(s,4)@R@M); g.data.update()
cur=len(g.data.polygons)
if cur>tris:
    d=g.modifiers.new("dec","DECIMATE"); d.ratio=tris/cur; bpy.ops.object.modifier_apply(modifier="dec")
g.name="Rifle"; g.data.name="Rifle"
vs=[v.co for v in g.data.vertices]
print("tris",len(g.data.polygons),"bbox",[round(min(v[i] for v in vs),3) for i in range(3)],[round(max(v[i] for v in vs),3) for i in range(3)])
bpy.ops.export_scene.gltf(filepath=out,export_format="GLB",use_selection=False,export_yup=True)
open(done,"w").write("ok")
