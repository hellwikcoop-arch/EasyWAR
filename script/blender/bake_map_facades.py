"""Запікає текстури фасадів 3D-карти (src/public/map-assets/fac_*.jpg) у Blender.

Для кожної з п'яти категорій забудови (facades.json: 0 — приватні будинки, 1 — багатоповерхівки,
2 — промислові й комерційні, 3 — громадські, 4 — гаражі й сараї) скрипт моделює один плитковий фрагмент
фасаду в натуральну величину (tileW × tileH метрів): стіну з нішами вікон, рамами, підвіконнями,
лоджіями, цоколем і карнизом, освітлює сонцем і рендерить його ортографічною камерою в Cycles.
Знімок кадровано точно по плитці, тому текстура повторюється без швів; низ знімка — рівень землі,
як того очікує `map-app.js` (uv v = висота / tileH).

Запуск без інтерфейсу (з кореня репозиторію):
    blender -b -P script/blender/bake_map_facades.py -- [--out src/public/map-assets] [--cat 0,1] [--size 512]

У відкритому Blender (MCP або текстовий редактор): exec(open(path).read()); run(out_dir, cats=[0])

Ліцензія результату: CC0-1.0 (власна генерація проєкту). Розміри плиток не змінюються —
facades.json лишається як є.
"""
import bmesh
import bpy
import json
import math
import os
import sys
from mathutils import Vector

TILES = {
    0: ("fac_house.jpg", 6.0, 3.2),
    1: ("fac_panel.jpg", 15.63, 14.0),
    2: ("fac_ind.jpg", 8.0, 4.0),
    3: ("fac_pub.jpg", 6.0, 3.6),
    4: ("fac_shed.jpg", 4.0, 3.0),
}


# ---------- сцена ----------
def reset_scene():
    bpy.ops.wm.read_homefile(use_empty=True)
    scene = bpy.context.scene
    scene.render.engine = "CYCLES"
    scene.cycles.samples = 64
    scene.cycles.use_denoising = True
    try:
        scene.cycles.device = "GPU"
    except TypeError:
        pass
    scene.view_settings.view_transform = "Standard"
    scene.view_settings.look = "None"
    scene.render.film_transparent = False
    world = bpy.data.worlds.new("sky")
    world.use_nodes = True
    bg = next(n for n in world.node_tree.nodes if n.type == "BACKGROUND")
    bg.inputs[0].default_value = (0.82, 0.80, 0.78, 1.0)
    bg.inputs[1].default_value = 0.25
    scene.world = world
    return scene


def new_object(name, bm, mat=None):
    me = bpy.data.meshes.new(name)
    bm.to_mesh(me)
    bm.free()
    ob = bpy.data.objects.new(name, me)
    bpy.context.scene.collection.objects.link(ob)
    if mat is not None:
        me.materials.append(mat)
    return ob


def cube_into(bm, x0, x1, y0, y1, z0, z1):
    """Додає у bmesh паралелепіпед з нормалями назовні. y: 0 — площина фасаду, +y — углиб."""
    r = bmesh.ops.create_cube(bm, size=1.0)
    verts = r["verts"]
    for v in verts:
        v.co.x = x0 + (v.co.x + 0.5) * (x1 - x0)
        v.co.y = y0 + (v.co.y + 0.5) * (y1 - y0)
        v.co.z = z0 + (v.co.z + 0.5) * (z1 - z0)
    return verts


def box(name, x0, x1, y0, y1, z0, z1, mat):
    bm = bmesh.new()
    cube_into(bm, x0, x1, y0, y1, z0, z1)
    return new_object(name, bm, mat)


def quad(name, x0, x1, z0, z1, y, mat):
    """Вертикальна площина у площині y, нормаль у бік камери (-y)."""
    bm = bmesh.new()
    vs = [bm.verts.new(p) for p in ((x0, y, z0), (x0, y, z1), (x1, y, z1), (x1, y, z0))]
    bm.faces.new(vs)
    return new_object(name, bm, mat)


def cut(wall, cutters, name):
    """Віднімає від стіни об'єднаний різак (ніші вікон, шви панелей)."""
    bm = bmesh.new()
    for c in cutters:
        cube_into(bm, *c)
    cutter = new_object(name, bm)
    cutter.hide_render = True
    cutter.hide_viewport = True
    mod = wall.modifiers.new("cut", "BOOLEAN")
    mod.operation = "DIFFERENCE"
    mod.object = cutter
    solvers = [i.identifier for i in mod.bl_rna.properties["solver"].enum_items]
    mod.solver = "EXACT" if "EXACT" in solvers else solvers[0]
    return cutter


# ---------- матеріали ----------
def principled(name, color, rough=0.8, metallic=0.0, spec=0.3):
    mat = bpy.data.materials.new(name)
    mat.use_nodes = True
    nt = mat.node_tree
    bsdf = next(n for n in nt.nodes if n.type == "BSDF_PRINCIPLED")
    bsdf.inputs["Base Color"].default_value = (*color, 1.0)
    bsdf.inputs["Roughness"].default_value = rough
    bsdf.inputs["Metallic"].default_value = metallic
    if "Specular IOR Level" in bsdf.inputs:
        bsdf.inputs["Specular IOR Level"].default_value = spec
    return mat, nt, bsdf


def mat_plaster(name, color, grain=90.0, strength=0.12, rough=0.85):
    """Штукатурка/бетон: дрібний шум у колір і рельєф."""
    mat, nt, bsdf = principled(name, color, rough)
    coord = nt.nodes.new("ShaderNodeTexCoord")
    noise = nt.nodes.new("ShaderNodeTexNoise")
    noise.inputs["Scale"].default_value = grain
    noise.inputs["Detail"].default_value = 6.0
    noise.inputs["Roughness"].default_value = 0.7
    nt.links.new(coord.outputs["Object"], noise.inputs["Vector"])
    ramp = nt.nodes.new("ShaderNodeValToRGB")
    ramp.color_ramp.elements[0].position = 0.35
    ramp.color_ramp.elements[0].color = (*[c * 0.86 for c in color], 1.0)
    ramp.color_ramp.elements[1].position = 0.7
    ramp.color_ramp.elements[1].color = (*[min(1.0, c * 1.06) for c in color], 1.0)
    nt.links.new(noise.outputs["Fac"], ramp.inputs["Fac"])
    nt.links.new(ramp.outputs["Color"], bsdf.inputs["Base Color"])
    bump = nt.nodes.new("ShaderNodeBump")
    bump.inputs["Strength"].default_value = strength
    bump.inputs["Distance"].default_value = 0.02
    nt.links.new(noise.outputs["Fac"], bump.inputs["Height"])
    nt.links.new(bump.outputs["Normal"], bsdf.inputs["Normal"])
    return mat


