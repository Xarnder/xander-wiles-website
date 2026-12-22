import assert from 'node:assert/strict';
import path from 'node:path';
import { readFile, mkdir, writeFile, stat } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';
import test from 'node:test';
import { prepareFurniture, furnitureAnchor, furnitureName } from '../furniture.mjs';
import { createFloor } from '../construction.mjs';
import { prepareAssetRoots, captureTransform } from '../placement.mjs';
import { createExportGroup } from '../scene-export.mjs';
import { EditHistory } from '../history.mjs';

const packageRoot = process.env.THREE_TEST_PACKAGE;
const THREE = await import(packageRoot ? pathToFileURL(path.join(packageRoot, 'build/three.module.js')) : 'three');
const loadAddon = async file => import(packageRoot ? pathToFileURL(path.join(packageRoot, `examples/jsm/${file}.js`)) : `three/addons/${file}.js`);
const { GLTFLoader } = await loadAddon('loaders/GLTFLoader');
const { GLTFExporter } = await loadAddon('exporters/GLTFExporter');
globalThis.FileReader ??= class { readAsArrayBuffer(blob) { blob.arrayBuffer().then(result => { this.result = result; this.onloadend?.(); }, error => this.onerror?.(error)); } };
const { items } = JSON.parse(await readFile(new URL('../furniture/manifest.json', import.meta.url)));
const near = (a, b, epsilon = 1e-5) => assert.ok(Math.abs(a - b) < epsilon, `${a} != ${b}`);
async function instance(item, anchor = new THREE.Vector3()) {
  const bytes = await readFile(new URL(`../demo/${item.file}`, import.meta.url));
  const gltf = await new GLTFLoader().parseAsync(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength), '');
  return prepareFurniture(THREE, gltf, item, anchor);
}
function geometry(root) {
  const meshes = [];
  root.traverse(node => { if (node.isMesh) meshes.push(node); });
  return meshes;
}
const floorAsset = (outline, elevation = 0, name = 'Floor') => ({ name, root: createFloor(THREE, outline.map(([x,z]) => ({x,z})), { thickness:0.2, elevation }) });

test('every catalogue item has a preview and is placed at real scale on the requested floor', async () => {
  assert.equal(new Set(items.map(item => item.id)).size, items.length);
  assert.equal(items.length, 13);
  const anchor = new THREE.Vector3(2, 1.25, -3);
  for (const item of items) {
    assert.ok((await stat(new URL(`../furniture/previews/${item.id}.png`, import.meta.url))).size > 100);
    const root = await instance(item, anchor);
    const box = new THREE.Box3().setFromObject(root, true);
    const center = box.getCenter(new THREE.Vector3());
    const size = box.getSize(new THREE.Vector3());
    near(center.x, anchor.x); near(center.z, anchor.z);
    near(box.min.y, anchor.y + item.elevation);
    item.dimensions.forEach((value, i) => near(size.toArray()[i], value, 0.025));
    assert.deepEqual(root.scale.toArray(), [1,1,1]);
    assert.equal(root.userData.furniture_catalogue.id, item.id);
    assert.ok(geometry(root).length > 0);
    root.traverse(node => assert.equal(node.userData.batch_glb, undefined));
  }
});

test('duplicate furniture has separate pivots, materials and geometry and gets distinct names', async () => {
  const item = items[0];
  const first = await instance(item), second = await instance(item, new THREE.Vector3(3,0,0));
  const before = captureTransform(second);
  first.position.y = 2; first.scale.setScalar(2);
  assert.deepEqual(captureTransform(second), before);
  const firstMeshes = geometry(first), secondMeshes = geometry(second);
  firstMeshes.forEach((mesh, index) => {
    assert.notEqual(mesh.geometry, secondMeshes[index].geometry);
    assert.notEqual(mesh.material, secondMeshes[index].material);
    mesh.geometry.dispose();
  });
  assert.ok(new THREE.Box3().setFromObject(second, true).getSize(new THREE.Vector3()).x > 2);
  assert.equal(furnitureName(item.name, []), item.name);
  assert.equal(furnitureName(item.name, [{name:item.name},{name:`${item.name} (2)`}]), `${item.name} (3)`);
});

