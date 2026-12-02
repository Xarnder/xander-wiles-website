"""Run with Blender --background --factory-startup --python this_file.py.

APARTMENT_EXPORT_FIXTURE_DIR points to fixtures written by scene-export.test.mjs.
Also creates textured-test.glb for exercising the actual browser download path.
Set APARTMENT_BROWSER_EXPORT to that model's saved GLB to verify its texture.
"""
import json
import math
import os
from pathlib import Path

import bpy
from mathutils import Vector
from mathutils.kdtree import KDTree


directory = Path(os.environ["APARTMENT_EXPORT_FIXTURE_DIR"])


def import_glb(filename):
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.ops.import_scene.gltf(filepath=str(filename))
    bpy.context.view_layer.update()


def blender_point(point):
    return Vector((point[0], -point[2], point[1]))


def point_tree(points):
    tree = KDTree(len(points))
    for index, point in enumerate(points):
        tree.insert(point, index)
    tree.balance()
    return tree


import_glb(directory / "edited-apartment.glb")
expected = json.loads((directory / "edited-apartment-expected.json").read_text())
for entry in expected:
    root = bpy.data.objects.get(entry["name"])
    assert root is not None, entry["name"]
    assert (root.matrix_world.translation - blender_point(entry["pivot"])).length < 0.0001, entry["name"]
    meshes = [obj for obj in [root, *root.children_recursive] if obj.type == "MESH"]
    actual = [obj.matrix_world @ vertex.co for obj in meshes for vertex in obj.data.vertices]
    wanted = [blender_point(point) for point in entry["points"]]
    actual_tree, wanted_tree = point_tree(actual), point_tree(wanted)
    assert all(actual_tree.find(point)[2] < 0.0001 for point in wanted), entry["name"]
    assert all(wanted_tree.find(point)[2] < 0.0001 for point in actual), entry["name"]
    assert all(obj.data.materials for obj in meshes), entry["name"]
assert not any(obj.type in {"CAMERA", "LIGHT"} for obj in bpy.data.objects)
print(f"PASS: Blender imported {len(expected)} edited objects with correct pivots, geometry and materials")

browser_export = os.environ.get("APARTMENT_BROWSER_EXPORT")
if browser_export:
    import_glb(browser_export)
    root = bpy.data.objects.get("Textured_cube")
    assert root is not None
    assert (root.matrix_world.translation - Vector((2, 1, 1.25))).length < 0.0001
    assert all(abs(value - 1.5) < 0.0001 for value in root.matrix_world.to_scale())
    # In the viewer, rotating around Y becomes rotation around Blender's Z.
    assert abs(root.matrix_world.to_euler().z - math.radians(30)) < 0.0001
    meshes = [obj for obj in [root, *root.children_recursive] if obj.type == "MESH"]
    assert all(obj.data.uv_layers for obj in meshes)
    images = [node.image for obj in meshes for material in obj.data.materials
              if material and material.use_nodes for node in material.node_tree.nodes
              if node.type == "TEX_IMAGE" and node.image]
    assert images and all(image.packed_file for image in images), "Texture must be embedded"
    colors = set()
    for image in images:
        pixels = list(image.pixels)
        colors.update(tuple(round(value, 2) for value in pixels[i:i + 3]) for i in range(0, len(pixels), 4))
    assert {(1.0, 0.0, 0.0), (0.0, 1.0, 0.0), (0.0, 0.0, 1.0), (1.0, 1.0, 1.0)} <= colors, colors
    print("PASS: Browser-saved GLB retains Blender placement, scale, rotation, UVs and embedded texture pixels")
else:
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.ops.mesh.primitive_cube_add(size=1)
    cube = bpy.context.object
    cube.name = "Textured_cube"
    image = bpy.data.images.new("Baked color test", width=8, height=8)
    palette = [(1, 0, 0, 1), (0, 1, 0, 1), (0, 0, 1, 1), (1, 1, 1, 1)]
    pixels = [channel for y in range(8) for x in range(8)
              for channel in palette[(x // 4) + 2 * (y // 4)]]
    image.pixels.foreach_set(pixels)
    image.pack()
    material = bpy.data.materials.new("Baked color material")
    material.use_nodes = True
    shader = material.node_tree.nodes.get("Principled BSDF")
    texture = material.node_tree.nodes.new("ShaderNodeTexImage")
    texture.image = image
    material.node_tree.links.new(texture.outputs["Color"], shader.inputs["Base Color"])
    shader.inputs["Roughness"].default_value = 0.35
    cube.data.materials.append(material)
    bpy.ops.export_scene.gltf(filepath=str(directory / "textured-test.glb"), export_format="GLB", use_selection=True)
    print("Created textured-test.glb for browser export verification")
