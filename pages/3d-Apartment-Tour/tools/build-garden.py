"""Build the default garden with Blender. See the tour README for source files."""

import math
import random
import re
import sys
from pathlib import Path

import bpy
from mathutils import Vector

source, destination, *blend_destination = map(Path, sys.argv[sys.argv.index("--") + 1:])
bpy.ops.wm.read_factory_settings(use_empty=True)
rng = random.Random(1112)
scene = bpy.context.scene

container = bpy.data.objects.new("Small House Garden", None)
container["apartment_tour"] = dict(schemaVersion=1, kind="scene", coordinateSystem="glTF_Y_UP")
scene.collection.objects.link(container)


def group(name, *, ground=False, frame=False):
    obj = bpy.data.objects.new(name, None)
    obj["apartment_tour"] = dict(schemaVersion=1, kind="object", objectName=name,
                                 visible=True, exteriorGround=ground, garden=True, gardenFrame=frame)
    scene.collection.objects.link(obj)
    obj.parent = container
    return obj


def import_variants(path, match, key):
    previous = set(scene.objects)
    bpy.ops.import_scene.gltf(filepath=str(path))
    imported = set(scene.objects) - previous
    variants = {}
    for obj in sorted(imported, key=lambda item: item.name):
        if obj.type == "MESH" and match(obj.name):
            variants.setdefault(key(obj.name), []).append(obj)

    meshes = {}
    for name, objects in variants.items():
        corners = [obj.matrix_world @ Vector(corner) for obj in objects for corner in obj.bound_box]
        # Bark geometry gives oaks and bushes a more reliable pivot than their canopy outline.
        anchor = next((obj for obj in objects if "Bark" in obj.name), objects[0])
        anchor_points = [anchor.matrix_world @ v.co for v in anchor.data.vertices]
        floor = min(v.z for v in anchor_points)
        trunk = [v for v in anchor_points if v.z < floor + 0.07]
        if not re.search("oak|^Bush_", name, re.I):
            trunk = corners
        origin = Vector(((min(v.x for v in trunk) + max(v.x for v in trunk)) / 2,
                         (min(v.y for v in trunk) + max(v.y for v in trunk)) / 2, floor))
        meshes[name] = []
        for obj in objects:
            data = obj.data.copy()
            if data.uv_layers:
                for layer in list(data.uv_layers)[1:]:
                    data.uv_layers.remove(layer)
                data.uv_layers[0].name = "UVMap"
            matrix = obj.matrix_world.copy()
            matrix.translation -= origin
            data.transform(matrix)
            meshes[name].append(data)
        meshes[name] = (max(v.z for v in corners) - floor, meshes[name])
    for obj in imported:
        bpy.data.objects.remove(obj, do_unlink=True)
    if not meshes:
        raise ValueError(f"No supported models in {path}")
    return meshes


def variant_path(pattern):
    paths = list(source.glob(pattern))
    if len(paths) != 1:
        raise ValueError(f"Expected one source matching {pattern}, found {len(paths)}")
    return paths[0]


def lod_key(name):
    return re.split(r"_LOD\d", name)[0]


oak_models = import_variants(variant_path("oak*.glb"),
                            lambda n: bool(re.match(r"(Big|Medium|Small)_oak.*_LOD[01]_", n)),
                            lambda n: re.sub(r"_LOD([01])_.*", r"_LOD\1", n))
oaks = [model for name, model in oak_models.items() if name.endswith("_LOD0")]
forest = [model for name, model in oak_models.items() if name.endswith("_LOD1") and not name.startswith("Small")]
shrubs = list(import_variants(variant_path("bush*.glb"),
                             lambda n: bool(re.match(r"Bush_(big|medium|small)_.*_LOD0_", n)), lod_key).values())
grasses = list(import_variants(variant_path("grass*.glb"),
                              lambda n: "Grass main" in n or "Grass tall" in n, lambda n: n).values())
short_grass, tall_grass = grasses[:9], grasses[9:]
rocks = list(import_variants(source / "rock.gltf", lambda n: n.startswith("rock_moss"), lambda n: n).values())


