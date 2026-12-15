# Convierte una malla generada (sin textura, sin huesos, en pose A) en un personaje listo para Killpot:
#  1. la mide: 1,80 m, pies en 0, centrada, mirando al frente del juego
#  2. la baja a ~14k triángulos
#  3. la pinta proyectando las vistas frente / costado / espalda (horneado a una textura 1024)
#  4. le pasa los pesos del cuerpo base de Quaternius (CC0) puesto en la misma pose
#  5. la devuelve a la pose de reposo del esqueleto (inverso del skinning)
#  6. la ata al esqueleto con los clips idle, run, shoot y exporta GLB
# Variante PBR: conserva textura, normal y metal/rugosidad del modelo de origen.
# Uso: run.sh build_character_pbr.py <shape.glb> <prep_dir> <name> <out.glb> [tris]
import bpy, bmesh, sys, json, math, os
import mathutils
from mathutils import Vector, Matrix

argv = sys.argv[sys.argv.index("--") + 1:]
done, shape_path, prep_dir, name, out_path = argv[:5]
TRIS = int(argv[5]) if len(argv) > 5 else 14000
HEIGHT = 1.80
ROOT = r"C:/Proyectos_NEW/Claude CODE/herramientas-3d/quaternius"
UAL = ROOT + "/anim/Universal Animation Library[Standard]/Unreal-Godot/UAL1_Standard.glb"
BASE = ROOT + "/base/Universal Base Characters[Standard]/Base Characters/Godot - UE/Superhero_Male_FullBody.gltf"
CLIPS = {"idle": "Pistol_Idle_Loop", "run": "Jog_Fwd_Loop", "shoot": "Pistol_Shoot"}
log = []


def tris_of(o):
    return sum(len(p.vertices) - 2 for p in o.data.polygons)


def activate(o):
    for x in bpy.context.view_layer.objects:
        x.select_set(False)
    o.select_set(True)
    bpy.context.view_layer.objects.active = o


def apply_all(o):
    activate(o)
    bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)


def world_box(objs):
    pts = [o.matrix_world @ Vector(c) for o in objs for c in o.bound_box]
    lo = Vector((min(p.x for p in pts), min(p.y for p in pts), min(p.z for p in pts)))
    hi = Vector((max(p.x for p in pts), max(p.y for p in pts), max(p.z for p in pts)))
    return lo, hi


