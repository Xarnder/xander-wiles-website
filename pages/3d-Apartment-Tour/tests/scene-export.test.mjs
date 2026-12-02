import assert from 'node:assert/strict';
import { readFile, mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import test from 'node:test';
import { prepareAssetRoot, prepareAssetRoots, captureTransform } from '../placement.mjs';
import { createExportGroup } from '../scene-export.mjs';

const packageRoot = process.env.THREE_TEST_PACKAGE;
const THREE = await import(packageRoot ? pathToFileURL(path.join(packageRoot, 'build/three.module.js')) : 'three');
const { GLTFLoader } = await import(packageRoot ? pathToFileURL(path.join(packageRoot, 'examples/jsm/loaders/GLTFLoader.js')) : 'three/addons/loaders/GLTFLoader.js');
const { GLTFExporter } = await import(packageRoot ? pathToFileURL(path.join(packageRoot, 'examples/jsm/exporters/GLTFExporter.js')) : 'three/addons/exporters/GLTFExporter.js');

// GLTFExporter uses the browser FileReader API to assemble its binary Blob.
globalThis.FileReader ??= class {
  readAsArrayBuffer(blob) {
    blob.arrayBuffer().then(result => { this.result = result; this.onloadend?.(); }, error => this.onerror?.(error));
  }
};
const loader = new GLTFLoader();
const demo = new URL('../demo/', import.meta.url);

async function parse(file) {
  const bytes = await readFile(file);
  return loader.parseAsync(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength), '');
}

function near(actual, expected, epsilon = 0.0001) {
  assert.equal(actual.length, expected.length);
  assert.ok(Math.hypot(...actual.map((value, i) => value - expected[i])) < epsilon, `${actual} differs from ${expected}`);
}

function vertices(root) {
  root.updateWorldMatrix(true, true);
  const points = [];
  root.traverse(mesh => {
    if (!mesh.isMesh) return;
    const attribute = mesh.geometry.getAttribute('position');
    for (let i = 0; i < attribute.count; i++) points.push(new THREE.Vector3().fromBufferAttribute(attribute, i).applyMatrix4(mesh.matrixWorld).toArray());
  });
  return points;
}

test('edited demo exports and reopens as 19 independent objects with unchanged pivots and geometry', async () => {
  const manifest = JSON.parse(await readFile(new URL('manifest.json', demo)));
  const group = new THREE.Group();
  const assets = [];
  for (const entry of manifest.models) {
    const prepared = prepareAssetRoot(await parse(new URL(entry.file, demo)));
    const asset = { ...prepared, name: entry.name };
    group.add(asset.root); assets.push(asset);
  }
  const sofa = assets.find(asset => asset.name === 'Slate blue sofa');
  sofa.root.position.set(-1.4, 0.2, 1.4);
  sofa.root.rotation.y = 0.35;
  sofa.root.scale.set(1.25, 0.8, 1.1);
  const tv = assets.find(asset => asset.name === 'Wall-mounted TV');
  tv.root.position.set(-3.8, 1.65, 0.6);
  tv.root.rotation.y = -0.1;
  const expected = assets.map(asset => ({
    name: asset.name, transform: captureTransform(asset.root),
    pivot: asset.root.position.toArray(), points: vertices(asset.root),
  }));
  const before = assets.map(asset => ({ transform: captureTransform(asset.root), data: JSON.stringify(asset.root.userData) }));
  const helper = new THREE.Camera(); helper.name = 'Viewer camera';
  group.add(helper); // A renderer helper must never get copied with the template.
  const snapshot = createExportGroup(group, assets);
  const buffer = await new GLTFExporter().parseAsync(snapshot, { binary: true, onlyVisible: false });
  const restored = prepareAssetRoots(await loader.parseAsync(buffer, ''));
  assert.equal(restored.length, 19);
  for (let i = 0; i < assets.length; i++) {
    const asset = restored.find(asset => asset.metadata.objectName === expected[i].name);
    assert.ok(asset);
    for (const property of ['position', 'quaternion', 'scale']) near(captureTransform(asset.root)[property], expected[i].transform[property]);
    const points = vertices(asset.root);
    assert.equal(points.length, expected[i].points.length);
    points.forEach((point, index) => near(point, expected[i].points[index]));
    assert.deepEqual(captureTransform(assets[i].root), before[i].transform);
    assert.equal(JSON.stringify(assets[i].root.userData), before[i].data);
    assert.equal(assets[i].root.parent, group, 'Export must not reparent live objects');
    asset.root.traverse(node => {
      assert.equal(node.userData.batch_glb, undefined);
      assert.equal(node.userData.tourAssetId, undefined);
      assert.equal(node.isCamera, undefined);
    });
  }
  const other = captureTransform(restored[1].root);
  restored[0].root.position.x += 3;
  assert.deepEqual(captureTransform(restored[1].root), other);
  if (process.env.APARTMENT_EXPORT_FIXTURE_DIR) {
    const directory = process.env.APARTMENT_EXPORT_FIXTURE_DIR;
    await mkdir(directory, { recursive: true });
    await writeFile(path.join(directory, 'edited-apartment.glb'), Buffer.from(buffer));
    await writeFile(path.join(directory, 'edited-apartment-expected.json'), JSON.stringify(expected));
  }
});

