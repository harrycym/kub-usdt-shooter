# Foto de una malla desde frente, costado y espalda (en una sola imagen), y sus medidas.
# Uso: run.sh look.py <in.glb> <out.png>
import bpy, sys, math, mathutils
argv = sys.argv[sys.argv.index("--") + 1:]
done, path, out = argv[0], argv[1], argv[2]
log = []
try:
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.ops.import_scene.gltf(filepath=path)
    ms = [o for o in bpy.data.objects if o.type == "MESH"]
    pts = [o.matrix_world @ mathutils.Vector(c) for o in ms for c in o.bound_box]
    lo = mathutils.Vector((min(p.x for p in pts), min(p.y for p in pts), min(p.z for p in pts)))
    hi = mathutils.Vector((max(p.x for p in pts), max(p.y for p in pts), max(p.z for p in pts)))
    size = hi - lo
    log.append(f"caja x={size.x:.2f} y={size.y:.2f} z={size.z:.2f} min={tuple(round(v,2) for v in lo)}")
    log.append("tris=" + str(sum(len(p.vertices) - 2 for o in ms for p in o.data.polygons)))
    c = (lo + hi) / 2
    sc = bpy.context.scene
    sc.render.engine = "BLENDER_WORKBENCH"
    sc.display.shading.light = "STUDIO"
    sc.display.shading.color_type = "VERTEX" if any(o.data.color_attributes for o in ms) else ("TEXTURE" if any(o.data.uv_layers for o in ms) else "MATERIAL")
    sc.render.resolution_x, sc.render.resolution_y = 900, 520
    sc.world = bpy.data.worlds.new("w"); sc.world.color = (0.1, 0.11, 0.13)
    # tres copias giradas: frente (-Y), costado (+X), espalda (+Y) vistas desde -Y
    span = max(size.x, size.y) * 1.25
    for i, rot in enumerate([0, -90, 180]):
        for o in ms:
            if i == 0:
                o.location -= c
                continue
            d = o.copy(); d.data = o.data; sc.collection.objects.link(d)
            d.rotation_euler = (0, 0, math.radians(rot))
            d.location = mathutils.Vector((i * span, 0, 0)) + (mathutils.Matrix.Rotation(math.radians(rot), 4, "Z") @ (o.location))
    cd = bpy.data.cameras.new("cam"); cd.type = "ORTHO"; cd.ortho_scale = max(size.z * 1.15 * 900 / 520, span * 3.1)
    cam = bpy.data.objects.new("cam", cd); sc.collection.objects.link(cam)
    cam.location = (span, -20, 0); cam.rotation_euler = (math.radians(90), 0, 0); sc.camera = cam
    sc.render.filepath = out
    bpy.ops.render.render(write_still=True)
except Exception:
    import traceback; log.append("ERROR " + traceback.format_exc())
open(done, "w").write("\n".join(log))