def mat_brick(name, color1, color2, mortar, scale=1.0, width=0.25, height=0.065):
    mat, nt, bsdf = principled(name, color1, 0.9)
    coord = nt.nodes.new("ShaderNodeTexCoord")
    mapping = nt.nodes.new("ShaderNodeMapping")
    mapping.inputs["Scale"].default_value = (1.0, 1.0, 1.0)
    nt.links.new(coord.outputs["Object"], mapping.inputs["Vector"])
    # цегла кладеться у площині xz: обертаємо координати так, щоб z став другою віссю текстури
    mapping.inputs["Rotation"].default_value = (math.radians(90), 0.0, 0.0)
    brick = nt.nodes.new("ShaderNodeTexBrick")
    brick.inputs["Scale"].default_value = scale
    brick.inputs["Mortar Size"].default_value = 0.012
    brick.inputs["Mortar Smooth"].default_value = 0.4
    brick.inputs["Bias"].default_value = 0.0
    brick.inputs["Brick Width"].default_value = width
    brick.inputs["Row Height"].default_value = height
    brick.inputs["Color1"].default_value = (*color1, 1.0)
    brick.inputs["Color2"].default_value = (*color2, 1.0)
    brick.inputs["Mortar"].default_value = (*mortar, 1.0)
    nt.links.new(mapping.outputs["Vector"], brick.inputs["Vector"])
    nt.links.new(brick.outputs["Color"], bsdf.inputs["Base Color"])
    bump = nt.nodes.new("ShaderNodeBump")
    bump.inputs["Strength"].default_value = 0.35
    bump.inputs["Distance"].default_value = 0.02
    nt.links.new(brick.outputs["Fac"], bump.inputs["Height"])
    nt.links.new(bump.outputs["Normal"], bsdf.inputs["Normal"])
    return mat


def mat_corrugated(name, color, pitch=0.11, strength=0.5, rough=0.55):
    """Профнастил: хвиля по z (вертикальні гофри) через bump."""
    mat, nt, bsdf = principled(name, color, rough, metallic=0.15, spec=0.5)
    coord = nt.nodes.new("ShaderNodeTexCoord")
    wave = nt.nodes.new("ShaderNodeTexWave")
    wave.wave_type = "BANDS"
    wave.bands_direction = "X"
    wave.wave_profile = "SIN"
    wave.inputs["Scale"].default_value = 1.0 / pitch
    wave.inputs["Distortion"].default_value = 0.0
    nt.links.new(coord.outputs["Object"], wave.inputs["Vector"])
    bump = nt.nodes.new("ShaderNodeBump")
    bump.inputs["Strength"].default_value = strength
    bump.inputs["Distance"].default_value = 0.03
    nt.links.new(wave.outputs["Fac"], bump.inputs["Height"])
    nt.links.new(bump.outputs["Normal"], bsdf.inputs["Normal"])
    return mat


def mat_glass(name, tint=(0.10, 0.14, 0.19)):
    mat, nt, bsdf = principled(name, tint, 0.06, metallic=0.55, spec=0.9)
    return mat


def mat_flat(name, color, rough=0.6, metallic=0.0):
    return principled(name, color, rough, metallic)[0]


# ---------- спільні елементи ----------
class Facade:
    def __init__(self, cat, W, H):
        self.cat, self.W, self.H = cat, W, H
        self.cutters = []   # ніші вікон і лоджій
        self.grooves = []   # горизонтальні шви панелей і русти: окремий різак, бо вони перетинають ніші, а один різак із самоперетинами ламає boolean
        self.vgrooves = []  # вертикальні шви: ще один різак, бо перетинають горизонтальні
        self.n = 0

    def nm(self, s):
        self.n += 1
        return "%s_%02d" % (s, self.n)

    def window(self, x0, x1, z0, z1, depth=0.18, mats=None, mullions=1, transoms=1, sill=True, lit=False):
        """Ніша вікна у стіні: різак, скло в глибині, рама з імпостами, підвіконня."""
        glass, frame, sillm = mats["glass"], mats["frame"], mats["sill"]
        self.cutters.append((x0, x1, -0.05, depth, z0, z1))
        quad(self.nm("glass"), x0 + 0.02, x1 - 0.02, z0 + 0.02, z1 - 0.02, depth - 0.005, glass)
        f = 0.07
        fy0, fy1 = depth - 0.09, depth - 0.01
        box(self.nm("fr"), x0 + f, x1 - f, fy0, fy1, z0, z0 + f, frame)
        box(self.nm("fr"), x0 + f, x1 - f, fy0, fy1, z1 - f, z1, frame)
        box(self.nm("fr"), x0, x0 + f, fy0, fy1, z0, z1, frame)
        box(self.nm("fr"), x1 - f, x1, fy0, fy1, z0, z1, frame)
        m = 0.05
        for i in range(1, mullions + 1):
            x = x0 + (x1 - x0) * i / (mullions + 1)
            box(self.nm("mul"), x - m / 2, x + m / 2, fy0 + 0.02, fy1, z0, z1, frame)
        for i in range(1, transoms + 1):
            z = z0 + (z1 - z0) * (1 - 0.42 * i / transoms) if transoms == 1 else z0 + (z1 - z0) * i / (transoms + 1)
            box(self.nm("tr"), x0 + f, x1 - f, fy0 + 0.025, fy1 - 0.005, z - m / 2, z + m / 2, frame)
        if sill:
            box(self.nm("sill"), x0 - 0.06, x1 + 0.06, -0.07, depth * 0.6, z0 - 0.05, z0, sillm)

    def finish(self, wall):
        if self.cutters:
            cut(wall, self.cutters, self.nm("cutter"))
        if self.grooves:
            cut(wall, self.grooves, self.nm("grooves"))
        if self.vgrooves:
            cut(wall, self.vgrooves, self.nm("vgrooves"))


