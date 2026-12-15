# Render de un arma: vista lateral (cámara en -Y) y 3/4. Uso: run.sh weapon_look.py in.glb out_prefix
import bpy, sys, math, mathutils
argv = sys.argv[sys.argv.index("--")+1:]; done, path, out = argv[0], argv[1], argv[2]
bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.gltf(filepath=path)
ms=[o for o in bpy.data.objects if o.type=="MESH"]
pts=[o.matrix_world@mathutils.Vector(c) for o in ms for c in o.bound_box]
lo=mathutils.Vector([min(p[i] for p in pts) for i in range(3)]); hi=mathutils.Vector([max(p[i] for p in pts) for i in range(3)])
c=(lo+hi)/2; L=max(hi-lo)
sc=bpy.context.scene; sc.render.engine="BLENDER_EEVEE"; sc.render.resolution_x=1200; sc.render.resolution_y=600
sc.world=bpy.data.worlds.new("w"); sc.world.use_nodes=True; sc.world.node_tree.nodes["Background"].inputs[0].default_value=(0.03,0.035,0.04,1)
sc.view_settings.view_transform="AgX"
def light(t,loc,e,col=(1,1,1),size=1):
    d=bpy.data.lights.new(t,"AREA"); d.energy=e*L*L; d.color=col; d.size=size*L
    o=bpy.data.objects.new(t,d); sc.collection.objects.link(o); o.location=loc
    o.rotation_euler=(c-mathutils.Vector(loc)).to_track_quat("-Z","Y").to_euler()
light("key",(c.x-L,c.y-2*L,c.z+L),250); light("rim",(c.x+L,c.y+2*L,c.z+L),300,(0.6,0.8,1.0)); light("fill",(c.x+2*L,c.y-L,c.z),60,(1,0.8,0.6))
cd=bpy.data.cameras.new("cam"); cd.lens=85; cam=bpy.data.objects.new("cam",cd); sc.collection.objects.link(cam); sc.camera=cam
for tag,az,el in (("side",0,0),("q",35,15)):
    d=3.6*L; a=math.radians(az); e=math.radians(el)
    cam.location=(c.x+d*math.sin(a)*math.cos(e)*-1, c.y-d*math.cos(a)*math.cos(e), c.z+d*math.sin(e))
    cam.rotation_euler=(c-cam.location).to_track_quat("-Z","Y").to_euler()
    sc.render.filepath=f"{out}_{tag}.png"; bpy.ops.render.render(write_still=True)
open(done,"w").write("ok")
