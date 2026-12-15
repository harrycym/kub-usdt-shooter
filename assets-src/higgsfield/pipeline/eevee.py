import bpy, sys, math, mathutils
argv = sys.argv[sys.argv.index("--")+1:]; done, path, out = argv[0], argv[1], argv[2]
bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.gltf(filepath=path)
ms=[o for o in bpy.data.objects if o.type=="MESH"]
pts=[o.matrix_world@mathutils.Vector(c) for o in ms for c in o.bound_box]
lo=mathutils.Vector([min(p[i] for p in pts) for i in range(3)]); hi=mathutils.Vector([max(p[i] for p in pts) for i in range(3)])
c=(lo+hi)/2; hz=hi.z-lo.z
sc=bpy.context.scene; sc.render.engine="BLENDER_EEVEE"; sc.render.resolution_x=700; sc.render.resolution_y=1000
sc.world=bpy.data.worlds.new("w"); sc.world.use_nodes=True; sc.world.node_tree.nodes["Background"].inputs[0].default_value=(0.02,0.025,0.03,1)
sc.view_settings.view_transform="AgX"
def light(t,loc,e,col=(1,1,1),size=1):
    d=bpy.data.lights.new(t,"AREA"); d.energy=e; d.color=col; d.size=size
    o=bpy.data.objects.new(t,d); sc.collection.objects.link(o); o.location=loc
    o.rotation_euler=(c-mathutils.Vector(loc)).to_track_quat("-Z","Y").to_euler()
light("key",(c.x-1.5,c.y-2.5,c.z+1.2),300)
light("rim",(c.x+1.5,c.y+2,c.z+1.0),400,(0.6,0.8,1.0))
light("fill",(c.x+2,c.y-2,c.z),60,(1,0.8,0.6))
cd=bpy.data.cameras.new("cam"); cd.lens=85
cam=bpy.data.objects.new("cam",cd); sc.collection.objects.link(cam)
cam.location=(c.x,c.y-hz*3.2,c.z); cam.rotation_euler=(math.radians(90),0,0); sc.camera=cam
sc.render.filepath=out; bpy.ops.render.render(write_still=True)
open(done,"w").write("ok")