def build_house(W, H):
    """0: приватний будинок — тепла штукатурка, цоколь, два вікна з віконницями-рамами, карниз."""
    f = Facade(0, W, H)
    mats = {
        "glass": mat_glass("glass"),
        "frame": mat_flat("frame", (0.93, 0.92, 0.88), 0.5),
        "sill": mat_flat("sill", (0.62, 0.60, 0.56), 0.6),
    }
    wall = box("wall", 0, W, 0, 0.5, 0, H, mat_plaster("stucco", (0.84, 0.74, 0.56), grain=70, strength=0.16))
    box("plinth", -0.01, W + 0.01, -0.04, 0.5, 0, 0.55, mat_plaster("plinth", (0.36, 0.31, 0.27), grain=160, strength=0.3, rough=0.95))
    box("eave", -0.01, W + 0.01, -0.12, 0.5, H - 0.22, H, mat_flat("eave", (0.40, 0.33, 0.27), 0.7))
    box("eave_shadow", -0.01, W + 0.01, -0.06, 0.5, H - 0.30, H - 0.22, mat_flat("eave2", (0.52, 0.45, 0.38), 0.7))
    for cx in (W * 0.29, W * 0.71):
        f.window(cx - 0.65, cx + 0.65, 1.05, 2.55, depth=0.26, mats=mats, mullions=1, transoms=1)
    f.finish(wall)


def build_panel(W, H):
    """1: панельна багатоповерхівка — 5 поверхів по 2,8 м, 4 прольоти, лоджії, шви панелей."""
    f = Facade(1, W, H)
    mats = {
        "glass": mat_glass("glass", (0.09, 0.13, 0.18)),
        "frame": mat_flat("frame", (0.92, 0.92, 0.90), 0.5),
        "sill": mat_flat("sill", (0.60, 0.60, 0.58), 0.6),
    }
    concrete = mat_plaster("concrete", (0.78, 0.76, 0.70), grain=120, strength=0.1, rough=0.9)
    wall = box("wall", 0, W, 0, 0.6, 0, H, concrete)
    floors = 5
    fh = H / floors
    bays = 4
    bw = W / bays
    # шви між панелями: горизонтальні на кожному перекритті, вертикальні між прольотами
    for i in range(floors + 1):
        z = min(H - 0.02, max(0.02, i * fh))
        f.grooves.append((-0.1, W + 0.1, -0.05, 0.035, z - 0.02, z + 0.02))
    for j in range(bays + 1):
        x = min(W - 0.02, max(0.02, j * bw))
        f.vgrooves.append((x - 0.02, x + 0.02, -0.05, 0.035, -0.1, H + 0.1))
    railing = mat_flat("railing", (0.70, 0.67, 0.60), 0.8)
    for i in range(floors):
        z0 = i * fh
        for j in range(bays):
            x0 = j * bw
            cx = x0 + bw / 2
            if j == 2:
                # лоджія: глибока ніша, парапет спереду, у глибині вікно і двері
                d = 1.25
                f.cutters.append((x0 + 0.35, x0 + bw - 0.35, -0.05, d, z0 + 0.12, z0 + fh - 0.32))
                quad(f.nm("back"), x0 + 0.35, x0 + bw - 0.35, z0 + 0.12, z0 + fh - 0.32, d - 0.001, concrete)
                box(f.nm("parapet"), x0 + 0.35, x0 + bw - 0.35, 0.0, 0.14, z0 + 0.12, z0 + 1.15, railing)
                box(f.nm("parapet_cap"), x0 + 0.33, x0 + bw - 0.33, -0.02, 0.16, z0 + 1.15, z0 + 1.2, mats["sill"])
                # вікно та балконні двері в задній стіні лоджії
                gy = d - 0.12
                quad(f.nm("lw"), cx - 1.25, cx - 0.15, z0 + 1.0, z0 + 2.35, gy, mats["glass"])
                quad(f.nm("ld"), cx + 0.05, cx + 0.85, z0 + 0.25, z0 + 2.35, gy, mats["glass"])
                for (a, b, c, e) in ((cx - 1.25, cx - 0.15, z0 + 1.0, z0 + 2.35), (cx + 0.05, cx + 0.85, z0 + 0.25, z0 + 2.35)):
                    box(f.nm("lf"), a, b, gy - 0.06, gy - 0.005, c, c + 0.07, mats["frame"])
                    box(f.nm("lf"), a, b, gy - 0.06, gy - 0.005, e - 0.07, e, mats["frame"])
                    box(f.nm("lf"), a, a + 0.07, gy - 0.06, gy - 0.005, c, e, mats["frame"])
                    box(f.nm("lf"), b - 0.07, b, gy - 0.06, gy - 0.005, c, e, mats["frame"])
            else:
                w = 1.5 if j != 1 else 1.95
                f.window(cx - w / 2, cx + w / 2, z0 + 0.95, z0 + 2.4, depth=0.22, mats=mats, mullions=1 if j != 1 else 2, transoms=1)
    box("base", -0.01, W + 0.01, -0.03, 0.6, 0, 0.45, mat_plaster("base", (0.50, 0.48, 0.45), grain=140, strength=0.25, rough=0.95))
    f.finish(wall)


def build_industrial(W, H):
    """2: промисловий/комерційний корпус — сендвіч-панелі, стрічкове вікно, темна основа."""
    f = Facade(2, W, H)
    mats = {
        "glass": mat_glass("glass", (0.12, 0.16, 0.19)),
        "frame": mat_flat("frame", (0.30, 0.32, 0.34), 0.5, metallic=0.3),
        "sill": mat_flat("sill", (0.45, 0.47, 0.49), 0.5, metallic=0.2),
    }
    wall = box("wall", 0, W, 0, 0.4, 0, H, mat_corrugated("panel", (0.86, 0.87, 0.88), pitch=0.16, strength=1.2, rough=0.45))
    # горизонтальні стики сендвіч-панелей кожен метр
    for i in range(1, int(H)):
        f.grooves.append((-0.1, W + 0.1, -0.05, 0.03, i * 1.0 - 0.015, i * 1.0 + 0.015))
    # стрічкове вікно у верхній третині з імпостами через метр
    z0, z1 = H * 0.58, H * 0.86
    f.cutters.append((0.3, W - 0.3, -0.05, 0.16, z0, z1))
    quad(f.nm("glass"), 0.3, W - 0.3, z0, z1, 0.155, mats["glass"])
    for k in range(1, int((W - 0.6) / 1.0) + 1):
        x = 0.3 + k * 1.0
        if x >= W - 0.35:
            break
        box(f.nm("mul"), x - 0.03, x + 0.03, 0.06, 0.15, z0 + 0.06, z1 - 0.06, mats["frame"])
    box(f.nm("fr"), 0.3, 0.36, 0.06, 0.15, z0 + 0.06, z1 - 0.06, mats["frame"])
    box(f.nm("fr"), W - 0.36, W - 0.3, 0.06, 0.15, z0 + 0.06, z1 - 0.06, mats["frame"])
    box(f.nm("fr"), 0.3, W - 0.3, 0.06, 0.15, z0, z0 + 0.06, mats["frame"])
    box(f.nm("fr"), 0.3, W - 0.3, 0.06, 0.15, z1 - 0.06, z1, mats["frame"])
    box(f.nm("sill"), 0.26, W - 0.26, -0.05, 0.12, z0 - 0.05, z0, mats["sill"])
    box("base", -0.01, W + 0.01, -0.03, 0.4, 0, 0.7, mat_plaster("base", (0.30, 0.31, 0.33), grain=140, strength=0.2, rough=0.9))
    box("cap", -0.01, W + 0.01, -0.06, 0.4, H - 0.12, H, mat_flat("cap", (0.40, 0.42, 0.45), 0.5, metallic=0.3))
    f.finish(wall)


