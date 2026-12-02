"""Run after the Node construction tests, optionally including a browser-drawn GLB."""
import os
from pathlib import Path
import bpy


def near(actual, expected):
    assert abs(actual - expected) < 0.0001, (actual, expected)


def check(path, height, thickness):
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.ops.import_scene.gltf(filepath=str(path))
    meshes = [obj for obj in bpy.context.scene.objects if obj.type == 'MESH']
    assert len(meshes) == 5, [(obj.name, obj.type) for obj in meshes]
    walls = [obj for obj in meshes if obj.name.startswith('Wall')]
    floors = [obj for obj in meshes if obj.name.startswith('Floor')]
    assert len(walls) == 4 and len(floors) == 1
    for wall in walls:
        coordinates = [wall.matrix_world @ vertex.co for vertex in wall.data.vertices]
        bottom, top = min(p.z for p in coordinates), max(p.z for p in coordinates)
        edited = wall.name.replace('_', ' ') == 'Wall 1'
        near(bottom, 0.5 if edited else 0)
        near(top - bottom, height * (1.2 if edited else 1))
        # A horizontal or vertical wall's short plan dimension is its thickness.
        near(min(max(p.x for p in coordinates) - min(p.x for p in coordinates),
                 max(p.y for p in coordinates) - min(p.y for p in coordinates)), thickness)
        assert len(wall.data.materials) == 1
        assert all(poly.area > 0 for poly in wall.data.polygons)
    floor = floors[0]
    vertices = [floor.matrix_world @ vertex.co for vertex in floor.data.vertices]
    near(max(p.z for p in vertices), 0)
    near(min(p.z for p in vertices), -0.15)
    assert floor.parent == walls[0].parent
    assert floor.parent.name.startswith('Apartment')
    print(f'PASS: {path.name}: separate walls/floor, pivots, edited heights, thicknesses and materials')


check(Path(os.environ.get('APARTMENT_EXPORT_FIXTURE_DIR', '/tmp/apartment-scene-export-tests')) / 'drawn-room.glb', 2.7, 0.2)
if os.environ.get('APARTMENT_DRAWN_BROWSER_EXPORT'):
    check(Path(os.environ['APARTMENT_DRAWN_BROWSER_EXPORT']), 3.2, 0.25)
