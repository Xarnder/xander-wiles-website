"""Render catalogue thumbnails from the same local GLBs used by the viewer.

Blender --background --factory-startup --python tools/render_furniture_previews.py
"""
import json
import math
from pathlib import Path
import bpy
from mathutils import Vector

DIRECTORY = Path(__file__).resolve().parents[1]
MANIFEST = DIRECTORY / 'furniture' / 'manifest.json'
data = json.loads(MANIFEST.read_text())

for entry in data['items']:
    bpy.ops.wm.read_factory_settings(use_empty=True)
    scene = bpy.context.scene
    scene.render.engine = 'CYCLES'
    scene.cycles.samples = 24
    scene.cycles.use_denoising = True
    scene.render.resolution_x = 360
    scene.render.resolution_y = 270
    scene.render.resolution_percentage = 100
    scene.render.image_settings.file_format = 'PNG'
    scene.render.image_settings.color_mode = 'RGB'
    scene.render.film_transparent = False
    scene.world = bpy.data.worlds.new('Studio')
    scene.world.use_nodes = True
    scene.world.node_tree.nodes['Background'].inputs['Color'].default_value = (0.78, 0.83, 0.9, 1)
    scene.world.node_tree.nodes['Background'].inputs['Strength'].default_value = 0.65
    scene.view_settings.view_transform = 'AgX'
    bpy.ops.import_scene.gltf(filepath=str(DIRECTORY / 'demo' / entry['file']))
    objects = list(scene.objects)
    rig = bpy.data.objects.new('Product', None)
    scene.collection.objects.link(rig)
    for obj in objects:
        if obj.parent is None:
            obj.parent = rig
    rig.rotation_euler.z = math.radians(entry['yawDegrees'])
    bpy.context.view_layer.update()
    vertices = [obj.matrix_world @ Vector(corner) for obj in objects if obj.type == 'MESH' for corner in obj.bound_box]
    low = Vector(tuple(min(p[i] for p in vertices) for i in range(3)))
    high = Vector(tuple(max(p[i] for p in vertices) for i in range(3)))
    size = high - low
    entry['dimensions'] = [round(size.x, 2), round(size.z, 2), round(size.y, 2)]
    rig.location = Vector((-(low.x + high.x) / 2, -(low.y + high.y) / 2, -low.z))
    bpy.context.view_layer.update()
    bpy.ops.mesh.primitive_plane_add(size=200, location=(0, 0, -0.01))
    ground = bpy.context.object
    material = bpy.data.materials.new('Backdrop')
    material.diffuse_color = (0.82, 0.86, 0.91, 1)
    ground.data.materials.append(material)
    span = max(size)
    for name, location, energy, radius in [
        ('Key', (-3, -4, 7), 1000, 5), ('Fill', (4, -1, 4), 450, 4), ('Rim', (0, 5, 5), 600, 3)
    ]:
        light = bpy.data.lights.new(name, 'AREA')
        light.energy = energy * max(1, span / 2)
        light.shape = 'DISK'
        light.size = radius
        obj = bpy.data.objects.new(name, light)
        scene.collection.objects.link(obj)
        obj.location = Vector(location) * max(1, span / 3)
        obj.rotation_euler = (Vector((0, 0, size.z / 2)) - obj.location).to_track_quat('-Z', 'Y').to_euler()
    camera = bpy.data.objects.new('Camera', bpy.data.cameras.new('Camera'))
    scene.collection.objects.link(camera)
    scene.camera = camera
    target = Vector((0, 0, size.z / 2))
    camera.location = target + Vector((5, -7, 5)).normalized() * max(5, span * 3)
    camera.rotation_euler = (target - camera.location).to_track_quat('-Z', 'Y').to_euler()
    camera.data.type = 'ORTHO'
    inverse = camera.rotation_euler.to_matrix().transposed()
    corners = [inverse @ (Vector((x, y, z)) - target) for x in (-size.x / 2, size.x / 2) for y in (-size.y / 2, size.y / 2) for z in (0, size.z)]
    width = max(p.x for p in corners) - min(p.x for p in corners)
    height = max(p.y for p in corners) - min(p.y for p in corners)
    camera.data.ortho_scale = max(width, height * 360 / 270) * 1.18
    scene.render.filepath = str(DIRECTORY / 'furniture' / 'previews' / f"{entry['id']}.png")
    bpy.ops.render.render(write_still=True)
    print(f"Rendered {entry['id']}", flush=True)

MANIFEST.write_text(json.dumps(data, indent=2, ensure_ascii=False) + '\n')