def build_public(W, H):
    """3: громадська будівля — світлий камінь, пілястри, великі вікна з фрамугами, карниз."""
    f = Facade(3, W, H)
    mats = {
        "glass": mat_glass("glass", (0.10, 0.14, 0.17)),
        "frame": mat_flat("frame", (0.42, 0.36, 0.30), 0.5),
        "sill": mat_flat("sill", (0.66, 0.63, 0.58), 0.6),
    }
    stone = mat_plaster("stone", (0.86, 0.80, 0.68), grain=40, strength=0.08, rough=0.8)
    wall = box("wall", 0, W, 0, 0.5, 0, H, stone)
    # русти: горизонтальні шви кожні 0,6 м
    for i in range(1, int(H / 0.6) + 1):
        f.grooves.append((-0.1, W + 0.1, -0.05, 0.02, i * 0.6 - 0.012, i * 0.6 + 0.012))
    pil = mat_plaster("pilaster", (0.80, 0.74, 0.63), grain=40, strength=0.08, rough=0.8)
    box("pil_l", 0, 0.42, -0.12, 0.5, 0, H - 0.3, pil)
    box("pil_r", W - 0.42, W, -0.12, 0.5, 0, H - 0.3, pil)
    box("cornice", -0.01, W + 0.01, -0.2, 0.5, H - 0.3, H - 0.12, mat_flat("cornice", (0.74, 0.71, 0.65), 0.7))
    box("cornice2", -0.01, W + 0.01, -0.08, 0.5, H - 0.12, H, mat_flat("cornice2", (0.80, 0.77, 0.70), 0.7))
    box("base", -0.01, W + 0.01, -0.05, 0.5, 0, 0.42, mat_plaster("base", (0.55, 0.52, 0.48), grain=90, strength=0.2, rough=0.9))
    for cx in (W * 0.3, W * 0.7):
        f.window(cx - 0.95, cx + 0.95, 0.95, H - 0.55, depth=0.24, mats=mats, mullions=2, transoms=1)
    f.finish(wall)


def build_shed(W, H):
    """4: гараж/сарай — блочна кладка, ребристі ворота, маленьке вікно, бетонний пояс."""
    f = Facade(4, W, H)
    mats = {
        "glass": mat_glass("glass", (0.12, 0.14, 0.15)),
        "frame": mat_flat("frame", (0.55, 0.52, 0.48), 0.7),
        "sill": mat_flat("sill", (0.58, 0.56, 0.52), 0.7),
    }
    wall = box("wall", 0, W, 0, 0.4, 0, H, mat_brick("blocks", (0.70, 0.66, 0.60), (0.64, 0.60, 0.55), (0.52, 0.50, 0.47), scale=1.0, width=0.39, height=0.19))
    box("band", -0.01, W + 0.01, -0.03, 0.4, H - 0.25, H, mat_plaster("band", (0.62, 0.61, 0.58), grain=120, strength=0.15, rough=0.9))
    # ворота: ніша з ребристим металом
    gx0, gx1, gz1 = 0.5, 3.0, 2.25
    f.cutters.append((gx0, gx1, -0.05, 0.14, -0.1, gz1))
    gate = mat_corrugated("gate", (0.47, 0.50, 0.50), pitch=0.18, strength=0.6, rough=0.5)
    box(f.nm("gate"), gx0 + 0.02, gx1 - 0.02, 0.09, 0.14, -0.1, gz1 - 0.02, gate)
    box(f.nm("gate_fr"), gx0, gx1, 0.02, 0.09, gz1 - 0.08, gz1, mats["frame"])
    box(f.nm("gate_fr"), gx0, gx0 + 0.07, 0.02, 0.09, -0.1, gz1, mats["frame"])
    box(f.nm("gate_fr"), gx1 - 0.07, gx1, 0.02, 0.09, -0.1, gz1, mats["frame"])
    f.window(3.3, 3.8, 1.5, 2.1, depth=0.14, mats=mats, mullions=0, transoms=0)
    f.finish(wall)


BUILDERS = {0: build_house, 1: build_panel, 2: build_industrial, 3: build_public, 4: build_shed}


def light_and_camera(W, H):
    scene = bpy.context.scene
    sun = bpy.data.lights.new("sun", "SUN")
    sun.energy = 2.4
    sun.angle = math.radians(3.0)
    sun.color = (1.0, 0.96, 0.9)
    sob = bpy.data.objects.new("sun", sun)
    scene.collection.objects.link(sob)
    # світло спереду-зверху-зліва: вісь -Z сонця дивиться вглиб фасаду (+y) і вниз
    sob.rotation_euler = (math.radians(38), 0.0, math.radians(-35))
    fill = bpy.data.lights.new("fill", "AREA")
    fill.energy = 70.0
    fill.size = 12.0
    fill.color = (1.0, 0.97, 0.92)
    fob = bpy.data.objects.new("fill", fill)
    scene.collection.objects.link(fob)
    fob.location = (W / 2, -9.0, H * 0.7)
    fob.rotation_euler = (math.radians(90), 0.0, 0.0)
    # «небо» над кадром, щоб скло відбивало світлу смугу
    sky = box("skycard", -W * 2, W * 3, -12.0, -11.5, H + 2.0, H + 30.0, mat_flat("skym", (0.75, 0.83, 0.95), 1.0))
    em = sky.data.materials[0].node_tree
    bsdf = next(n for n in em.nodes if n.type == "BSDF_PRINCIPLED")
    bsdf.inputs["Emission Color"].default_value = (0.75, 0.83, 0.95, 1.0)
    bsdf.inputs["Emission Strength"].default_value = 1.5
    sky.visible_camera = False
    sky.visible_shadow = False   # картка неба лише відбивається у склі, тіні на фасад не кидає
    cam = bpy.data.cameras.new("cam")
    cam.type = "ORTHO"
    cam.sensor_fit = "HORIZONTAL"   # ortho_scale завжди дорівнює ширині кадру, і для портретних плиток (асфальт) теж
    cam.ortho_scale = W
    cam.clip_start = 1.0
    cam.clip_end = 100.0
    cob = bpy.data.objects.new("cam", cam)
    scene.collection.objects.link(cob)
    cob.location = (W / 2, -30.0, H / 2)
    cob.rotation_euler = (math.radians(90), 0.0, 0.0)
    scene.camera = cob


