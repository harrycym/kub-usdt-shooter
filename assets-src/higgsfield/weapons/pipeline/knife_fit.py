# Karambit al marco del juego: empuñadura en el origen, Y arriba (filo hacia arriba), hoja hacia +Z, plano de la hoja vertical; largo 0.26 m.
import bpy, sys, math, mathutils, bmesh
argv=sys.argv[sys.argv.index("--")+1:]; done,src,out,tris=argv[0],argv[1],argv[2],int(argv[3]); SIZE=0.26
bpy.ops.wm.read_factory_settings(use_empty=True); bpy.ops.import_scene.gltf(filepath=src)
ms=[o for o in bpy.data.objects if o.type=="MESH"]
bpy.ops.object.select_all(action="DESELECT")
for o in ms: o.select_set(True)
bpy.context.view_layer.objects.active=ms[0]
if len(ms)>1: bpy.ops.object.join()
g=bpy.context.view_layer.objects.active
for o in [o for o in bpy.data.objects if o!=g]: bpy.data.objects.remove(o)
g.parent=None; bpy.ops.object.transform_apply(location=True,rotation=True,scale=True)
vs=[v.co.copy() for v in g.data.vertices]
lo=mathutils.Vector([min(v[i] for v in vs) for i in range(3)]); hi=mathutils.Vector([max(v[i] for v in vs) for i in range(3)])
D=hi-lo; s=SIZE/max(D.x,D.z)
gx=lo.x+0.30*D.x; gz=lo.z+0.35*D.z; gy=(lo.y+hi.y)/2   # centro del mango (abajo a la izquierda)
M=mathutils.Matrix.Translation((-gx,-gy,-gz))
R=mathutils.Matrix.Rotation(math.radians(-90),4,"Z")     # hoja (+X) -> -Y Blender = +Z glTF; plano vertical
g.data.transform(mathutils.Matrix.Scale(s,4)@R@M); g.data.update()
cur=len(g.data.polygons)
if cur>tris:
    d=g.modifiers.new("dec","DECIMATE"); d.ratio=tris/cur; bpy.ops.object.modifier_apply(modifier="dec")
g.name="Karambit"; g.data.name="Karambit"
vs=[v.co for v in g.data.vertices]
print("tris",len(g.data.polygons),"bbox",[round(min(v[i] for v in vs),3) for i in range(3)],[round(max(v[i] for v in vs),3) for i in range(3)])
bpy.ops.export_scene.gltf(filepath=out,export_format="GLB",use_selection=False,export_yup=True)
open(done,"w").write("ok")