def material(name, color, roughness=0.88, metallic=0.0):
    mat = bpy.data.materials.new(name)
    mat.diffuse_color = (*color, 1)
    mat.use_nodes = True
    shader = mat.node_tree.nodes.get("Principled BSDF")
    shader.inputs["Base Color"].default_value = (*color, 1)
    shader.inputs["Roughness"].default_value = roughness
    shader.inputs["Metallic"].default_value = metallic
    return mat


def texture_material(name, color, normal, roughness, bump):
    mat = material(name, (0.35, 0.4, 0.24))
    nodes, links = mat.node_tree.nodes, mat.node_tree.links
    shader = nodes.get("Principled BSDF")
    for filename, socket in ((color, "Base Color"), (normal, "Normal"), (roughness, "Roughness")):
        image = nodes.new("ShaderNodeTexImage")
        image.image = bpy.data.images.load(str(source / filename), check_existing=True)
        if socket != "Base Color":
            image.image.colorspace_settings.name = "Non-Color"
        if socket == "Normal":
            normal_map = nodes.new("ShaderNodeNormalMap")
            normal_map.inputs["Strength"].default_value = bump
            links.new(image.outputs["Color"], normal_map.inputs["Color"])
            links.new(normal_map.outputs["Normal"], shader.inputs[socket])
        else:
            links.new(image.outputs["Color"], shader.inputs[socket])
    return mat


lawn_mat = texture_material("Grass 005 · lawn", "Grass005_1K-JPG_Color.jpg",
                             "Grass005_1K-JPG_NormalGL.jpg", "Grass005_1K-JPG_Roughness.jpg", 0.36)
paver_mat = texture_material("Weathered stone paving", "paver_Diffuse.jpg",
                              "paver_nor_gl.jpg", "paver_Rough.jpg", 0.40)
soil_mat = material("Earth and leaf mulch", (0.092, 0.063, 0.033))
stone_mats = [material(f"Limestone {i + 1}", c) for i, c in enumerate(
    [(0.47, 0.414, 0.323), (0.55, 0.48, 0.39), (0.42, 0.38, 0.315), (0.59, 0.53, 0.43)])]
metal = material("Charcoal powder coat", (0.045, 0.052, 0.046), metallic=0.56)
wood = material("Silvered garden timber", (0.29, 0.209, 0.134))
canvas = material("Oat canvas", (0.67, 0.575, 0.446))
canvas_dark = material("Sand canvas", (0.44, 0.365, 0.273))
light = material("Amber lamp glass", (0.92, 0.57, 0.21))
lamp = light.node_tree.nodes.get("Principled BSDF")
lamp.inputs["Emission Color"].default_value = (1.0, 0.48, 0.12, 1)
lamp.inputs["Emission Strength"].default_value = 1.6

stair_x = 0.87
stair_top = -0.04
terrace_floor = -0.56
terrace_front = 8.27
terrace_depth = 3.88
terrace_center = terrace_front + terrace_depth / 2
hill_x, hill_z, hill_radius = 1, -1, 64
crest_radius = 24


def surface_height(x, z):
    edge = min(1, max(0, (max(abs(x - 1) - 5.2, abs(z) - 5.0)) / 8))
    hill = 0.24 * math.sin(x * 0.40 + z * 0.23) + 0.09 * math.cos(z * 0.65 - x * 0.37)
    woodline = 0.035 * min(18, max(0, -z - 5))
    patio_slope = min(0.64, max(0, z - 5.9) * 0.19)
    grade = -0.015 + edge * hill + woodline - patio_slope
    dx, dz = x - hill_x, z - hill_z
    radius = math.hypot(dx, dz)
    if radius > crest_radius:
        falloff = (radius - crest_radius) / (hill_radius - crest_radius)
        downhill = 0.5 + 0.5 * dz / radius
        grade -= (12 + 13 * downhill) * falloff ** 1.75
        grade += 0.7 * falloff * math.sin(0.14 * x + 0.19 * z) * math.sin(0.14 * z)
    # Lower the turf under the terrace so it cannot poke through the paving.
    terrace_edge = max(abs(x - 1.25) - 2.65, abs(z - terrace_center) - terrace_depth / 2, 0)
    terrace_blend = max(0, 1 - terrace_edge / 0.45)
    grade += (min(grade, -0.72) - grade) * terrace_blend
    # Cut a stairwell wider than the treads so the triangulated lawn stays
    # below their leading edges, including the transition to the patio.
    stair_blend = max(0, min(1, (z - 6.63) / 0.40, (1.38 - abs(x - stair_x)) / 0.43))
    stair_blend *= max(0, min(1, (8.86 - z) / 0.38))
    progress = max(0, min(1, (z - 7.08) / (terrace_front - 7.08)))
    stair_grade = stair_top + (terrace_floor - stair_top) * progress - 0.17
    return grade + (min(grade, stair_grade) - grade) * stair_blend