try:
    bpy.ops.wm.read_factory_settings(use_empty=True)
    sc = bpy.context.scene

    # ---------- esqueleto + animaciones ----------
    bpy.ops.import_scene.gltf(filepath=UAL)
    rig = next(o for o in bpy.data.objects if o.type == "ARMATURE")
    for o in [o for o in bpy.data.objects if o.type == "MESH"]:
        bpy.data.objects.remove(o, do_unlink=True)
    before = set(bpy.data.objects)

    # ---------- cuerpo base (solo para los pesos) ----------
    bpy.ops.import_scene.gltf(filepath=BASE)
    new = [o for o in bpy.data.objects if o not in before]
    base = max((o for o in new if o.type == "MESH"), key=lambda o: len(o.data.vertices))
    for o in new:
        if o is not base:
            bpy.data.objects.remove(o, do_unlink=True)
    bmw = base.matrix_world.copy()
    base.parent = None
    base.matrix_world = bmw
    for m in list(base.modifiers):
        base.modifiers.remove(m)
    mod = base.modifiers.new("Armature", "ARMATURE"); mod.object = rig
    before = set(bpy.data.objects)

    # ---------- malla generada ----------
    bpy.ops.import_scene.gltf(filepath=shape_path)
    gen_objs = [o for o in bpy.data.objects if o not in before]
    g = next(o for o in gen_objs if o.type == "MESH")
    for o in gen_objs:
        if o is not g:
            if o.type != "MESH":
                continue
            bpy.data.objects.remove(o, do_unlink=True)
    gmw = g.matrix_world.copy(); g.parent = None; g.matrix_world = gmw
    for o in [o for o in bpy.data.objects if o not in before and o is not g]:
        bpy.data.objects.remove(o, do_unlink=True)
    apply_all(g)
    # Meshy parte la malla en las costuras de la textura: se sueldan (las UV viven en las esquinas, no se pierden)
    bm = bmesh.new(); bm.from_mesh(g.data)
    nv = len(bm.verts)
    bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=0.0005)
    log.append(f"costuras soldadas: {nv - len(bm.verts)} vértices")
    bm.to_mesh(g.data); bm.free(); g.data.update()
    lo, hi = world_box([g])
    s = HEIGHT / (hi.z - lo.z)
    g.scale = (s, s, s); apply_all(g)
    lo, hi = world_box([g])
    g.location = (-(lo.x + hi.x) / 2, -(lo.y + hi.y) / 2, -lo.z); apply_all(g)
    # el generador deja una placa fina de suelo pegada a los pies: se corta lo que está a menos de 1,5 cm
    bm = bmesh.new(); bm.from_mesh(g.data)
    bmesh.ops.delete(bm, geom=[v for v in bm.verts if v.co.z < 0.015], context="VERTS")
    loose = [v for v in bm.verts if not v.link_faces]
    bmesh.ops.delete(bm, geom=loose, context="VERTS")
    bm.to_mesh(g.data); bm.free(); g.data.update()
    lo, hi = world_box([g])
    s2 = HEIGHT / (hi.z - lo.z); g.scale = (s2, s2, s2); apply_all(g)
    lo, hi = world_box([g])
    g.location = (-(lo.x + hi.x) / 2, -(lo.y + hi.y) / 2, -lo.z); apply_all(g)
    log.append(f"generada: {tris_of(g)} tris, escala {s:.3f}")
    # centrar por el torso (no por la caja: una cola o una mochila la corren) y alinear con la columna del esqueleto
    ts = sorted([v.co for v in g.data.vertices if 0.55 * HEIGHT < v.co.z < 0.75 * HEIGHT], key=lambda c: c.y)
    if ts:
        ymid = (ts[0].y + ts[-1].y) / 2
        xs_ = sorted(c.x for c in ts); xmid = (xs_[0] + xs_[-1]) / 2
        spine_y = (rig.matrix_world @ rig.data.bones["spine_02"].head_local).y
        g.location = (-xmid, spine_y - ymid, 0); apply_all(g)
        log.append(f"centrado por el torso: corrido {(spine_y - ymid)*100:.0f} cm en profundidad")

    # ---------- bajar triángulos ----------
    if tris_of(g) > TRIS:
        d = g.modifiers.new("Dec", "DECIMATE"); d.ratio = TRIS / tris_of(g) * 0.98
        activate(g); bpy.ops.object.modifier_apply(modifier=d.name)
    activate(g); bpy.ops.object.shade_smooth()
    log.append(f"reducida a {tris_of(g)} tris")

    # PBR: se conserva el material y las UV de origen (Meshy/Higgsfield); no se proyectan las vistas
    if False:
        # ---------- UV ----------
        activate(g)
        bpy.ops.object.mode_set(mode="EDIT")
        bpy.ops.mesh.select_all(action="SELECT")
        bpy.ops.uv.smart_project(angle_limit=math.radians(60), island_margin=0.004)
        bpy.ops.object.mode_set(mode="OBJECT")

        # ---------- textura por proyección (horneado) ----------
        info = json.load(open(os.path.join(prep_dir, f"{name}_views.json")))
        lo, hi = world_box([g])
        mat = bpy.data.materials.new(name + "_mat"); mat.use_nodes = True
        nt = mat.node_tree; N = nt.nodes; L = nt.links
        for n in list(N):
            N.remove(n)
        out = N.new("ShaderNodeOutputMaterial")
        geo = N.new("ShaderNodeNewGeometry")
        sep = N.new("ShaderNodeSeparateXYZ"); L.new(geo.outputs["Position"], sep.inputs[0])
        nsep = N.new("ShaderNodeSeparateXYZ"); L.new(geo.outputs["Normal"], nsep.inputs[0])

        def lin(src_socket, a, b):  # a*x + b
            m = N.new("ShaderNodeMath"); m.operation = "MULTIPLY_ADD"
            L.new(src_socket, m.inputs[0]); m.inputs[1].default_value = a; m.inputs[2].default_value = b
            return m.outputs[0]

        def proj(view, coord_socket, c_lo, c_hi, flip):
            b = info[view]
            # u: c_lo..c_hi -> u0..u1 (o al revés si flip); v: z lo..hi -> v0..v1
            if not flip:
                a = (b["u1"] - b["u0"]) / (c_hi - c_lo); u = lin(coord_socket, a, b["u0"] - a * c_lo)
            else:
                a = -(b["u1"] - b["u0"]) / (c_hi - c_lo); u = lin(coord_socket, a, b["u1"] - a * c_lo)
            av = (b["v1"] - b["v0"]) / (hi.z - lo.z); v = lin(sep.outputs["Z"], av, b["v0"] - av * lo.z)
            comb = N.new("ShaderNodeCombineXYZ"); L.new(u, comb.inputs[0]); L.new(v, comb.inputs[1])
            tex = N.new("ShaderNodeTexImage")
            tex.image = bpy.data.images.load(os.path.join(prep_dir, f"{name}_{view}_fill.png"))
            tex.extension = "EXTEND"
            L.new(comb.outputs[0], tex.inputs[0])
            return tex.outputs["Color"]

        # frente: cámara en -Y, la derecha de la imagen = +X
        c_front = proj("front", sep.outputs["X"], lo.x, hi.x, False)
        # espalda: cámara en +Y, la derecha de la imagen = -X
        c_back = proj("back", sep.outputs["X"], lo.x, hi.x, True)
        # costado: el personaje mira a la derecha de la imagen; su frente es -Y, así que u crece con -Y.
        c_side = proj("side", sep.outputs["Y"], lo.y, hi.y, True)

        def weight(sock, sign, power=3.0):
            m = N.new("ShaderNodeMath"); m.operation = "MULTIPLY"; L.new(sock, m.inputs[0]); m.inputs[1].default_value = sign
            mx = N.new("ShaderNodeMath"); mx.operation = "MAXIMUM"; L.new(m.outputs[0], mx.inputs[0]); mx.inputs[1].default_value = 0.0
            p = N.new("ShaderNodeMath"); p.operation = "POWER"; L.new(mx.outputs[0], p.inputs[0]); p.inputs[1].default_value = power
            return p.outputs[0]

        wf = weight(nsep.outputs["Y"], -1.0)
        wb = weight(nsep.outputs["Y"], 1.0)
        ab = N.new("ShaderNodeMath"); ab.operation = "ABSOLUTE"; L.new(nsep.outputs["X"], ab.inputs[0])
        ws = weight(ab.outputs[0], 1.0)
        # pequeño peso fijo al frente para caras que miran arriba/abajo
        tot = N.new("ShaderNodeMath"); tot.operation = "ADD"; L.new(wf, tot.inputs[0]); L.new(wb, tot.inputs[1])
        tot2 = N.new("ShaderNodeMath"); tot2.operation = "ADD"; L.new(tot.outputs[0], tot2.inputs[0]); L.new(ws, tot2.inputs[1])
        tot3 = N.new("ShaderNodeMath"); tot3.operation = "ADD"; L.new(tot2.outputs[0], tot3.inputs[0]); tot3.inputs[1].default_value = 0.02

        def scaled(col, w):
            d = N.new("ShaderNodeMath"); d.operation = "DIVIDE"; L.new(w, d.inputs[0]); L.new(tot3.outputs[0], d.inputs[1])
            vm = N.new("ShaderNodeVectorMath"); vm.operation = "SCALE"; L.new(col, vm.inputs[0]); L.new(d.outputs[0], vm.inputs["Scale"])
            return vm.outputs[0]

        a1 = N.new("ShaderNodeVectorMath"); a1.operation = "ADD"
        L.new(scaled(c_front, wf), a1.inputs[0]); L.new(scaled(c_back, wb), a1.inputs[1])
        a2 = N.new("ShaderNodeVectorMath"); a2.operation = "ADD"
        L.new(a1.outputs[0], a2.inputs[0]); L.new(scaled(c_side, ws), a2.inputs[1])
        # resto del peso (0.02) al frente
        d0 = N.new("ShaderNodeMath"); d0.operation = "DIVIDE"; d0.inputs[0].default_value = 0.02; L.new(tot3.outputs[0], d0.inputs[1])
        vm0 = N.new("ShaderNodeVectorMath"); vm0.operation = "SCALE"; L.new(c_front, vm0.inputs[0]); L.new(d0.outputs[0], vm0.inputs["Scale"])
        a3 = N.new("ShaderNodeVectorMath"); a3.operation = "ADD"; L.new(a2.outputs[0], a3.inputs[0]); L.new(vm0.outputs[0], a3.inputs[1])
        emit = N.new("ShaderNodeEmission"); L.new(a3.outputs[0], emit.inputs["Color"])
        L.new(emit.outputs[0], out.inputs["Surface"])
        bake_img = bpy.data.images.new(name + "_albedo", 1024, 1024)
        tgt = N.new("ShaderNodeTexImage"); tgt.image = bake_img
        N.active = tgt
        g.data.materials.clear(); g.data.materials.append(mat)
        sc.render.engine = "CYCLES"; sc.cycles.samples = 1; sc.cycles.device = "CPU"
        sc.render.bake.margin = 8
        activate(g)
        bpy.ops.object.bake(type="EMIT")
        tex_path = os.path.splitext(out_path)[0] + "_albedo.png"
        bake_img.filepath_raw = tex_path; bake_img.file_format = "PNG"; bake_img.save()
        log.append("textura horneada " + tex_path)

        # material final: la textura horneada, mate y algo metálico
        for n in list(N):
            N.remove(n)
        out = N.new("ShaderNodeOutputMaterial"); bsdf = N.new("ShaderNodeBsdfPrincipled")
        t = N.new("ShaderNodeTexImage"); t.image = bake_img
        L.new(t.outputs["Color"], bsdf.inputs["Base Color"]); L.new(bsdf.outputs[0], out.inputs["Surface"])
        bsdf.inputs["Roughness"].default_value = 0.55; bsdf.inputs["Metallic"].default_value = 0.25

    # ---------- ajustar los hombros del esqueleto al ancho de la malla ----------
    gv = [g.matrix_world @ v.co for v in g.data.vertices]
    activate(rig); bpy.ops.object.mode_set(mode="EDIT")
    eb = rig.data.edit_bones
    for side, sgn in (("l", 1), ("r", -1)):
        ua = eb[f"upperarm_{side}"]
        hz = (rig.matrix_world @ ua.head).z
        hx = (rig.matrix_world @ ua.head).x
        sl = [p.x * sgn for p in gv if abs(p.z - hz) < 0.04]
        if not sl:
            continue
        edge = max(sl)
        want = edge - 0.11  # el centro de la articulación queda ~11 cm dentro del borde del hombro
        dx = want - hx * sgn
        if dx > 0.02:
            off = Vector((dx * sgn, 0, 0))
            chain = [ua] + list(ua.children_recursive)
            for b in chain:
                b.head += off; b.tail += off
            eb[f"clavicle_{side}"].tail = ua.head.copy()
            log.append(f"hombro {side}: movido {dx*100:.0f} cm hacia afuera")
    bpy.ops.object.mode_set(mode="OBJECT")
    bpy.context.view_layer.update()

    # ---------- poner el esqueleto en la pose de la malla (brazos) ----------
    bpy.context.view_layer.update()
    verts = [v.co.copy() for v in g.data.vertices]
    arm_w = rig.matrix_world
    activate(rig); bpy.ops.object.mode_set(mode="POSE")
    for side, sgn in (("l", 1), ("r", -1)):
        pb = rig.pose.bones[f"upperarm_{side}"]
        sh = arm_w @ pb.head
        cand = [v for v in verts if sgn * v.x > sgn * sh.x + 0.12 and v.z > 0.45 * HEIGHT]
        if not cand:
            continue
        zmin = min(v.z for v in cand)
        hand = [v for v in cand if v.z < zmin + 0.10]
        target = sum(hand, Vector()) / len(hand)
        cur = (arm_w @ pb.tail) - sh
        want = target - sh
        rot = cur.normalized().rotation_difference(want.normalized())
        # rotación en espacio del mundo alrededor del hombro -> matriz del hueso en espacio de armadura
        M = arm_w.inverted() @ Matrix.Translation(sh) @ rot.to_matrix().to_4x4() @ Matrix.Translation(-sh) @ arm_w @ pb.matrix
        pb.matrix = M
        bpy.context.view_layer.update()
        log.append(f"brazo {side}: girado {math.degrees(rot.angle):.0f} grados, hombro {tuple(round(c,2) for c in sh)}, mano {tuple(round(c,2) for c in target)}, punta hueso {tuple(round(c,2) for c in arm_w @ rig.pose.bones['hand_'+side].tail)}")
    bpy.ops.object.mode_set(mode="OBJECT")
    bpy.context.view_layer.update()

    # ---------- pesos: hueso más cercano, mezclado solo con su padre e hijos ----------
    segs = {}
    for pb in rig.pose.bones:
        if pb.name == "root" or "leaf" in pb.name:
            continue
        segs[pb.name] = (arm_w @ pb.head, arm_w @ pb.tail)
    fam = {}
    for n in segs:
        b = rig.data.bones[n]
        fam[n] = {n} | ({b.parent.name} if b.parent and b.parent.name in segs else set()) | {c.name for c in b.children if c.name in segs}

    def seg_dist(p, a, b):
        ab = b - a; t = max(0.0, min(1.0, (p - a).dot(ab) / max(ab.length_squared, 1e-9)))
        return (p - (a + ab * t)).length

    for vg in list(g.vertex_groups):
        g.vertex_groups.remove(vg)
    groups = {n: g.vertex_groups.new(name=n) for n in segs}
    FALL = float(os.environ.get("KP_FALL", "0.035"))  # metros: cuánto se mezclan dos huesos vecinos (bajo = piezas rígidas)
    cross = 0
    dists = []
    labels = []
    for v in g.data.vertices:
        p = g.matrix_world @ v.co
        d = {n: seg_dist(p, *segs[n]) for n in segs}
        dists.append(d)
        labels.append(min(d, key=d.get))
    # un vértice es brazo solo si se llega a él desde el brazo superior pasando por vértices de brazo
    nbr = [[] for _ in g.data.vertices]
    for e in g.data.edges:
        a, b = e.vertices; nbr[a].append(b); nbr[b].append(a)
    relabeled = 0
    for sd in ("l", "r"):
        ub = rig.data.bones["upperarm_" + sd]
        aset = {ub.name} | {c.name for c in ub.children_recursive}
        seen = set(i for i, l in enumerate(labels) if l == ub.name)
        stack = list(seen)
        while stack:
            i = stack.pop()
            for j in nbr[i]:
                if j not in seen and labels[j] in aset:
                    seen.add(j); stack.append(j)
        for i, l in enumerate(labels):
            if l in aset and i not in seen:
                d = dists[i]
                labels[i] = min((n for n in d if n not in aset), key=d.get)
                relabeled += 1
    # la cabeza entera (cara, barba, casco) va rígida al hueso de la cabeza: si no, el mentón se estira hacia el cuello
    head_z = (arm_w @ rig.pose.bones["neck_01"].head).z + 0.04
    arms = set()
    for sd in ("l", "r"):
        cb = rig.data.bones["upperarm_" + sd]; arms |= {cb.name} | {c.name for c in cb.children_recursive}
    to_head = 0
    for i, v in enumerate(g.data.vertices):
        pw = g.matrix_world @ v.co
        if pw.z > head_z and abs(pw.x) < 0.13 and labels[i] not in arms and labels[i] != "Head":
            labels[i] = "Head"; to_head += 1
    log.append(f"vértices pasados a la cabeza: {to_head}")
    for i, v in enumerate(g.data.vertices):
        d = dists[i]; n0 = labels[i]
        if n0 == "Head":
            groups["Head"].add([v.index], 1.0, "REPLACE"); continue
        ws = {n: math.exp(-(d[n] - d[n0]) / FALL) for n in fam[n0]}
        ws = dict(sorted(ws.items(), key=lambda kv: -kv[1])[:3])
        t = sum(ws.values())
        for n, w in ws.items():
            if w / t > 0.02:
                groups[n].add([v.index], w / t, "REPLACE")
    log.append(f"vértices que no eran brazo: {relabeled}")
    if os.environ.get("KP_DEBUG"):
        pal = {"upperarm": (1, .1, .1, 1), "lowerarm": (1, .6, 0, 1), "hand": (1, 1, 0, 1), "clavicle": (0, 1, 1, 1), "spine": (0, .3, 1, 1), "thigh": (0, .8, 0, 1), "pelvis": (.6, 0, 1, 1)}
        ca = g.data.color_attributes.new("lab", "FLOAT_COLOR", "POINT")
        for i, l in enumerate(labels):
            c = next((v for k, v in pal.items() if l.startswith(k)), None)
            if c is None and any(f in l for f in ("index", "middle", "ring", "pinky", "thumb")): c = (1, 1, 0, 1)
            ca.data[i].color = c or (.5, .5, .5, 1)
        for x in bpy.context.view_layer.objects: x.select_set(x is g)
        bpy.ops.export_scene.gltf(filepath=os.path.splitext(out_path)[0] + "_labels.glb", export_format="GLB", use_selection=True, export_animations=False, export_skins=False, export_materials="NONE")
        g.data.color_attributes.remove(ca)
    # aviso: aristas que unen mano/antebrazo con piernas o cadera (membranas del generador)
    arm_low = set()
    for sd in ("l", "r"):
        b = rig.data.bones["lowerarm_" + sd]; arm_low |= {b.name} | {c.name for c in b.children_recursive}
    legs = {"pelvis", "thigh_l", "thigh_r"}
    for e in g.data.edges:
        a, b = labels[e.vertices[0]], labels[e.vertices[1]]
        if (a in arm_low and b in legs) or (b in arm_low and a in legs):
            cross += 1
    log.append(f"pesos propios: {len(groups)} huesos; aristas brazo-cadera: {cross}")
    # cortar las caras que unen un brazo con el cuerpo fuera del hombro (membranas del generador)
    arm_all = {}
    for sd in ("l", "r"):
        b = rig.data.bones["upperarm_" + sd]
        for n in {b.name} | {c.name for c in b.children_recursive}:
            arm_all[n] = sd
    shoulder = {"clavicle_l", "clavicle_r", "spine_03", "spine_02", "neck_01", "Head"}
    bm = bmesh.new(); bm.from_mesh(g.data); bm.verts.ensure_lookup_table()
    kill = []
    for f in bm.faces:
        labs = [labels[v.index] for v in f.verts]
        sides = {arm_all[l] for l in labs if l in arm_all}
        core = [l for l in labs if l not in arm_all]
        if (len(sides) > 1) or (sides and any(l not in shoulder for l in core)):
            # el hombro se permite solo si la parte del brazo es el brazo superior
            if sides and all(l in shoulder for l in core) and all(l.startswith("upperarm") for l in labs if l in arm_all):
                continue
            kill.append(f)
    bmesh.ops.delete(bm, geom=kill, context="FACES")
    bmesh.ops.delete(bm, geom=[v for v in bm.verts if not v.link_faces], context="VERTS")
    # piezas sueltas muy chicas que quedaron del corte
    seen = set(); small = []
    for f in bm.faces:
        if f in seen:
            continue
        comp = []; stack = [f]; seen.add(f)
        while stack:
            x = stack.pop(); comp.append(x)
            for e in x.edges:
                for y in e.link_faces:
                    if y not in seen:
                        seen.add(y); stack.append(y)
        if len(comp) < 120:
            small += comp
    bmesh.ops.delete(bm, geom=small, context="FACES")
    bmesh.ops.delete(bm, geom=[v for v in bm.verts if not v.link_faces], context="VERTS")
    bm.to_mesh(g.data); bm.free(); g.data.update()
    log.append(f"caras de membrana cortadas: {len(kill)}, trocitos sueltos: {len(small)} caras")
    bpy.data.objects.remove(base, do_unlink=True)

    # ---------- deshacer la pose: llevar la malla al reposo del esqueleto ----------
    bone_idx = {vg.index: vg.name for vg in g.vertex_groups}
    skin = {}
    for nm in bone_idx.values():
        if nm in rig.pose.bones:
            pb = rig.pose.bones[nm]
            skin[nm] = arm_w @ pb.matrix @ pb.bone.matrix_local.inverted() @ arm_w.inverted()
    log.append("skin upperarm_l ang=%.1f" % math.degrees(skin.get("upperarm_l", Matrix()).to_quaternion().angle) if "upperarm_l" in skin else "skin sin upperarm_l: " + ",".join(list(skin)[:8]))
    xs = sorted(g.data.vertices, key=lambda v: -v.co.x)[:1]
    for v in xs: log.append("vert mas a la izq " + str(tuple(round(c,2) for c in v.co)) + " grupos " + str([(bone_idx.get(e.group), round(e.weight,2)) for e in v.groups]))
    moved = 0
    for v in g.data.vertices:
        acc = Matrix(((0, 0, 0, 0), (0, 0, 0, 0), (0, 0, 0, 0), (0, 0, 0, 0))); tw = 0.0
        for ge in v.groups:
            nm = bone_idx.get(ge.group)
            if nm in skin and ge.weight > 0:
                acc = acc + skin[nm] * ge.weight; tw += ge.weight
        if tw > 0:
            acc = acc * (1.0 / tw)
            v.co = acc.inverted_safe() @ v.co
            moved += 1
    g.data.update()
    log.append(f"vértices devueltos al reposo: {moved}/{len(g.data.vertices)}")
    for pb in rig.pose.bones:
        pb.matrix_basis = Matrix()

    # ---------- atar al esqueleto ----------
    g.parent = rig; g.matrix_parent_inverse = rig.matrix_world.inverted()
    m = g.modifiers.new("Armature", "ARMATURE"); m.object = rig
    g.name = name

    # ---------- clips ----------
    if rig.animation_data:
        for tr in list(rig.animation_data.nla_tracks):
            rig.animation_data.nla_tracks.remove(tr)
        rig.animation_data.action = None
    keep = {}
    for game_name, src in CLIPS.items():
        act = bpy.data.actions[src]; act.name = game_name; act.use_fake_user = True; keep[game_name] = act
    for act in list(bpy.data.actions):
        if act not in keep.values():
            bpy.data.actions.remove(act)
    rig.animation_data_create(); rig.animation_data.action = None
    for game_name, act in keep.items():
        tr = rig.animation_data.nla_tracks.new(); tr.name = game_name
        st = tr.strips.new(game_name, int(act.frame_range[0]), act); st.name = game_name
    for o in [o for o in bpy.data.objects if o.type == "MESH" and o is not g]:
        bpy.data.objects.remove(o, do_unlink=True)

    bpy.ops.export_scene.gltf(filepath=out_path, export_format="GLB", export_animations=True,
                              export_animation_mode="NLA_TRACKS", export_image_format="JPEG",
                              export_jpeg_quality=88, export_yup=True)
    log.append(f"OK {out_path} tris={tris_of(g)}")
except Exception:
    import traceback
    log.append("ERROR " + traceback.format_exc())
open(done, "w").write("\n".join(log))
