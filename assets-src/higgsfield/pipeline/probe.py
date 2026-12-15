import bpy, sys, mathutils
argv = sys.argv[sys.argv.index("--")+1:]; done, path = argv[0], argv[1]; log=[]
try:
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.ops.import_scene.gltf(filepath=path)
    rig = next(o for o in bpy.data.objects if o.type=="ARMATURE")
    m = next(o for o in bpy.data.objects if o.type=="MESH" and o.parent)
    ad = rig.animation_data
    log.append(f"action={ad.action.name if ad and ad.action else None} tracks={[ (t.name,t.mute) for t in ad.nla_tracks] if ad else None}")
    log.append(f"rig mw={[round(x,3) for x in rig.matrix_world.to_euler()]} scale={rig.scale[:]}, mesh mw={[round(x,3) for x in m.matrix_world.to_euler()]} parent_type={m.parent_type}")
    def ext():
        dg=bpy.context.evaluated_depsgraph_get(); ev=m.evaluated_get(dg); me=ev.to_mesh()
        xs=[(ev.matrix_world@v.co).x for v in me.vertices]; r=(round(min(xs),2),round(max(xs),2)); ev.to_mesh_clear(); return r
    log.append(f"raw x: {round(min(v.co.x for v in m.data.vertices),2)},{round(max(v.co.x for v in m.data.vertices),2)}")
    log.append(f"evaluado al importar: {ext()}")
    if ad:
        for t in ad.nla_tracks: t.mute=True
        ad.action=None
    for pb in rig.pose.bones: pb.matrix_basis=mathutils.Matrix()
    bpy.context.view_layer.update()
    log.append(f"evaluado sin pose: {ext()}")
    log.append("mods: " + str([(x.type, x.object.name if getattr(x,'object',None) else None) for x in m.modifiers]))
except Exception:
    import traceback; log.append(traceback.format_exc())
open(done,"w").write("\n".join(log))
# --- fotos: reposo y idle, frente y costado ---
import math
sc=bpy.context.scene; sc.render.engine="BLENDER_WORKBENCH"; sc.display.shading.light="STUDIO"; sc.display.shading.color_type="TEXTURE"
sc.render.resolution_x, sc.render.resolution_y = 500, 500
sc.world=bpy.data.worlds.new("w"); sc.world.color=(0.1,0.11,0.13)
for o in [o for o in bpy.data.objects if o.type=="MESH" and not o.parent]: bpy.data.objects.remove(o, do_unlink=True)
cd=bpy.data.cameras.new("c"); cd.type="ORTHO"; cd.ortho_scale=2.2; cam=bpy.data.objects.new("c",cd); sc.collection.objects.link(cam); sc.camera=cam
def shot(tag, frontal):
    if frontal: cam.location=(0,-6,0.95); cam.rotation_euler=(math.radians(90),0,0)
    else: cam.location=(6,0,0.95); cam.rotation_euler=(math.radians(90),0,math.radians(90))
    sc.render.filepath=path.replace(".glb",f"_{tag}.png"); bpy.ops.render.render(write_still=True)
shot("restF",True)
ad=rig.animation_data; ad.action=bpy.data.actions["idle"]
if ad.action.slots: ad.action_slot=ad.action.slots[0]
sc.frame_set(10); shot("idleF",True); shot("idleS",False)
open(done,"a").write("\nfotos OK")