def mesh_object(name, parent, verts, faces, mat):
    mesh = bpy.data.meshes.new(name)
    mesh.from_pydata(verts, [], faces)
    mesh.update()
    obj = bpy.data.objects.new(name, mesh)
    scene.collection.objects.link(obj)
    obj.parent = parent
    mesh.materials.append(mat)
    return obj


def flat_uv(mesh, tile):
    uv = mesh.uv_layers.new()
    for polygon in mesh.polygons:
        for index in polygon.loop_indices:
            v = mesh.vertices[mesh.loops[index].vertex_index].co
            uv.data[index].uv = (v.x / tile, v.y / tile)


def place(variant, parent, x, z, height, angle=None, base=None, spread=1.0):
    native_height, meshes = variant
    scale = height / native_height
    for data in meshes:
        obj = bpy.data.objects.new(data.name, data)
        scene.collection.objects.link(obj)
        obj.parent = parent
        obj.location = (x, -z, surface_height(x, z) if base is None else base)
        obj.rotation_euler.z = angle if angle is not None else 0
        obj.scale = (scale * spread, scale * spread, scale)


def scatter(variants, parent, x, z, low, high, count, rx, rz):
    for _ in range(count):
        angle, radius = rng.uniform(0, math.tau), math.sqrt(rng.random())
        px = x + math.cos(angle) * radius * rx
        pz = z + math.sin(angle) * radius * rz
        place(rng.choice(variants), parent, px, pz, rng.uniform(low, high), rng.uniform(0, math.tau))


def merge_region(parent):
    bpy.ops.object.select_all(action="DESELECT")
    data = bpy.data.meshes.new(parent.name + " mesh")
    joined = bpy.data.objects.new(parent.name + " planting", data)
    scene.collection.objects.link(joined)
    joined.parent = parent
    for child in parent.children:
        child.select_set(True)
    bpy.context.view_layer.objects.active = joined
    bpy.ops.object.join()
    if data.uv_layers:
        data.uv_layers.active_index = 0
        data.uv_layers[0].active_render = True


lawn = group("Garden lawn and woodland floor", ground=True)
steps = 108
xmin, xmax, zmin, zmax = -18, 20, -18, 16
vertices = []
for zi in range(steps + 1):
    z = zmin + (zmax - zmin) * zi / steps
    for xi in range(steps + 1):
        x = xmin + (xmax - xmin) * xi / steps
        vertices.append((x, -z, surface_height(x, z)))
row = steps + 1
faces = [(i, i + row, i + row + 1, i + 1)
         for j in range(steps) for i in range(j * row, j * row + steps)]
# Extend the regular garden grid with quad rings. Every boundary vertex gets
# a radial continuation, so the crest joins the circular slope without seams.
perimeter = (list(range(steps)) +
             [j * row + steps for j in range(steps)] +
             [steps * row + i for i in range(steps, 0, -1)] +
             [j * row for j in range(steps, 0, -1)])