def render_tile(cat, out_dir, size=512, supersample=2):
    file, W, H = TILES[cat]
    scene = reset_scene()
    BUILDERS[cat](W, H)
    light_and_camera(W, H)
    rw = size * supersample
    rh = int(round(rw * H / W))
    scene.render.resolution_x, scene.render.resolution_y = rw, rh
    scene.render.resolution_percentage = 100
    scene.render.image_settings.file_format = "PNG"
    tmp = os.path.join(bpy.app.tempdir or "/tmp", "fac_%d.png" % cat)
    scene.render.filepath = tmp
    bpy.ops.render.render(write_still=True)
    img = bpy.data.images.load(tmp)
    img.scale(size, int(round(size * H / W)))
    scene.render.image_settings.file_format = "JPEG"
    scene.render.image_settings.quality = 90
    out = os.path.join(out_dir, file)
    img.save_render(out)
    return out


def run(out_dir, cats=None, size=512):
    cats = list(TILES) if cats is None else cats
    return [render_tile(c, out_dir, size) for c in cats]


if __name__ == "__main__" and bpy.app.background:
    argv = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []
    root = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", ".."))
    out = os.path.join(root, "src", "public", "map-assets")
    cats, size = None, 512
    i = 0
    while i < len(argv):
        if argv[i] == "--out":
            out = argv[i + 1]; i += 2
        elif argv[i] == "--cat":
            cats = [int(c) for c in argv[i + 1].split(",")]; i += 2
        elif argv[i] == "--size":
            size = int(argv[i + 1]); i += 2
        else:
            i += 1
    for p in run(out, cats, size):
        print("written", p)


# ---------- асфальт доріг міст 3D (road_asphalt.jpg) ----------
# Плитка ROAD_W × ROAD_L метрів: v (0..1) — упоперек дороги, u — уздовж (map-app.js: ROAD_TILE). Розмітка: суцільні
# крайові лінії й переривчаста осьова (3 м штрих / 3 м проміжок, два штрихи на плитку), тож на будь-якій ширині
# дороги лінії лягають на свої місця, бо текстура розтягується на всю ширину проїжджої частини.
ROAD_W, ROAD_L = 8.0, 12.0


def build_road(W, L):
    asphalt = mat_plaster("asphalt", (0.15, 0.15, 0.16), grain=520, strength=0.75, rough=0.97)   # темний асфальт, як в іграх-стратегіях: розмітка читається здалеку
    box("road", 0, W, 0, 0.3, 0, L, asphalt)   # x — упоперек (0..W), z — уздовж (0..L); камера дивиться з -y
    paint = mat_flat("paint", (0.93, 0.93, 0.88), 0.7)
    lw = 0.16
    box("edge_l", 0.3, 0.3 + lw, -0.004, 0.0, -0.1, L + 0.1, paint)
    box("edge_r", W - 0.3 - lw, W - 0.3, -0.004, 0.0, -0.1, L + 0.1, paint)
    for z0 in (0.0, 6.0):   # штрихи 3 м через 3 м
        box("dash%d" % int(z0), W / 2 - lw / 2, W / 2 + lw / 2, -0.004, 0.0, z0, z0 + 3.0, paint)
    # люк і латка, щоб плитка не читалась як рівний повтор
    box("patch", W * 0.62, W * 0.62 + 1.4, -0.003, 0.0, L * 0.55, L * 0.55 + 1.1, mat_plaster("patch", (0.22, 0.22, 0.23), grain=300, strength=0.5, rough=0.97))


def render_road(out_dir, size=256):
    scene = reset_scene()
    build_road(ROAD_W, ROAD_L)
    light_and_camera(ROAD_W, ROAD_L)
    rw, rh = size * 2, int(round(size * 2 * ROAD_L / ROAD_W))
    scene.render.resolution_x, scene.render.resolution_y = rw, rh
    scene.render.image_settings.file_format = "PNG"
    tmp = os.path.join(bpy.app.tempdir or "/tmp", "road_asphalt.png")
    scene.render.filepath = tmp
    bpy.ops.render.render(write_still=True)
    img = bpy.data.images.load(tmp)
    img.scale(size, int(round(size * ROAD_L / ROAD_W)))
    # Темніший асфальт при тій самій білій розмітці: рендер виходить середньо-сірим, тож тони нижче фарби
    # стискаються до ~0,24 (sRGB), а світлі (розмітка) лишаються майже білими.
    import numpy as np
    px = np.array(img.pixels[:], dtype=np.float32).reshape(-1, 4)
    lum = px[:, :3].mean(axis=1, keepdims=True)
    k = np.clip((lum - 0.55) / 0.25, 0.0, 1.0)   # 0 — асфальт, 1 — фарба
    px[:, :3] = px[:, :3] * (0.62 * (1 - k) + 1.0 * k)
    img.pixels[:] = px.ravel()
    scene.render.image_settings.file_format = "JPEG"
    scene.render.image_settings.quality = 88
    out = os.path.join(out_dir, "road_asphalt.jpg")
    img.save_render(out)
    return out


# ---------- крони лісу (forest_canopy.jpg) ----------
# Плитка FOREST_L × FOREST_L метрів, вид строго згори: щільний намет із листяних крон (приплюснуті сфери) і хвойних
# (конуси) на тремтливій сітці. Плитка безшовна: сітка періодична, а крони біля краю повторено за протилежним краєм,
# тож і самі крони, і їхні тіні сходяться на стику. `map-app.js` повторює плитку у світових координатах (uForestTex).
FOREST_L = 80.0