test('hidden objects can be retained or excluded and reopen with their visibility', async () => {
  const group = new THREE.Group();
  const visible = new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshStandardMaterial());
  const hidden = visible.clone(); hidden.visible = false;
  group.add(visible, hidden);
  const assets = [{ name: 'Visible', root: visible }, { name: 'Hidden', root: hidden }];
  const snapshot = createExportGroup(group, assets);
  const buffer = await new GLTFExporter().parseAsync(snapshot, { binary: true, onlyVisible: false });
  const restored = prepareAssetRoots(await loader.parseAsync(buffer, ''));
  assert.equal(restored.length, 2);
  assert.equal(restored.find(asset => asset.metadata.objectName === 'Hidden').root.visible, false);
  assert.equal(createExportGroup(group, assets, { includeHidden: false }).children.length, 1);
  visible.visible = false;
  assert.throws(() => createExportGroup(group, assets, { includeHidden: false }), /No objects/);
});

test('an ordinary multi-mesh GLB retains its hierarchy and saved edits', async () => {
  const scene = new THREE.Scene();
  scene.add(new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshStandardMaterial()));
  const child = new THREE.Mesh(new THREE.SphereGeometry(0.5), new THREE.MeshStandardMaterial());
  child.position.set(2, 3, 4); scene.add(child);
  const { root } = prepareAssetRoot({ scene });
  root.position.set(1, 2, 3); root.rotation.x = 0.2; root.scale.set(2, 1, 0.5);
  const group = new THREE.Group(); group.add(root);
  const expected = vertices(root);
  const snapshot = createExportGroup(group, [{ root, name: 'Multi mesh model' }]);
  const buffer = await new GLTFExporter().parseAsync(snapshot, { binary: true, onlyVisible: false });
  const [restored] = prepareAssetRoots(await loader.parseAsync(buffer, ''));
  assert.equal(restored.root.children.length, 2);
  assert.equal(restored.metadata.pivotMode, null);
  vertices(restored.root).forEach((point, index) => near(point, expected[index]));
});

test('unsupported saved scene metadata fails before objects are detached', () => {
  const group = new THREE.Group();
  const root = new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshStandardMaterial());
  const wrapper = createExportGroup(group, [{ root, name: 'Object' }]);
  const scene = new THREE.Scene(); scene.add(wrapper);
  wrapper.position.x = 3;
  assert.throws(() => prepareAssetRoots({ scene }), /unsupported transform/);
  assert.equal(wrapper.children[0].parent, wrapper);
});