inner_ring = [vertices[i] for i in perimeter]
outer_bands = 40
for band in range(1, outer_bands + 1):
    outer_ring = []
    fraction = band / outer_bands
    for x, neg_z, _ in inner_ring:
        dx, dz = x - hill_x, -neg_z - hill_z
        radius = math.hypot(dx, dz)
        scale = 1 + (hill_radius / radius - 1) * fraction
        px, pz = hill_x + dx * scale, hill_z + dz * scale
        outer_ring.append(len(vertices))
        vertices.append((px, -pz, surface_height(px, pz)))
    for i in range(len(perimeter)):
        j = (i + 1) % len(perimeter)
        faces.append((perimeter[i], perimeter[j], outer_ring[j], outer_ring[i]))
    perimeter = outer_ring
turf = mesh_object("Circular hillside", lawn, vertices, faces, lawn_mat)
flat_uv(turf.data, 1.65)
for p in turf.data.polygons:
    p.use_smooth = True
tint = turf.data.color_attributes.new(name="Grass tones", type="BYTE_COLOR", domain="POINT")
turf.data.color_attributes.active_color = tint
for i, (x, neg_z, _) in enumerate(vertices):
    radius = math.hypot(x - hill_x, -neg_z - hill_z)
    detail = max(0.2, 1 - max(0, radius - 17) * 0.038)
    variation = 0.46 + detail * (0.07 * math.sin(x * 1.1 + neg_z * 0.55) + 0.055 * math.sin(neg_z * 2.3 + math.cos(x)))
    woodland = max(0.64, 1 - max(0, abs(x - 1) - 9, neg_z - 6) * 0.045)
    slope = max(0.55, 1 - max(0, radius - crest_radius) * 0.011)
    woodland *= slope
    tint.data[i].color = (variation * woodland * 0.94, variation * woodland * 0.90,
                          variation * woodland * 0.66, 1)

grove = group("Woodland canopy")
# Leave the foreground and the main glazing open. Overlap the rear crowns to hide the horizon.
for x, z, height in [(-8, -2, 8.7), (-8, -6, 10.3), (-5.4, -8.7, 10.8), (-1.7, -7.6, 8.9),
                     (2.1, -8.6, 10.7), (5.8, -7.5, 8.8), (9.4, -4.3, 10.7), (10.5, -0.9, 8.8),
                     (11.4, 3.7, 10.3), (-10.3, 3.1, 7.3), (8.5, 1.8, 4.7), (-7.2, 1.3, 5.3)]:
    place(rng.choice(oaks[:7]), grove, x, z, height, rng.uniform(0, math.tau))
for x, z in [(-16, i) for i in range(-14, 11, 4)] + [(15.8, i) for i in range(-14, 11, 4)] + [
        (i, -13.8) for i in range(-13, 15, 3)] + [(i, -16.8) for i in range(-16, 18, 4)]:
    place(rng.choice(forest), grove, x + rng.uniform(-0.6, 0.6), z, rng.uniform(7.0, 12),
          rng.uniform(0, math.tau))
for x, z, height in [(-10.1, 6.2, 8.4), (10.9, 7.8, 9.2), (-13.0, 9.5, 9.3), (13.7, 10.8, 8.7)]:
    place(rng.choice(forest), grove, x, z, height, rng.uniform(0, math.tau))

understory = group("Woodland understory")
for x in range(-12, 15, 2):
    scatter(shrubs[:7], understory, x, -6.8 - rng.random() * 3, 0.8, 2.0, 4, 1.7, 1.55)
for x in (-9.4, 10.8):
    for z in range(-6, 7, 2):
        scatter(shrubs[:7], understory, x, z, 0.7, 1.8, 3, 1.35, 0.9)
merge_region(understory)


def bed_patch(parent, x, z, rx, rz):
    verts = [(x, -z, surface_height(x, z) + 0.045)]
    count = 44
    for i in range(count):
        angle = math.tau * i / count
        outline = 1 + 0.10 * math.sin(3 * angle) + 0.06 * math.cos(7 * angle)
        px, pz = x + rx * outline * math.cos(angle), z + rz * outline * math.sin(angle)
        verts.append((px, -pz, surface_height(px, pz) + 0.026))
    mesh_object("Mulched bed", parent, verts, [(0, (i + 1) % count + 1, i + 1) for i in range(count)], soil_mat)


