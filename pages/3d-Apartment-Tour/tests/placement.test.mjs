import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import test from 'node:test';
import { prepareAssetRoot, captureTransform, restoreTransform } from '../placement.mjs';

// Use a temporary Three.js install for tests; the website uses its CDN import map.
const packageRoot = process.env.THREE_TEST_PACKAGE;
const THREE = await import(packageRoot ? pathToFileURL(path.join(packageRoot, 'build/three.module.js')) : 'three');
const { GLTFLoader } = await import(packageRoot ?
  pathToFileURL(path.join(packageRoot, 'examples/jsm/loaders/GLTFLoader.js')) : 'three/addons/loaders/GLTFLoader.js');
const loader = new GLTFLoader();
const demo = new URL('../demo/', import.meta.url);

async function parse(file) {
  const bytes = await readFile(file);
  return loader.parseAsync(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength), '');
}

function near(actual, expected, epsilon = 0.0001) {
  assert.equal(actual.length, expected.length);
  assert.ok(Math.hypot(...actual.map((v, i) => v - expected[i])) < epsilon, `${actual} differs from ${expected}`);
}

test('all 19 real demo GLBs restore once and rotate about their individual pivots', async () => {
  const manifest = JSON.parse(await readFile(new URL('manifest.json', demo)));
  const placements = new Set();
  const scene = new THREE.Scene();
  for (const entry of manifest.models) {
    const gltf = await parse(new URL(entry.file, demo));
    const { root, metadata } = prepareAssetRoot(gltf);
    assert.notEqual(root, gltf.scene, 'Select the asset node, not the scene wrapper');
    placements.add(metadata.placement);
    near(root.position.toArray(), metadata.scenePosition);
    // Applying metadata a second time must not double an already-placed offset.
    prepareAssetRoot(gltf);
    near(root.position.toArray(), metadata.scenePosition);
    const original = captureTransform(root);
    scene.add(root);
    root.rotateY(Math.PI / 3);
    root.updateWorldMatrix(true, true);
    near(root.getWorldPosition(new THREE.Vector3()).toArray(), metadata.scenePosition);
    root.position.x += 10;
    restoreTransform(root, original);
    near(root.position.toArray(), metadata.scenePosition);
    near(root.quaternion.toArray(), original.quaternion);
  }
  assert.equal(scene.children.length, 19);
  assert.deepEqual([...placements].sort(), ['ORIGIN', 'SCENE']);
});

test('a material-split asset moves as one node without moving its sibling', async () => {
  const gltf = await parse(new URL('Sofa.glb', demo));
  const { root, metadata } = prepareAssetRoot(gltf);
  let meshes = 0;
  root.traverse(node => { if (node.isMesh) meshes++; });
  assert.ok(meshes > 1, 'The real export has separate material primitives');
  const sibling = new THREE.Object3D();
  sibling.position.set(2, 3, 4);
  const scene = new THREE.Scene();
  scene.add(root, sibling);
  root.position.addScalar(7);
  near(sibling.position.toArray(), [2, 3, 4]);
  assert.notDeepEqual(root.position.toArray(), metadata.scenePosition);
});

test('ordinary GLBs retain their stored transforms and hierarchy', () => {
  const scene = new THREE.Group();
  const object = new THREE.Object3D();
  object.position.set(4, 5, 6);
  object.rotation.y = 0.4;
  object.scale.set(1, 2, 3);
  scene.add(object);
  const initial = captureTransform(object);
  assert.equal(prepareAssetRoot({ scene }).root, object);
  assert.deepEqual(captureTransform(object), initial);
  scene.add(new THREE.Object3D());
  assert.equal(prepareAssetRoot({ scene }).root, scene);
});

test('invalid placement data is rejected before it can corrupt the scene', () => {
  for (const scenePosition of [[1, 2], [1, NaN, 3], [1, '2', 3]]) {
    const scene = new THREE.Group();
    const root = new THREE.Object3D();
    root.userData.batch_glb = {schemaVersion: 1, coordinateSystem: 'glTF_Y_UP', rotationScaleBaked: true, scenePosition};
    scene.add(root);
    assert.throws(() => prepareAssetRoot({ scene }), /invalid/);
    near(root.position.toArray(), [0, 0, 0]);
  }
});

test('Blender parent shear and mirrored geometry reconstruct in actual GLTFLoader', {
  skip: !process.env.BATCH_GLB_FIXTURE_DIR && 'Run Blender test_scene_placement.py with BATCH_GLB_FIXTURE_DIR first',
}, async () => {
  const directory = process.env.BATCH_GLB_FIXTURE_DIR;
  const expected = JSON.parse(await readFile(path.join(directory, 'expected.json')));
  for (const fixture of expected) {
    const { root } = prepareAssetRoot(await parse(path.join(directory, fixture.file)));
    near(root.position.toArray(), fixture.pivot);
    root.updateWorldMatrix(true, true);
    const points = [];
    root.traverse(mesh => {
      if (!mesh.isMesh) return;
      const positions = mesh.geometry.getAttribute('position');
      for (let i = 0; i < positions.count; i++) {
        points.push(new THREE.Vector3().fromBufferAttribute(positions, i).applyMatrix4(mesh.matrixWorld));
      }
    });
    for (const point of fixture.worldVertices) {
      assert.ok(Math.min(...points.map(candidate => candidate.distanceTo(new THREE.Vector3(...point)))) < 0.0001);
    }
    for (const candidate of points) {
      assert.ok(Math.min(...fixture.worldVertices.map(point => candidate.distanceTo(new THREE.Vector3(...point)))) < 0.0001);
    }
  }
});