test('placement uses a selected raised floor, real concave surfaces, and offsets repeated additions', () => {
  const ground = floorAsset([[-5,-5],[5,-5],[5,5],[-5,5]], 0);
  const raised = floorAsset([[-2,-2],[2,-2],[2,2],[-2,2]], 2, 'Floor 2');
  raised.root.position.x += 10;
  const target = furnitureAnchor(THREE, [ground, raised], { selected:raised });
  near(target.x, 10); near(target.y, 2);
  const lShape = floorAsset([[0,0],[5,0],[5,1],[1,1],[1,5],[0,5]], 1.5);
  const concave = furnitureAnchor(THREE, [lShape], { preferred:new THREE.Vector3(10,0,10) });
  near(concave.y, 1.5);
  assert.ok(concave.x <= 1 || concave.z <= 1, 'The insertion point must not be in the missing corner');
  const copy = new THREE.Group(); copy.userData.furniture_catalogue = {id:'sofa'};
  const shifted = furnitureAnchor(THREE, [ground,{name:'Sofa',root:copy}]);
  assert.ok(Math.hypot(shifted.x,shifted.z) > 0.5);
  assert.deepEqual(furnitureAnchor(THREE, [], {preferred:new THREE.Vector3(50,50,50), elevation:0.75}).toArray(), [0,0.75,0]);
  raised.root.visible = false;
  near(furnitureAnchor(THREE, [ground,raised], {selected:raised}).y, 0);
});

test('adding, editing, undoing and saving furniture retains independent models and PBR materials', async () => {
  const group = new THREE.Group();
  const first = await instance(items[0]); first.name = items[0].name;
  const second = await instance(items[0], new THREE.Vector3(3,0,0)); second.name = `${items[0].name} (2)`;
  const history = new EditHistory();
  const assets = [first,second].map(root => ({root,name:root.name,metadata:{pivotMode:'FURNITURE'}}));
  group.add(first,second);
  history.recordAddition([second], 'Add furniture', {add:root=>group.add(root),remove:root=>group.remove(root),dispose:()=>{}});
  history.begin([second], 'Move'); second.position.set(4,0.5,-1); history.commit();
  assert.equal(history.undo(), 'Move'); assert.equal(history.undo(), 'Add furniture');
  assert.deepEqual(group.children, [first]);
  history.redo(); history.redo();
  second.scale.setScalar(1.2); second.rotation.y += 0.3;
  const expected = assets.map(asset => ({ name:asset.name, transform:captureTransform(asset.root), bounds:new THREE.Box3().setFromObject(asset.root,true) }));
  const buffer = await new GLTFExporter().parseAsync(createExportGroup(group,assets), {binary:true,onlyVisible:false});
  const restored = prepareAssetRoots(await new GLTFLoader().parseAsync(buffer,''));
  assert.equal(restored.length, 2);
  restored.forEach(({root,metadata},i) => {
    assert.equal(metadata.objectName, expected[i].name);
    for (const key of ['position','quaternion','scale']) captureTransform(root)[key].forEach((v,j)=>near(v,expected[i].transform[key][j]));
    const box = new THREE.Box3().setFromObject(root,true);
    for (const side of ['min','max']) box[side].toArray().forEach((v,j)=>near(v,expected[i].bounds[side].toArray()[j]));
    assert.equal(root.userData.furniture_catalogue.id, 'sofa');
    assert.ok(geometry(root).every(mesh=>mesh.material.isMeshStandardMaterial));
  });
  if (process.env.APARTMENT_EXPORT_FIXTURE_DIR) {
    await mkdir(process.env.APARTMENT_EXPORT_FIXTURE_DIR,{recursive:true});
    await writeFile(path.join(process.env.APARTMENT_EXPORT_FIXTURE_DIR,'catalogue-sofas.glb'),Buffer.from(buffer));
  }
});

test('built-in scenes favour indoor floors and allow a selected small store', () => {
  const slab = (name, width, y) => {
    const root = new THREE.Mesh(new THREE.BoxGeometry(width, 0.1, width));
    root.position.y = y - 0.05;
    return { name, root };
  };
  const lawn = slab('Garden lawn and woodland floor', 30, 0);
  lawn.metadata = { garden: true };
  const house = slab('Cube', 8, 0.15);
  const mattress = slab('Bed_M_Mattress_0', 2, 0.49);
  near(furnitureAnchor(THREE, [lawn, mattress, house], { preferred: new THREE.Vector3(0, 1, 0) }).y, 0.15);
  near(furnitureAnchor(THREE, [lawn, house]).y, 0.15);
  const store = slab('Small store', 0.6, 0.2);
  near(furnitureAnchor(THREE, [house, store], { selected: store }).y, 0.2);
});