def flower_drift(parent, x, z, rx, rz, palette, lavender=False):
    verts, faces, ids = [], [], []
    for _ in range(75 if lavender else 48):
        angle, radius = rng.uniform(0, math.tau), math.sqrt(rng.random())
        px, pz = x + rx * radius * math.cos(angle), z + rz * radius * math.sin(angle)
        base = surface_height(px, pz)
        height = rng.uniform(0.24, 0.53)
        lean = rng.uniform(-0.08, 0.08)
        index = len(verts)
        width = 0.012 if lavender else 0.017
        verts.extend([(px - width, -pz, base), (px + width, -pz, base),
                      (px + lean + width * 0.4, -pz, base + height), (px + lean - width * 0.4, -pz, base + height)])
        faces.append(tuple(range(index, index + 4)))
        ids.append(0)
        for j in range(4 if lavender else 3):
            flower_z = base + height - j * (0.037 if lavender else 0.014)
            flower_x = px + lean + rng.uniform(-0.018, 0.018)
            r = rng.uniform(0.009, 0.022) if lavender else rng.uniform(0.021, 0.038)
            index = len(verts)
            verts.extend([(flower_x, -pz, flower_z + r), (flower_x + r, -pz, flower_z),
                          (flower_x, -pz + r, flower_z), (flower_x - r, -pz, flower_z),
                          (flower_x, -pz - r, flower_z), (flower_x, -pz, flower_z - r * 0.55)])
            color = rng.choice([1, 1, 2])
            for k in range(4):
                a, b = index + k + 1, index + (k + 1) % 4 + 1
                faces.extend([(index, a, b), (index + 5, b, a)])
                ids.extend([color, color])
    obj = mesh_object("Flower drift", parent, verts, faces, stem)
    for mat in palette:
        obj.data.materials.append(mat)
    for face, index in zip(obj.data.polygons, ids):
        face.material_index = index


stem = material("Flower stems", (0.105, 0.169, 0.053))
cream = [material("White blossoms", (0.77, 0.77, 0.62)), material("Ivory blossoms", (0.63, 0.66, 0.45))]
purple = [material("Lavender blooms", (0.26, 0.114, 0.42)), material("Lilac blooms", (0.42, 0.24, 0.56))]
for name, x, z, rx, rz in [
    ("West cottage border", -3.95, 1.25, 0.73, 2.2),
    ("East cottage border", 5.84, 2.8, 0.78, 1.65),
    ("Flower bed by the glazing", -1.95, 3.83, 1.35, 0.55),
    ("West lawn border", -6.0, 6.05, 1.75, 3.1),
    ("East lawn border", 7.7, 5.65, 1.85, 3.0),
    ("Terrace planting west", -2.24, 8.55, 1.18, 1.65),
    ("Terrace planting east", 3.7, 7.62, 1.65, 0.86),
    ("Far lawn border", 7.05, 9.55, 2.2, 1.8),
    ("Woodland border west", -7.6, 9.1, 1.95, 1.36),
    ("Terrace foreground border", 4.15, 11.78, 1.7, 0.72),
]:
    bed = group(name)
    bed_patch(bed, x, z, rx, rz)
    scatter(shrubs[5:], bed, x, z, 0.38, 0.90, 23, rx * 0.92, rz * 0.9)
    scatter(tall_grass, bed, x + rx * 0.20, z, 0.50, 0.92, 12, rx * 0.66, rz * 0.79)
    scatter(short_grass, bed, x, z, 0.14, 0.3, 37, rx, rz)
    flower_drift(bed, x - rx * 0.40, z + rz * 0.42, rx * 0.39, rz * 0.26, cream)
    flower_drift(bed, x + rx * 0.32, z + rz * 0.44, rx * 0.33, rz * 0.3, purple, lavender=True)
    rock_x, rock_z, rock_height = x + rx * 0.65, z + rz * 0.35, rng.uniform(0.27, 0.62)
    place(rng.choice(rocks), bed, rock_x, rock_z, rock_height, rng.uniform(0, math.tau),
          base=surface_height(rock_x, rock_z) - rock_height * 0.20)
    merge_region(bed)