def build_forest(L, seed=7):
    import random
    rnd = random.Random(seed)
    bm = bmesh.new()
    col_layer = bm.loops.layers.color.new("Col")
    cells = 14
    step = L / cells

    def add_crown(cx, cy, r, h, conifer, tint):
        if conifer:
            res = bmesh.ops.create_cone(bm, cap_ends=True, segments=10, radius1=r, radius2=0.05, depth=r * 3.2)
            zc = h + r * 0.6
            sz = 1.0
        else:
            res = bmesh.ops.create_icosphere(bm, subdivisions=2, radius=r)
            zc = h
            sz = 0.72
        faces = set()
        for v in res["verts"]:
            # легка горбистість крони, щоб світло лягало нерівно
            k = 1.0 + (rnd.random() - 0.5) * (0.0 if conifer else 0.22)
            v.co.x = cx + v.co.x * k
            v.co.y = cy + v.co.y * k
            v.co.z = zc + v.co.z * sz * k
            faces.update(v.link_faces)
        for f in faces:
            for loop in f.loops:
                loop[col_layer] = (*tint, 1.0)

    for i in range(cells):
        for j in range(cells):
            cx = (i + 0.5 + (rnd.random() - 0.5) * 0.85) * step
            cy = (j + 0.5 + (rnd.random() - 0.5) * 0.85) * step
            conifer = rnd.random() < 0.16
            r = rnd.uniform(1.6, 2.3) if conifer else rnd.uniform(3.0, 4.6)
            h = rnd.uniform(15.0, 22.0)
            g = rnd.uniform(0.75, 1.15)
            tint = (0.07 * g, 0.16 * g, 0.075 * g) if conifer else (rnd.uniform(0.07, 0.13) * g, rnd.uniform(0.19, 0.27) * g, rnd.uniform(0.04, 0.08) * g)
            for dx in (-L, 0.0, L):
                for dy in (-L, 0.0, L):
                    x, y = cx + dx, cy + dy
                    if -8.0 < x < L + 8.0 and -8.0 < y < L + 8.0:   # сусідні копії лише там, де вони дістають до кадру (крона чи її тінь)
                        state = rnd.getstate()
                        add_crown(x, y, r, h, conifer, tint)
                        rnd.setstate(state)
            rnd.random()
    mat, nt, bsdf = principled("canopy", (0.1, 0.22, 0.06), 0.85)
    attr = nt.nodes.new("ShaderNodeVertexColor")
    attr.layer_name = "Col"
    nt.links.new(attr.outputs["Color"], bsdf.inputs["Base Color"])
    ob = new_object("canopy", bm, mat)
    for poly in ob.data.polygons:
        poly.use_smooth = True
    box("undergrowth", -10, L + 10, -10, L + 10, 0.0, 6.0, mat_flat("undergrowth", (0.03, 0.07, 0.025), 1.0))


def render_forest(out_dir, size=512):
    scene = reset_scene()
    L = FOREST_L
    build_forest(L)
    next(n for n in scene.world.node_tree.nodes if n.type == "BACKGROUND").inputs[1].default_value = 0.9   # розсіяне небо підсвічує тіньовий бік крон
    sun = bpy.data.lights.new("sun", "SUN")
    sun.energy = 3.4
    sun.angle = math.radians(2.0)
    sob = bpy.data.objects.new("sun", sun)
    scene.collection.objects.link(sob)
    sob.rotation_euler = (math.radians(38), 0.0, math.radians(-40))   # те саме бічне сонце, що й на фасадах: крони мають світлий і тіньовий бік
    cam = bpy.data.cameras.new("cam")
    cam.type = "ORTHO"
    cam.sensor_fit = "HORIZONTAL"
    cam.ortho_scale = L
    cam.clip_start = 1.0
    cam.clip_end = 300.0
    cob = bpy.data.objects.new("cam", cam)
    scene.collection.objects.link(cob)
    cob.location = (L / 2, L / 2, 150.0)   # дивиться вниз уздовж -Z
    scene.camera = cob
    scene.render.resolution_x = scene.render.resolution_y = size * 2
    scene.render.image_settings.file_format = "PNG"
    tmp = os.path.join(bpy.app.tempdir or "/tmp", "forest_canopy.png")
    scene.render.filepath = tmp
    bpy.ops.render.render(write_still=True)
    img = bpy.data.images.load(tmp)
    img.scale(size, size)
    scene.render.image_settings.file_format = "JPEG"
    scene.render.image_settings.quality = 88
    out = os.path.join(out_dir, "forest_canopy.jpg")
    img.save_render(out)
    return out


# ---------- покрівлі (roof_tiles.jpg, roof_flat.jpg, roof_metal.jpg) ----------
# Плитки ROOF_L × ROOF_L метрів, вид строго згори, світло-сірі: колір даху задає карта (roof у facades.json і відтінок
# будинку), текстура лише додає рельєф і фактуру. Безшовні: усі ряди й шви періодичні на межі плитки.
# map-app.js кладе їх на дахи у світових координатах (vBldPos), тож шви не залежать від форми контуру.
ROOF_L = 6.0


def _roof_scene(L):
    scene = reset_scene()
    next(n for n in scene.world.node_tree.nodes if n.type == "BACKGROUND").inputs[1].default_value = 0.35
    sun = bpy.data.lights.new("sun", "SUN")
    sun.energy = 2.2
    sun.angle = math.radians(2.0)
    sob = bpy.data.objects.new("sun", sun)
    scene.collection.objects.link(sob)
    sob.rotation_euler = (math.radians(62), 0.0, math.radians(-25))   # низьке сонце: рельєф рядів і фальців читається тінню
    cam = bpy.data.cameras.new("cam")
    cam.type = "ORTHO"
    cam.sensor_fit = "HORIZONTAL"
    cam.ortho_scale = L
    cam.clip_start = 1.0
    cam.clip_end = 100.0
    cob = bpy.data.objects.new("cam", cam)
    scene.collection.objects.link(cob)
    cob.location = (L / 2, L / 2, 50.0)
    scene.camera = cob
    return scene


def build_roof_tiles(L):
    """Черепиця / металочерепиця: ряди по 0,375 м — кожен ряд похилий клин (нижній край виступає й кидає тінь
    на наступний ряд), упоперек ряди розбиті вертикальними пазами з кроком 0,3 м, у сусідніх рядах зі зсувом."""
    tile = mat_plaster("tile_base", (0.62, 0.62, 0.62), grain=180, strength=0.3, rough=0.7)
    groove = mat_flat("groove", (0.18, 0.18, 0.18), 1.0)
    rows, cols = 16, 20
    rh, cw = L / rows, L / cols
    bm = bmesh.new()
    for r in range(-1, rows + 1):
        y0, y1 = r * rh, (r + 1) * rh
        # клин: верхній край ряду (більший y) низько, нижній край (менший y) піднятий на 6 см — уздовж осі x на всю ширину з запасом
        vs = [bm.verts.new(p) for p in ((-1, y0, 0.07), (L + 1, y0, 0.07), (L + 1, y1, 0.0), (-1, y1, 0.0))]
        bm.faces.new((vs[0], vs[1], vs[2], vs[3]))
        front = [bm.verts.new(p) for p in ((-1, y0, 0.0), (L + 1, y0, 0.0))]
        bm.faces.new((front[0], front[1], vs[1], vs[0]))
    new_object("tile_rows", bm, tile)
    n = 0
    for r in range(-1, rows + 1):
        off = cw / 2 if r % 2 else 0.0
        for c in range(-1, cols + 1):
            x = c * cw + off
            if -0.2 < x < L + 0.2:
                g = box(f"g{n}", x - 0.01, x + 0.01, r * rh, (r + 1) * rh, 0.0, 0.075, groove)
                g.visible_shadow = False   # паз — лише темна лінія між черепицями, тіні не кидає
                n += 1
    box("under", -1, L + 1, -1, L + 1, -0.2, -0.01, mat_flat("under", (0.25, 0.25, 0.25), 1.0))


