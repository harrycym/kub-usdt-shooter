# Ensambla un personaje listo para Killpot:
#   esqueleto + animaciones de la Universal Animation Library (Quaternius, CC0)
#   + una malla ya pesada a ese esqueleto (mismos nombres de huesos)
# Exporta un GLB con exactamente 3 clips: idle, run, shoot.
# Uso: run.sh assemble.py <mesh.gltf|glb> <out.glb> [mesh_name_filter]
import bpy, sys, mathutils

argv = sys.argv[sys.argv.index("--") + 1:]
done, mesh_path, out_path = argv[0], argv[1], argv[2]
name_filter = argv[3] if len(argv) > 3 else ""
UAL = r"C:/Proyectos_NEW/Claude CODE/herramientas-3d/quaternius/anim/Universal Animation Library[Standard]/Unreal-Godot/UAL1_Standard.glb"
CLIPS = {"idle": "Pistol_Idle_Loop", "run": "Jog_Fwd_Loop", "shoot": "Pistol_Shoot"}
log = []

try:
    bpy.ops.wm.read_factory_settings(use_empty=True)
    # 1) esqueleto + animaciones
    bpy.ops.import_scene.gltf(filepath=UAL)
    ual_objs = set(bpy.data.objects)
    rig = next(o for o in ual_objs if o.type == "ARMATURE")
    for o in list(ual_objs):
        if o.type == "MESH":
            bpy.data.objects.remove(o, do_unlink=True)

    # 2) la malla del personaje
    bpy.ops.import_scene.gltf(filepath=mesh_path)
    new = [o for o in bpy.data.objects if o not in ual_objs]
    meshes = [o for o in new if o.type == "MESH" and o.name != "Icosphere" and name_filter.lower() in o.name.lower()]
    for o in new:
        if o not in meshes:
            bpy.data.objects.remove(o, do_unlink=True)
    for m in meshes:
        mw = m.matrix_world.copy()
        m.parent = rig
        m.matrix_world = mw
        for mod in [x for x in m.modifiers if x.type == "ARMATURE"]:
            m.modifiers.remove(mod)
        mod = m.modifiers.new("Armature", "ARMATURE")
        mod.object = rig
        missing = [g.name for g in m.vertex_groups if g.name not in rig.data.bones]
        if missing:
            log.append(f"WARN {m.name} grupos sin hueso: {missing[:5]}")
        log.append(f"MESH {m.name} tris={sum(len(p.vertices)-2 for p in m.data.polygons)}")

    # 3) dejar solo los 3 clips, con sus nombres del juego
    # el importador de glTF guarda cada animación en una pista NLA propia: se borran todas
    if rig.animation_data:
        for tr in list(rig.animation_data.nla_tracks):
            rig.animation_data.nla_tracks.remove(tr)
        rig.animation_data.action = None
    keep = {}
    for game_name, src in CLIPS.items():
        act = bpy.data.actions.get(src)
        if act is None:
            raise RuntimeError(f"falta la animación {src}")
        act.name = game_name
        act.use_fake_user = True
        keep[game_name] = act
    for act in list(bpy.data.actions):
        if act not in keep.values():
            bpy.data.actions.remove(act)
    rig.animation_data_create()
    rig.animation_data.action = None
    for game_name, act in keep.items():
        tr = rig.animation_data.nla_tracks.new()
        tr.name = game_name
        strip = tr.strips.new(game_name, int(act.frame_range[0]), act)
        strip.name = game_name
        tr.mute = False

    log.append("clips: " + ", ".join(a.name for a in bpy.data.actions))
    # el importador crea una esfera para dibujar huesos: no se exporta
    for o in list(bpy.data.objects):
        if o.type == "MESH" and o not in meshes:
            bpy.data.objects.remove(o, do_unlink=True)
    # 4) medidas
    zs = []
    for m in meshes:
        zs += [(m.matrix_world @ mathutils.Vector(c)).z for c in m.bound_box]
    log.append(f"altura={max(zs)-min(zs):.2f} m, pies en z={min(zs):.2f}")

    # 5) exportar (glTF: +Y arriba, frente de Blender -Y = +Z del juego)
    bpy.ops.export_scene.gltf(
        filepath=out_path, export_format="GLB", use_selection=False,
        export_animations=True, export_animation_mode="NLA_TRACKS",
        export_image_format="JPEG", export_jpeg_quality=85,
        export_apply=False, export_yup=True,
    )
    log.append(f"OK {out_path}")
except Exception as e:
    import traceback
    log.append("ERROR " + traceback.format_exc())
open(done, "w").write("\n".join(log))