def block(name, parent, x, z, center_y, width, depth, height, mat, bevel=0.02, angle=0):
    bpy.ops.mesh.primitive_cube_add(size=1)
    obj = bpy.context.object
    obj.name = name
    obj.dimensions = (width, depth, height)
    bpy.ops.object.transform_apply(location=False, rotation=False, scale=True)
    obj.parent = parent
    obj.location = (x, -z, center_y)
    obj.rotation_euler.z = angle
    obj.data.materials.append(mat)
    if bevel:
        rounded = obj.modifiers.new("Rounded edges", "BEVEL")
        rounded.width = bevel
        rounded.segments = 2
        obj.modifiers.new("Weighted face normals", "WEIGHTED_NORMAL")
    return obj


stonework = group("Stone path and steps")
block("Threshold apron", stonework, 1.89, 3.44, 0.035, 2.41, 0.71, 0.17, stone_mats[1], 0.02)
path = [(1.83, 3.94), (1.71, 4.31), (1.54, 4.71), (1.28, 5.08), (1.02, 5.47),
        (0.85, 5.89), (0.78, 6.28), (0.81, 6.69), (0.86, 7.08)]
for i, (x, z) in enumerate(path):
    top = max(surface_height(x, z) + 0.045, 0.05 - max(0, i - 5) * 0.035)
    block("Limestone tread", stonework, x, z, top - 0.074, rng.uniform(0.94, 1.10),
          0.35, 0.148, rng.choice(stone_mats), 0.024, rng.uniform(-0.14, 0.11))
for i in range(4):
    top = stair_top + (terrace_floor - stair_top) * (i + 1) / 5
    block("Terrace step", stonework, stair_x, 7.36 + i * 0.26, top - 0.15, 1.33 + 0.05 * i,
          0.29, 0.30, stone_mats[i], 0.018)

# The lawn slopes down in front of the house. The stone platform bridges the grade.
terrace = group("Lower limestone terrace", frame=True)
floor_y = terrace_floor
deck = block("Terrace paving", terrace, 1.25, terrace_center, floor_y - 0.17, 5.65, terrace_depth,
             0.34, paver_mat, 0.025)
for uv_layer in list(deck.data.uv_layers):
    deck.data.uv_layers.remove(uv_layer)
flat_uv(deck.data, 1.8)
for i in range(11):
    x = -1.30 + i * 0.48
    if -0.1 < x < 1.65:
        continue
    for j in range(2 + int(i in (0, 1, 9, 10))):
        block("Retaining wall block", terrace, x + (j % 2) * 0.025, 8.07, floor_y + 0.10 + j * 0.19,
              0.46, 0.37, 0.18, stone_mats[(i + j) % 4], 0.022)


seating = group("Terrace seating and fire table")
def terrace_block(name, x, z, elevation, w, d, h, mat, bevel=0.025):
    return block(name, seating, x, z, floor_y + elevation, w, d, h, mat, bevel)

terrace_block("Sofa frame", -0.27, 8.77, 0.28, 1.86, 0.67, 0.12, wood)
terrace_block("Sofa back frame", -0.27, 8.47, 0.55, 1.86, 0.12, 0.6, wood)
for x in (-1.11, 0.57):
    terrace_block("Sofa arm", x, 8.76, 0.49, 0.13, 0.71, 0.34, wood)
    for z in (8.52, 9.01):
        terrace_block("Sofa leg", x, z, 0.13, 0.07, 0.07, 0.26, metal, 0.009)
for x in (-0.80, -0.27, 0.26):
    terrace_block("Seat cushion", x, 8.79, 0.41, 0.50, 0.54, 0.13, canvas, 0.052)
    terrace_block("Back cushion", x, 8.55, 0.66, 0.50, 0.16, 0.36, canvas_dark if x == -0.27 else canvas, 0.06)