def build_roof_flat(L):
    """Плоский дах із наплавленого бітуму: смуги рулонів 1 м зі швами, гравійна посипка, водостічна лійка."""
    bm_mat = mat_plaster("bitumen", (0.55, 0.55, 0.56), grain=600, strength=0.5, rough=0.95)
    box("membrane", -1, L + 1, -1, L + 1, -0.1, 0.0, bm_mat)
    seam = mat_flat("seam", (0.30, 0.30, 0.31), 0.9)
    for i in range(int(L)):
        box(f"seam{i}", i * 1.0 - 0.04, i * 1.0 + 0.04, -1, L + 1, 0.0, 0.02, seam)   # шов рулону (періодичний: 0 і L збігаються)
    for (x, y) in ((L * 0.27, L * 0.62), (L * 0.78, L * 0.18)):
        box(f"patch{x}", x - 0.55, x + 0.55, y - 0.4, y + 0.4, 0.0, 0.005, mat_plaster(f"patchm{x}", (0.47, 0.47, 0.48), grain=500, strength=0.4, rough=0.95))
    box("drain", L * 0.5 - 0.15, L * 0.5 + 0.15, L * 0.42 - 0.15, L * 0.42 + 0.15, -0.002, 0.004, mat_flat("drain", (0.2, 0.2, 0.2), 0.6))


def build_roof_metal(L):
    """Фальцева покрівля / профнастил: смуги по 0,5 м із піднятими фальцами, легкі плями окислення."""
    sheet = mat_corrugated("sheet", (0.74, 0.75, 0.76), pitch=0.5, strength=0.15, rough=0.45)
    box("sheet", -1, L + 1, -1, L + 1, -0.1, 0.0, sheet)
    rib = mat_flat("rib", (0.82, 0.83, 0.84), 0.35, metallic=0.4)
    n = int(round(L / 0.5))
    for i in range(n):
        x = i * L / n
        box(f"rib{i}", x - 0.02, x + 0.02, -1, L + 1, 0.0, 0.035, rib)


ROOFS = {"roof_tiles.jpg": build_roof_tiles, "roof_flat.jpg": build_roof_flat, "roof_metal.jpg": build_roof_metal}


def render_roofs(out_dir, size=256):
    outs = []
    for name, builder in ROOFS.items():
        scene = _roof_scene(ROOF_L)
        builder(ROOF_L)
        scene.render.resolution_x = scene.render.resolution_y = size * 2
        scene.render.image_settings.file_format = "PNG"
        tmp = os.path.join(bpy.app.tempdir or "/tmp", name.replace(".jpg", ".png"))
        scene.render.filepath = tmp
        bpy.ops.render.render(write_still=True)
        img = bpy.data.images.load(tmp)
        img.scale(size, size)
        # рівні: середня яскравість 0,72 і розмах ±0,22, щоб колір даху з карти множився на передбачувану фактуру
        import numpy as np
        px = np.array(img.pixels[:], dtype=np.float32).reshape(-1, 4)
        lum = px[:, :3].mean(axis=1)
        lo, hi = np.percentile(lum, 2), np.percentile(lum, 98)
        t = np.clip((lum - lo) / max(1e-4, hi - lo), 0.0, 1.0)
        px[:, :3] = (0.50 + 0.44 * t)[:, None]
        img.pixels[:] = px.ravel()
        scene.render.image_settings.file_format = "JPEG"
        scene.render.image_settings.quality = 88
        out = os.path.join(out_dir, name)
        img.save_render(out)
        outs.append(out)
    return outs


# ---------- рілля (field_rows.jpg) ----------
# Плитка FIELD_L × FIELD_L метрів, вид згори: борозни вздовж осі x з кроком 0,75 м (гребені — трикутний профіль),
# грудки ґрунту, дві технологічні колії (пари слідів шин 1,8 м) з кроком 18 м. Рівні вирівняно, як у покрівлях: карта
# множить на текстуру колір знімка поля, тож сезон і культура лишаються з фотографії. Ряди безшовні по обох осях.
FIELD_L = 36.0


def build_field(L, seed=11):
    import random
    rnd = random.Random(seed)
    soil = mat_plaster("soil", (0.55, 0.55, 0.55), grain=14, strength=0.25, rough=1.0)   # великі плями вологості, а не дрібний шум
    bm = bmesh.new()
    pitch = L / 48
    for r in range(-1, 49):
        y0 = r * pitch
        # гребінь: трикутний профіль висотою 0,12 м на всю ширину плитки з запасом
        a = [bm.verts.new(p) for p in ((-1, y0, 0.0), (L + 1, y0, 0.0))]
        m = [bm.verts.new(p) for p in ((-1, y0 + pitch / 2, 0.07), (L + 1, y0 + pitch / 2, 0.07))]
        b = [bm.verts.new(p) for p in ((-1, y0 + pitch, 0.0), (L + 1, y0 + pitch, 0.0))]
        bm.faces.new((a[0], a[1], m[1], m[0]))
        bm.faces.new((m[0], m[1], b[1], b[0]))
    new_object("ridges", bm, soil)
    # грудки: дрібні кубики на гребенях (періодично по x: ті, що вилазять за край, повторено з іншого боку)
    clod = mat_plaster("clod", (0.48, 0.48, 0.48), grain=600, strength=0.8, rough=1.0)
    bm = bmesh.new()
    for _ in range(350):
        x, y, s = rnd.uniform(0, L), rnd.uniform(0, L), rnd.uniform(0.03, 0.08)
        for dx in (-L, 0.0, L):
            for dy in (-L, 0.0, L):
                if -0.3 < x + dx < L + 0.3 and -0.3 < y + dy < L + 0.3:
                    cube_into(bm, x + dx - s, x + dx + s, y + dy - s, y + dy + s, 0.02, 0.05 + s)
    new_object("clods", bm, clod)
    # колії: пари слідів шин з кроком 18 м, утоплені (темніші) смуги вздовж рядів
    track = mat_plaster("track", (0.36, 0.36, 0.36), grain=500, strength=0.5, rough=1.0)
    for y in (L * 0.25, L * 0.75):
        for off in (-0.9, 0.9):
            box(f"track{y}{off}", -1, L + 1, y + off - 0.22, y + off + 0.22, 0.0, 0.13, track)


