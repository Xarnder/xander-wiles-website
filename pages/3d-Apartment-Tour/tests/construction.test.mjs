import assert from 'node:assert/strict';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { writeFile, mkdir } from 'node:fs/promises';
import test from 'node:test';
import { snapPoint, validatePath, polygonArea, wallFootprints, createWalls, createFloor } from '../construction.mjs';
import { createExportGroup } from '../scene-export.mjs';
import { prepareAssetRoots } from '../placement.mjs';

const packageRoot = process.env.THREE_TEST_PACKAGE;
const THREE = await import(packageRoot ? pathToFileURL(path.join(packageRoot, 'build/three.module.js')) : 'three');
const loadAddon = async file => import(packageRoot ? pathToFileURL(path.join(packageRoot, `examples/jsm/${file}.js`)) : `three/addons/${file}.js`);
const { GLTFExporter } = await loadAddon('exporters/GLTFExporter');
const { GLTFLoader } = await loadAddon('loaders/GLTFLoader');
globalThis.FileReader ??= class { readAsArrayBuffer(blob) { blob.arrayBuffer().then(result => { this.result = result; this.onloadend?.(); }, error => this.onerror?.(error)); } };

const points = coordinates => coordinates.map(([x, z]) => ({ x, z }));
const rectangle = points([[-3, -2], [3, -2], [3, 2], [-3, 2]]);
const near = (a, b) => assert.ok(Math.abs(a - b) < 1e-5, `${a} != ${b}`);
function box(root) { return new THREE.Box3().setFromObject(root, true); }
function volume(root) {
  const positions = root.geometry.getAttribute('position');
  let volume = 0;
  for (let i = 0; i < positions.count; i += 3) {
    const a = new THREE.Vector3().fromBufferAttribute(positions, i);
    const b = new THREE.Vector3().fromBufferAttribute(positions, i + 1);
    const c = new THREE.Vector3().fromBufferAttribute(positions, i + 2);
    volume += a.dot(b.cross(c)) / 6;
  }
  return volume;
}

test('grid snaps negative coordinates, auto axes, fixed axes and free diagonals', () => {
  const previous = points([[1, -2]]);
  assert.deepEqual(snapPoint({ x: -1.14, z: 0.38 }, [], 0.25), { x: -1.25, z: 0.5 });
  assert.deepEqual(snapPoint({ x: 3.1, z: -1.2 }, previous, 0.5), { x: 3, z: -2 });
  assert.deepEqual(snapPoint({ x: 1.4, z: 2.1 }, previous, 0.5), { x: 1, z: 2 });
  assert.deepEqual(snapPoint({ x: 3.1, z: 2.1 }, previous, 0.5, 'x'), { x: 3, z: -2 });
  assert.deepEqual(snapPoint({ x: 3.1, z: 2.1 }, previous, 0.5, 'z'), { x: 1, z: 2 });
  assert.deepEqual(snapPoint({ x: 3.1, z: 2.1 }, previous, 0.5, 'free'), { x: 3, z: 2 });
  assert.throws(() => snapPoint({ x: 1, z: 1 }, [], 0), /positive/);
});

test('floor outlines accept concave rooms but reject crossings, retracing, touching and zero area', () => {
  const lShape = points([[0, 0], [4, 0], [4, 2], [2, 2], [2, 4], [0, 4]]);
  assert.equal(validatePath(lShape, true), null);
  assert.equal(polygonArea(lShape), 12);
  for (const bad of [
    [[0, 0], [2, 2], [0, 2], [2, 0]],
    [[0, 0], [2, 0], [1, 0], [1, 2]],
    [[0, 0], [4, 0], [4, 4], [2, 0], [0, 4]],
    [[0, 0], [1, 0], [2, 0]],
    [[0, 0], [1, 0], [1, 0]],
  ]) assert.ok(validatePath(points(bad), true));
  assert.ok(validatePath(points([[0, 0], [NaN, 0]])));
  assert.throws(() => createFloor(THREE, lShape, { thickness: -1 }), /dimensions/);
});

test('walls use measured height and thickness, with continuous mitered corners and base pivots', () => {
  const outlines = wallFootprints(rectangle, 0.2, true);
  for (let i = 0; i < outlines.length; i++) {
    assert.deepEqual(outlines[i][1], outlines[(i + 1) % 4][0]);
    assert.deepEqual(outlines[i][2], outlines[(i + 1) % 4][3]);
  }
  const walls = createWalls(THREE, rectangle, { thickness: 0.2, height: 2.7, elevation: 1 }, true);
  assert.equal(walls.length, 4);
  walls.forEach(wall => { near(box(wall).min.y, 1); near(box(wall).max.y, 3.7); near(wall.position.y, 1); assert.ok(volume(wall) > 0); });
  const straight = createWalls(THREE, points([[1, 2], [5, 2]]), { thickness: 0.3, height: 3 })[0];
  const size = box(straight).getSize(new THREE.Vector3());
  near(size.x, 4); near(size.z, 0.3); near(size.y, 3);
  assert.deepEqual(straight.position.toArray(), [3, 0, 2]);
});

test('concave floor is a solid slab below its top level with outward triangle winding', () => {
  const outline = points([[0, 0], [4, 0], [4, 2], [2, 2], [2, 4], [0, 4]]);
  for (const polygon of [outline, [...outline].reverse()]) {
    const floor = createFloor(THREE, polygon, { thickness: 0.25, elevation: 1.5 });
    near(box(floor).min.y, 1.25); near(box(floor).max.y, 1.5);
    near(volume(floor), 12 * 0.25);
    assert.deepEqual(floor.position.toArray(), [2, 1.5, 2]);
  }
});

test('drawn walls and floor export as separate edited objects and reload without helpers', async () => {
  const roots = createWalls(THREE, rectangle, { thickness: 0.2, height: 2.7 }, true);
  roots.push(createFloor(THREE, rectangle, { thickness: 0.15 }));
  const group = new THREE.Group();
  roots.forEach((root, i) => { root.name = i < 4 ? `Wall ${i + 1}` : 'Floor 1'; group.add(root); });
  roots[0].position.y += 0.5; roots[0].scale.y = 1.2;
  const snapshot = createExportGroup(group, roots.map(root => ({ root, name: root.name, metadata: { pivotMode: 'DRAWN' } })));
  const buffer = await new GLTFExporter().parseAsync(snapshot, { binary: true, onlyVisible: false });
  const restored = prepareAssetRoots(await new GLTFLoader().parseAsync(buffer, ''));
  assert.equal(restored.length, 5);
  restored.forEach(({ root, metadata }, i) => {
    assert.equal(metadata.objectName, roots[i].name);
    assert.deepEqual(root.position.toArray(), roots[i].position.toArray());
    assert.deepEqual(root.scale.toArray(), roots[i].scale.toArray());
    for (const side of ['min', 'max']) for (const axis of ['x', 'y', 'z']) near(box(root)[side][axis], box(roots[i])[side][axis]);
    assert.equal(root.userData.construction.kind, i < 4 ? 'wall' : 'floor');
  });
  if (process.env.APARTMENT_EXPORT_FIXTURE_DIR) {
    await mkdir(process.env.APARTMENT_EXPORT_FIXTURE_DIR, { recursive: true });
    await writeFile(path.join(process.env.APARTMENT_EXPORT_FIXTURE_DIR, 'drawn-room.glb'), Buffer.from(buffer));
  }
});