terrace_block("Fire table base", -0.29, 9.94, 0.16, 1.13, 0.67, 0.32, metal)
terrace_block("Inset fire bed", -0.29, 9.94, 0.33, 0.72, 0.30, 0.02, soil_mat, 0.015)
ember = material("Warm ember", (0.56, 0.123, 0.026))
shader = ember.node_tree.nodes.get("Principled BSDF")
shader.inputs["Emission Color"].default_value = (1.0, 0.2, 0.025, 1)
shader.inputs["Emission Strength"].default_value = 2.0
for i in range(12):
    terrace_block("Fire glass ember", -0.55 + i * 0.045, 9.94 + rng.uniform(-0.10, 0.1),
                  0.345, 0.031, 0.027, rng.uniform(0.025, 0.048), ember, 0.008)
for i in range(8):
    terrace_block("Dining tabletop slat", 2.52, 9.40 + i * 0.18, 0.75, 0.79, 0.166, 0.06, wood, 0.014)
for x in (2.20, 2.84):
    for z in (9.49, 10.57):
        terrace_block("Dining table leg", x, z, 0.36, 0.055, 0.064, 0.73, metal, 0.008)
for x in (1.83, 3.21):
    for z in (9.65, 10.38):
        terrace_block("Dining chair seat", x, z, 0.43, 0.42, 0.43, 0.09, wood)
        back_x = x + (0.165 if x > 2.5 else -0.165)
        terrace_block("Dining chair back", back_x, z, 0.64, 0.08, 0.42, 0.35, wood)
        for dx in (-0.15, 0.15):
            for dz in (-0.15, 0.15):
                terrace_block("Dining chair leg", x + dx, z + dz, 0.20, 0.039, 0.039, 0.40, metal, 0.008)

lamps = group("Path lights and terrace lanterns")
for x, z in [(1.15, 3.88), (2.16, 4.84), (0.36, 5.65), (1.46, 6.75), (-1.60, 9.33), (3.69, 11.24)]:
    y = floor_y if z > 8.2 else surface_height(x, z)
    block("Lamp stem", lamps, x, z, y + 0.17, 0.055, 0.055, 0.34, metal, 0.013)
    block("Lamp glass", lamps, x, z, y + 0.36, 0.061, 0.061, 0.046, light, 0.01)
    block("Lamp cap", lamps, x, z, y + 0.40, 0.075, 0.075, 0.030, metal, 0.012)

# A glTF MASK material is encoded by the exporter from a math node on Alpha.
# Cutouts give the foliage correct directional shadows and avoid sorting whole trees.
for name in ("Cluster_Mat", "Brunch_material", "Grass_Mat", "Tall_grass_Mat"):
    for mat in bpy.data.materials:
        if mat.name != name and not mat.name.startswith(name + "."):
            continue
        shader = mat.node_tree.nodes.get("Principled BSDF")
        alpha = shader.inputs["Alpha"]
        if alpha.is_linked:
            link = alpha.links[0]
            previous = link.from_socket
            mat.node_tree.links.remove(link)
            mask = mat.node_tree.nodes.new("ShaderNodeMath")
            mask.operation = "GREATER_THAN"
            mask.inputs[1].default_value = 0.35
            mat.node_tree.links.new(previous, mask.inputs[0])
            mat.node_tree.links.new(mask.outputs[0], alpha)

destination.parent.mkdir(parents=True, exist_ok=True)
bpy.ops.export_scene.gltf(filepath=str(destination), export_format="GLB", export_extras=True,
                          export_apply=True, export_vertex_color="ACTIVE",
                          export_copyright="Oaks, bushes and grass tufts adapted from LOLIPOP (CC BY 4.0). "
                                           "Grass 005 by ambientCG and Rock Moss Set 01 and Square Concrete Pavers "
                                           "by Poly Haven (CC0). See the Apartment Tour asset credits.")
if blend_destination:
    blend_path = blend_destination[0].resolve()
    blend_path.parent.mkdir(parents=True, exist_ok=True)
    bpy.ops.object.select_all(action="DESELECT")
    turf.select_set(True)
    bpy.context.view_layer.objects.active = turf
    bpy.data.orphans_purge(do_recursive=True)
    bpy.ops.file.pack_all()
    bpy.ops.wm.save_as_mainfile(filepath=str(blend_path), compress=True)
