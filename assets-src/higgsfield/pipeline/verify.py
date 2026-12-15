# Abre un GLB exportado, lista sus clips y saca una foto por clip desde el frente del juego (+Z).
# Uso: run.sh verify.py <in.glb> <out_prefix>
import bpy, sys, math, mathutils
argv = sys.argv[sys.argv.index("--") + 1:]
done, path, prefix = argv[0], argv[1], argv[2]
log = []
try:
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.ops.import_scene.gltf(filepath=path)
    rig = next((o for o in bpy.data.objects if o.type == "ARMATURE"), None)
    meshes = [o for o in bpy.data.objects if o.type == "MESH" and o.parent is not None]
    for o in [o for o in bpy.data.objects if o.type == "MESH" and o.parent is None]:
        bpy.data.objects.remove(o, do_unlink=True)  # esfera de dibujo de huesos
    log.append("CLIPS " + ", ".join(f"{a.name}[{a.frame_range[1]-a.frame_range[0]:.0f}]" for a in bpy.data.actions))
    log.append("hand_r " + str(bool(rig and "hand_r" in rig.data.bones)))
    sc = bpy.context.scene
    sc.render.engine = "BLENDER_WORKBENCH"
    sc.display.shading.light = "STUDIO"
    sc.display.shading.color_type = "TEXTURE"
    sc.render.resolution_x, sc.render.resolution_y = 360, 520
    sc.render.film_transparent = False
    sc.world = bpy.data.worlds.new("w"); sc.world.color = (0.08, 0.09, 0.11)
    # el frente del juego es +Z en glTF = -Y en Blender: la cámara va en -Y mirando a +Y
    cam_data = bpy.data.cameras.new("cam"); cam_data.type = "ORTHO"; cam_data.ortho_scale = 2.3
    cam = bpy.data.objects.new("cam", cam_data); sc.collection.objects.link(cam)
    cam.location = (0, -6, 0.95); cam.rotation_euler = (math.radians(90), 0, 0)
    sc.camera = cam
    acts = list(bpy.data.actions)
    if rig and rig.animation_data:
        for t in rig.animation_data.nla_tracks: t.mute = True
        rig.animation_data.action = None
        for pb in rig.pose.bones: pb.matrix_basis = mathutils.Matrix()
    sc.frame_set(1); sc.render.filepath = f"{prefix}_rest.png"; bpy.ops.render.render(write_still=True)
    for a in acts:
        if rig and rig.animation_data:
            # el importador deja una pista NLA por animación: se activa solo la de este clip
            for t in rig.animation_data.nla_tracks:
                t.mute = not any(s.action == a for s in t.strips)
            rig.animation_data.action = None
        f = int(a.frame_range[0] + (a.frame_range[1] - a.frame_range[0]) * 0.4)
        sc.frame_set(f)
        zs = []
        dg = bpy.context.evaluated_depsgraph_get()
        for m in meshes:
            ev = m.evaluated_get(dg)
            zs += [(ev.matrix_world @ v.co).z for v in ev.to_mesh().vertices]
            ev.to_mesh_clear()
        log.append(f"{a.name}: frame {f}, alto {max(zs)-min(zs):.2f} m, pies {min(zs):.2f}")
        sc.render.filepath = f"{prefix}_{a.name}.png"
        bpy.ops.render.render(write_still=True)
except Exception:
    import traceback; log.append("ERROR " + traceback.format_exc())
open(done, "w").write("\n".join(log))