def render_field(out_dir, size=512):
    scene = reset_scene()
    L = FIELD_L
    next(n for n in scene.world.node_tree.nodes if n.type == "BACKGROUND").inputs[1].default_value = 0.35
    build_field(L)
    sun = bpy.data.lights.new("sun", "SUN")
    sun.energy = 2.4
    sun.angle = math.radians(2.0)
    sob = bpy.data.objects.new("sun", sun)
    scene.collection.objects.link(sob)
    sob.rotation_euler = (math.radians(58), 0.0, math.radians(-15))   # сонце впоперек рядів: гребені мають світлий і тіньовий схил
    cam = bpy.data.cameras.new("cam")
    cam.type = "ORTHO"
    cam.sensor_fit = "HORIZONTAL"
    cam.ortho_scale = L
    cam.clip_start = 1.0
    cam.clip_end = 100.0
    cob = bpy.data.objects.new("cam", cam)
    scene.collection.objects.link(cob)
    cob.location = (L / 2, L / 2, 50.0)
    scene.camera = cob
    scene.render.resolution_x = scene.render.resolution_y = size * 2
    scene.render.image_settings.file_format = "PNG"
    tmp = os.path.join(bpy.app.tempdir or "/tmp", "field_rows.png")
    scene.render.filepath = tmp
    bpy.ops.render.render(write_still=True)
    img = bpy.data.images.load(tmp)
    img.scale(size, size)
    import numpy as np
    px = np.array(img.pixels[:], dtype=np.float32).reshape(-1, 4)
    lum = px[:, :3].mean(axis=1)
    lo, hi = np.percentile(lum, 2), np.percentile(lum, 98)
    t = np.clip((lum - lo) / max(1e-4, hi - lo), 0.0, 1.0)
    px[:, :3] = (0.58 + 0.34 * t)[:, None]   # рілля м'якша за покрівлі: фактура не повинна перебивати фото
    img.pixels[:] = px.ravel()
    scene.render.image_settings.file_format = "JPEG"
    scene.render.image_settings.quality = 88
    out = os.path.join(out_dir, "field_rows.jpg")
    img.save_render(out)
    return out


# ---------- трава (grass_meadow.jpg) ----------
# Плитка GRASS_L × GRASS_L метрів, вид згори: купини трави (пучки тонких похилених лез) різної висоти й відтінку
# на темному ґрунті, з проплішинами. Безшовна: купини біля краю повторено за протилежним краєм. Рівні вирівняно,
# як у ріллі: карта множить на текстуру колір знімка, тож сезон (зелень, сухостій) лишається з фотографії.
GRASS_L = 12.0


def build_grass(L, seed=23):
    import random
    rnd = random.Random(seed)
    box("ground", -1, L + 1, -1, L + 1, -0.05, 0.0, mat_plaster("ground", (0.12, 0.12, 0.12), grain=60, strength=0.4, rough=1.0))
    bm = bmesh.new()
    col_layer = bm.loops.layers.color.new("Col")
    tufts = []
    for _ in range(1500):   # щільний дерн: ґрунт проглядає лише в проплішинах
        tufts.append((rnd.uniform(0, L), rnd.uniform(0, L), rnd.uniform(0.15, 0.5), rnd.uniform(0.7, 1.15)))
    for cx, cy, rad, g in tufts:
        blades = int(10 + rad * 40)
        for dx in (-L, 0.0, L):
            for dy in (-L, 0.0, L):
                x0, y0 = cx + dx, cy + dy
                if not (-0.6 < x0 < L + 0.6 and -0.6 < y0 < L + 0.6):
                    continue
                state = rnd.getstate()
                for _b in range(blades):
                    a = rnd.uniform(0, 2 * math.pi)
                    r = rad * math.sqrt(rnd.random())
                    bx, by = x0 + r * math.cos(a), y0 + r * math.sin(a)
                    lean = rnd.uniform(0.0, 2 * math.pi)
                    ln = rnd.uniform(0.15, 0.45)
                    w = 0.012
                    tx, ty = bx + math.cos(lean) * ln * 0.8, by + math.sin(lean) * ln * 0.8
                    nx, ny = -math.sin(lean) * w, math.cos(lean) * w
                    vs = [bm.verts.new(p) for p in ((bx - nx, by - ny, 0.0), (bx + nx, by + ny, 0.0), (tx, ty, ln * 0.6))]
                    f = bm.faces.new(vs)
                    tint = (rnd.uniform(0.55, 0.75) * g, rnd.uniform(0.62, 0.82) * g, rnd.uniform(0.45, 0.6) * g)
                    for loop in f.loops:
                        loop[col_layer] = (*tint, 1.0)
                rnd.setstate(state)
        for _b in range(blades * 6):
            rnd.random()   # той самий хід генератора, хоч скільки копій купини потрапило в кадр
    mat, nt, bsdf = principled("blades", (0.6, 0.7, 0.5), 0.8)
    attr = nt.nodes.new("ShaderNodeVertexColor")
    attr.layer_name = "Col"
    nt.links.new(attr.outputs["Color"], bsdf.inputs["Base Color"])
    ob = new_object("blades", bm, mat)


def render_grass(out_dir, size=512):
    scene = _roof_scene(GRASS_L)
    build_grass(GRASS_L)
    scene.render.resolution_x = scene.render.resolution_y = size * 2
    scene.render.image_settings.file_format = "PNG"
    tmp = os.path.join(bpy.app.tempdir or "/tmp", "grass_meadow.png")
    scene.render.filepath = tmp
    bpy.ops.render.render(write_still=True)
    img = bpy.data.images.load(tmp)
    img.scale(size, size)
    import numpy as np
    px = np.array(img.pixels[:], dtype=np.float32).reshape(-1, 4)
    lum = px[:, :3].mean(axis=1)
    lo, hi = np.percentile(lum, 2), np.percentile(lum, 98)
    t = np.clip((lum - lo) / max(1e-4, hi - lo), 0.0, 1.0)
    px[:, :3] = (0.52 + 0.42 * t)[:, None]
    img.pixels[:] = px.ravel()
    scene.render.image_settings.file_format = "JPEG"
    scene.render.image_settings.quality = 88
    out = os.path.join(out_dir, "grass_meadow.jpg")
    img.save_render(out)
    return out
