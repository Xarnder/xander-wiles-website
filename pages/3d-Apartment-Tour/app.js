import * as THREE from 'three';
import { clone as cloneObject } from 'three/addons/utils/SkeletonUtils.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { GLTFExporter } from 'three/addons/exporters/GLTFExporter.js';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { TransformControls } from 'three/addons/controls/TransformControls.js';
import { PointerLockControls } from 'three/addons/controls/PointerLockControls.js';
import { setupGraphics } from './graphics.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { prepareAssetRoots, captureTransform, restoreTransform } from './placement.mjs';
import { EditHistory } from './history.mjs';
import { createExportGroup, sceneFilename } from './scene-export.mjs';
import { DrawingTools } from './drawing.js';
import { FurnitureCatalogue } from './catalogue.js';
import { prepareFurniture, furnitureAnchor, furnitureName } from './furniture.mjs';

const $ = id => document.getElementById(id);
const cubeIcon = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="m12 3 8 4.5v9L12 21l-8-4.5v-9ZM4 7.5l8 4.5 8-4.5M12 12v9"/></svg>';
const eyeIcon = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M2 12s3.5-6 10-6 10 6 10 6-3.5 6-10 6S2 12 2 12Z"/><circle cx="12" cy="12" r="2.5"/></svg>';
const hiddenIcon = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="m3 3 18 18M9 6.4c1-.3 2-.4 3-.4 6.5 0 10 6 10 6a19 19 0 0 1-3 3.6M6 7.3A21 21 0 0 0 2 12s3.5 6 10 6c1.6 0 3-.4 4.2-.9"/></svg>';
const transformModes = {
  translate: { property: 'position', label: 'Position', step: '0.01', help: 'Drag an arrow to move along an axis, or a square to move across a plane.' },
  scale: { property: 'scale', label: 'Scale · 1 = original size', step: '0.01', help: 'Drag a colored box to scale one axis. Drag the white center up or right to scale evenly.' },
  rotate: { property: 'rotation', label: 'Rotation · degrees', step: '1', help: 'Drag a colored ring to rotate around that axis at the object’s own pivot.' },
};
const builtInScenes = {
  'small-house': { title: 'Small House Version 3', file: 'small-house.glb', garden: 'garden.glb', lighting: 'golden' },
  'flat-11': { title: 'Flat 11', file: 'flat-11.glb', lighting: 'studio' },
};
const defaultSceneId = 'small-house';
const sceneButtons = document.querySelectorAll('[data-tour-scene]');
const state = { assets: [], selected: null, sceneId: defaultSceneId, isDemo: true, removedObject: false, busy: false, exporting: false, generation: 0, transform: 'translate', editing: false, fullscreen: false, walk: false, dragLook: false };
let pendingSceneId = null;
let sceneLoad = null;
let renderer, scene, camera, orbit, transform, walk, bounds, shadow, grid, ground, selectionBox, pivot;
let gardenCamera = false;
let resizeObserver, frameRequest, toastTimer, lastTime = 0;
let uniformScaleDrag = null;
let graphics;
let drawing;
let catalogue;
const assetsByRoot = new WeakMap();
const constructionCounts = { wall: 0, floor: 0 };
const dragPointer = new THREE.Vector2();
const raycaster = new THREE.Raycaster();
const pointer = new THREE.Vector2();
const keys = new Set();
const assetGroup = new THREE.Group();
assetGroup.name = 'Apartment assets';
const gardenCenter = new THREE.Vector3(1, 1.8, 2.5);
const gardenWalkRadius = 11;
const eveningLights = [
  { position: [-0.1, 2.12, 1.6], power: 22, range: 5.3, color: 0xffd4a2 },
  { position: [1.02, 0.36, 5.48], power: 4, range: 3.0, color: 0xffca80 },
  { position: [-0.29, -0.02, 9.94], power: 10, range: 3.7, color: 0xff9c53 },
].map(({ position, power, range, color }) => {
  const light = new THREE.PointLight(color, 0, range);
  light.position.fromArray(position);
  light.visible = false;
  return { light, power };
});
const loader = new GLTFLoader();
const resources = new Set();
const downloadURLs = new Set();
const editHistory = new EditHistory();

function updateHistoryUI() {
  $('edit-mode').disabled = state.busy || state.exporting || Boolean(transform?.dragging);
  $('duplicate-object').disabled = $('edit-mode').disabled || state.walk;
  const unavailable = !state.editing || $('edit-mode').disabled || state.walk;
  const drawingHistory = drawing?.active && (drawing.hasDraft || drawing.future.length);
  $('undo-edit').disabled = unavailable || !(drawing?.hasDraft || editHistory.canUndo);
  $('redo-edit').disabled = unavailable || !(drawingHistory ? drawing.future.length : editHistory.canRedo);
}

function recordEdit(assets, label, change) {
  editHistory.begin(assets.map(asset => asset.root), label);
  change();
  editHistory.commit();
  updateHistoryUI();
}

function travelHistory(direction) {
  if (!state.editing || state.busy || state.exporting || state.walk || transform.dragging) return;
  if (drawing?.travelHistory(direction)) return;
  const label = editHistory[direction]();
  if (label) {
    if (drawing?.active && drawing.future.length) drawing.reset();
    updateSceneBounds(); updateSelection(); syncTransformFields(true); renderList(); updateSceneUI();
    notify(`${label} ${direction === 'undo' ? 'undone' : 'redone'}.`, false, 1800);
  }
  updateHistoryUI();
}

function notify(message, error = false, duration = 5500) {
  $('status').textContent = message;
  $('status').classList.toggle('error', error);
  $('status').hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { $('status').hidden = true; }, duration);
}

function collectResources(root) {
  const record = { geometries: new Set(), materials: new Set(), textures: new Set(), assets: new Set() };
  root.traverse(object => {
    if (object.geometry) record.geometries.add(object.geometry);
    const materials = Array.isArray(object.material) ? object.material : [object.material];
    for (const material of materials) {
      if (!material) continue;
      record.materials.add(material);
      for (const value of Object.values(material)) if (value?.isTexture) record.textures.add(value);
    }
  });
  return record;
}

function disposeResources(record) {
  for (const geometry of record.geometries) geometry.dispose();
  for (const material of record.materials) material.dispose();
  for (const texture of record.textures) {
    texture.dispose();
    if (typeof texture.image?.close === 'function') texture.image.close();
  }
  resources.delete(record);
}

function addGLTF(gltf, filename, signature, isDemo, displayName) {
  const record = collectResources(gltf.scene);
  let prepared;
  try {
    prepared = prepareAssetRoots(gltf).map(({ root, metadata }) => {
      const meshes = [];
      root.traverse(object => {
        if (!object.isMesh) return;
        object.castShadow = true;
        object.receiveShadow = true;
        meshes.push(object);
      });
      if (!meshes.length) throw new Error('No mesh geometry was found in this GLB object.');
      return { root, metadata, meshes };
    });
  } catch (error) {
    disposeResources(record); throw error;
  }
  if (!isDemo && state.isDemo) clearScene(false);
  state.isDemo = isDemo;
  resources.add(record);
  return prepared.map(({ root, metadata, meshes }) => {
    const asset = {
      id: crypto.randomUUID(), root, meshes, metadata, record, signature, filename,
      name: displayName || metadata?.objectName || root.name || filename.replace(/\.glb$/i, ''),
      original: captureTransform(root),
    };
    root.name = asset.name;
    for (const mesh of meshes) mesh.userData.tourAssetId = asset.id;
    record.assets.add(asset);
    assetsByRoot.set(root, asset);
    state.assets.push(asset);
    assetGroup.add(root);
    root.updateWorldMatrix(true, true);
    return asset;
  });
}

function removeAsset(asset, update = true) {
  editHistory.forget(asset.root);
  detachAsset(asset);
  releaseAsset(asset);
  if (update) {
    state.removedObject = true;
    updateSceneBounds(); renderList(); updateSceneUI();
  }
}

function detachAsset(asset) {
  if (state.selected === asset) selectAsset(null);
  assetGroup.remove(asset.root);
  state.assets = state.assets.filter(item => item !== asset);
}

function releaseAsset(asset) {
  asset.record.assets.delete(asset);
  if (!asset.record.assets.size) disposeResources(asset.record);
}

function addCreatedAssets(roots, { nameForRoot, filename, pivotMode, label, source }) {
  const assets = roots.map(root => {
    const name = nameForRoot();
    root.name = name;
    // A clone shares mesh data and textures. Release them only after the last copy.
    const record = source?.record ?? collectResources(root);
    const asset = { id: crypto.randomUUID(), root, meshes: [], record, name, filename, signature: `created:${root.uuid}`, metadata: { ...source?.metadata, pivotMode, objectName: name }, original: captureTransform(root) };
    root.traverse(mesh => {
      if (!mesh.isMesh) return;
      mesh.userData.tourAssetId = asset.id;
      mesh.castShadow = mesh.receiveShadow = true;
      asset.meshes.push(mesh);
    });
    record.assets.add(asset); resources.add(record); assetsByRoot.set(root, asset);
    state.assets.push(asset); assetGroup.add(root);
    return asset;
  });
  state.isDemo = false;
  editHistory.recordAddition(roots, label, {
    add: root => {
      const asset = assetsByRoot.get(root); state.assets.push(asset); assetGroup.add(root);
      if (roots.length === 1 && !drawing.active) selectAsset(asset);
    },
    remove: root => detachAsset(assetsByRoot.get(root)),
    dispose: root => { const asset = assetsByRoot.get(root); if (!state.assets.includes(asset)) releaseAsset(asset); },
  });
  updateSceneBounds(); renderList(); updateSceneUI();
  return assets;
}

function addConstruction(roots, kind) {
  return addCreatedAssets(roots, {
    nameForRoot: () => {
      let name;
      do { name = `${kind === 'wall' ? 'Wall' : 'Floor'} ${++constructionCounts[kind]}`; } while (state.assets.some(asset => asset.name === name));
      return name;
    },
    filename: 'Drawn in viewer', pivotMode: 'DRAWN', label: kind === 'wall' ? 'Draw walls' : 'Draw floor',
  });
}

function duplicateSelected() {
  const source = state.selected;
  if (!source || !state.editing || state.fullscreen || drawing.active || $('duplicate-object').disabled) return;
  const root = cloneObject(source.root);
  root.visible = true;
  root.position.x += 0.3;
  root.position.z += 0.3;
  const base = source.name.replace(/ \(\d+\)$/, '');
  $('search').value = '';
  const [copy] = addCreatedAssets([root], {
    source, filename: source.filename, pivotMode: source.metadata?.pivotMode,
    nameForRoot: () => furnitureName(base, state.assets), label: 'Duplicate object',
  });
  selectAsset(copy);
  setTransformMode('translate');
}

function openCatalogue() {
  if (state.busy || state.exporting || transform.dragging) return;
  if (drawing.hasDraft) return notify('Create or cancel the outline before adding furniture.');
  drawing.setMode(null); leaveWalk(); setSidebar(false);
  $('display-panel').hidden = true;
  $('settings-button').setAttribute('aria-expanded', 'false');
  catalogue.open();
}

async function addFurniture(item) {
  if (state.busy || state.exporting || transform.dragging) throw new Error('Finish the current action first.');
  const generation = state.generation;
  const anchor = furnitureAnchor(THREE, state.assets, { preferred: orbit.target, selected: state.selected, elevation: drawing.settings.elevation });
  let pendingResources;
  setBusy(true, `Adding ${item.name.toLocaleLowerCase()}`);
  try {
    const response = await fetch(new URL(`demo/${encodeURIComponent(item.file)}`, import.meta.url), { signal: AbortSignal.timeout(15000) });
    if (!response.ok) throw new Error('The model could not be loaded. Please try again.');
    const gltf = await loader.parseAsync(await response.arrayBuffer(), '');
    pendingResources = collectResources(gltf.scene);
    if (generation !== state.generation) throw new Error('The scene changed before the model finished loading.');
    const root = prepareFurniture(THREE, gltf, item, anchor);
    const [asset] = addCreatedAssets([root], {
      nameForRoot: () => furnitureName(item.name, state.assets), filename: 'Furniture catalogue', pivotMode: 'FURNITURE', label: 'Add furniture',
    });
    pendingResources = null; // The asset now owns these GPU resources.
    $('search').value = '';
    selectAsset(asset); setTransformMode('translate'); frameScene();
    notify(`${asset.name} added. Drag the Move handles to position it; use Scale or Rotate to adjust it.`, false, 5000);
  } catch (error) {
    if (pendingResources) disposeResources(pendingResources);
    throw error;
  } finally { setBusy(false); }
}

function clearScene(cancelLoading = true) {
  drawing?.setMode(null);
  editHistory.clear();
  if (cancelLoading) state.generation++;
  leaveWalk();
  selectAsset(null);
  for (const asset of [...state.assets]) removeAsset(asset, false);
  state.isDemo = false;
  state.sceneId = null;
  state.removedObject = false;
  constructionCounts.wall = constructionCounts.floor = 0;
  updateSceneBounds();
  renderList();
  updateSceneUI();
}

function updateSceneUI() {
  updateHistoryUI();
  $('save-scene').disabled = $('open-screenshot').disabled = !state.assets.length || state.busy || state.exporting;
  $('asset-count').textContent = state.assets.length;
  const sceneTitle = builtInScenes[state.sceneId]?.title;
  $('scene-title').textContent = sceneTitle ?? 'My apartment';
  $('scene-badge').textContent = sceneTitle?.toUpperCase() ?? `${state.assets.length} OBJECT${state.assets.length === 1 ? '' : 'S'} · YOUR APARTMENT`;
  $('scene-description').textContent = sceneTitle ? 'A space to explore. Bring your own next.' : 'Separate models. One complete space.';
  for (const button of sceneButtons) {
    const active = (sceneLoad?.id ?? state.sceneId) === button.dataset.tourScene;
    button.setAttribute('aria-pressed', String(active));
    button.disabled = (state.busy && (!sceneLoad || active)) || state.exporting || Boolean(transform?.dragging);
  }
  $('empty-state').hidden = state.assets.length > 0 || state.busy || drawing?.active;
  $('new-scene').disabled = $('build-button').disabled = state.busy || state.exporting || Boolean(transform?.dragging);
  $('sidebar-catalogue').disabled = $('furniture-button').disabled = state.busy || state.exporting || Boolean(transform?.dragging);
  $('restore-all').disabled = !state.assets.length;
  $('clear-scene').disabled = state.busy || !state.assets.length;
  $('fit-scene').disabled = !state.assets.length && !drawing?.active;
  $('top-view').disabled = !state.assets.length && !drawing?.active;
  $('walk-mode').disabled = $('enter-fullscreen').disabled = !state.assets.length;
}

function renderList() {
  const filter = $('search').value.trim().toLocaleLowerCase();
  const list = $('object-list');
  list.replaceChildren();
  const matches = state.assets.filter(asset => asset.name.toLocaleLowerCase().includes(filter));
  for (const asset of matches) {
    const item = document.createElement('li');
    item.className = 'object-row';
    item.classList.toggle('selected', asset === state.selected);
    item.classList.toggle('is-hidden', !asset.root.visible);
    const select = document.createElement('button');
    select.type = 'button';
    select.disabled = !state.editing;
    select.className = 'object-select';
    select.setAttribute('aria-pressed', String(asset === state.selected));
    const icon = document.createElement('span');
    icon.className = 'object-icon';
    icon.innerHTML = cubeIcon;
    const text = document.createElement('span');
    text.className = 'object-name';
    text.textContent = asset.name;
    select.append(icon, text);
    select.addEventListener('click', () => selectAsset(asset));
    const visibility = document.createElement('button');
    visibility.type = 'button';
    visibility.hidden = !state.editing;
    visibility.className = 'visibility-button';
    visibility.innerHTML = asset.root.visible ? eyeIcon : hiddenIcon;
    visibility.setAttribute('aria-label', `${asset.root.visible ? 'Hide' : 'Show'} ${asset.name}`);
    visibility.addEventListener('click', () => {
      recordEdit([asset], asset.root.visible ? 'Hide object' : 'Show object', () => {
        asset.root.visible = !asset.root.visible;
      });
      if (state.selected === asset) updateSelection();
      renderList();
      updateSceneBounds();
    });
    item.append(select, visibility);
    list.append(item);
  }
  if (!matches.length) {
    const empty = document.createElement('li');
    empty.className = 'object-empty';
    empty.textContent = state.assets.length ? 'No objects match your search.' : 'Drawn and imported objects will appear here.';
    list.append(empty);
  }
}

function selectAsset(asset) {
  if (asset && (!state.editing || state.fullscreen)) return;
  if (asset && drawing?.active) {
    if (drawing.hasDraft) return notify('Create or cancel the outline before selecting an object.');
    drawing.setMode(null);
  }
  state.selected = asset;
  $('inspector').hidden = !asset;
  if (asset) {
    $('selected-name').textContent = asset.name;
    $('selected-source').textContent = asset.filename;
    $('pivot-description').textContent = asset.metadata?.pivotMode === 'FURNITURE' ? 'Furniture pivot · Y-up coordinates' : asset.metadata?.pivotMode === 'DRAWN' ? 'Drawn object pivot · Y-up coordinates' : asset.metadata?.pivotMode ?
      (asset.metadata.pivotMode === 'OBJECT' ? 'Original Blender pivot · Y-up coordinates' : 'Geometry-center pivot · Y-up coordinates') : 'Pivot stored in the GLB';
    if (matchMedia('(max-width: 800px)').matches) setSidebar(false);
  }
  updateSelection();
  renderList();
}

function updateSelection() {
  uniformScaleDrag = null;
  transform?.detach();
  const asset = state.selected;
  const available = !state.fullscreen && !state.walk && !drawing?.active;
  $('inspector').hidden = !asset || !available;
  selectionBox.visible = pivot.visible = Boolean(asset?.root.visible) && available;
  if (!asset || !available) return;
  selectionBox.setFromObject(asset.root);
  syncTransformFields();
  if (asset.root.visible) {
    transform.setMode(state.transform);
    transform.attach(asset.root);
  }
}

function syncTransformFields(force = false) {
  const asset = state.selected;
  const mode = transformModes[state.transform];
  $('snap-option').hidden = state.transform !== 'rotate';
  $('transform-label').textContent = mode.label;
  $('transform-help').textContent = mode.help;
  for (const axis of ['x', 'y', 'z']) {
    const input = $(`transform-${axis}`);
    input.step = state.transform === 'rotate' && $('rotation-snap').checked ? '10' : mode.step;
    input.setAttribute('aria-label', `${mode.property === 'position' ? 'Position' : mode.property === 'scale' ? 'Scale' : 'Rotation'} ${axis.toUpperCase()}${state.transform === 'rotate' ? ' in degrees' : ''}`);
    if (state.transform === 'scale') input.min = '0.01'; else input.removeAttribute('min');
    input.disabled = !asset?.root.visible || state.walk;
    if (!asset || (!force && document.activeElement === input)) continue;
    const value = asset.root[mode.property][axis];
    input.value = Number((state.transform === 'rotate' ? THREE.MathUtils.radToDeg(value) : value).toFixed(3));
  }
}

function setTransformMode(mode) {
  if (!transformModes[mode] || transform.dragging) return;
  if (state.walk) leaveWalk();
  state.transform = mode;
  document.querySelectorAll('[data-transform]').forEach(button => {
    const active = button.dataset.transform === mode;
    button.classList.toggle('active', active);
    button.setAttribute('aria-pressed', String(active));
  });
  updateSelection();
  syncTransformFields(true);
}

function editTransformValue(axis, input) {
  if (!state.editing || !state.selected || state.walk || !state.selected.root.visible) return;
  const value = Number(input.value);
  if (!input.value.trim() || !Number.isFinite(value) || (state.transform === 'scale' && value < 0.01)) {
    notify(state.transform === 'scale' ? 'Enter a scale of 0.01 or more.' : 'Enter a valid number.', true);
    syncTransformFields(true);
    return;
  }
  const mode = transformModes[state.transform];
  recordEdit([state.selected], { translate: 'Move', scale: 'Scale', rotate: 'Rotate' }[state.transform], () => {
    state.selected.root[mode.property][axis] = state.transform === 'rotate' ? THREE.MathUtils.degToRad(value) : value;
    state.selected.root.updateMatrix();
  });
  updateSceneBounds(); updateSelection(); syncTransformFields(true);
}

function updateSceneBounds() {
  bounds = new THREE.Box3();
  for (const asset of state.assets) if (asset.root.visible) bounds.expandByObject(asset.root, true);
  const valid = !bounds.isEmpty();
  const hasTerrain = state.assets.some(asset => asset.root.visible && asset.metadata?.exteriorGround);
  ground.visible = valid && !hasTerrain && $('show-floor').checked;
  grid.visible = valid && $('show-grid').checked && !drawing?.active;
  const landscaped = state.assets.some(asset => asset.root.visible && asset.metadata?.garden);
  gardenCamera = state.assets.some(asset => asset.signature === 'default:garden');
  orbit.cursor.copy(gardenCenter);
  orbit.maxTargetRadius = gardenCamera ? 3.5 : Infinity;
  const fov = $('fov');
  fov.max = gardenCamera ? 75 : 150;
  if (camera.fov > Number(fov.max)) {
    fov.value = fov.max;
    fov.dispatchEvent(new Event('input'));
  }
  $('fit-scene').title = gardenCamera ? 'Fit the house and patio' : 'Fit the entire scene';
  const lighting = graphics?.lighting;
  const lampLevel = landscaped ? lighting?.lamps ?? 0 : 0;
  for (const { light, power } of eveningLights) {
    light.visible = lampLevel > 0;
    light.intensity = power * lampLevel;
  }
  if (!valid) {
    orbit.minDistance = 0.05; orbit.maxDistance = 200;
    camera.near = 0.01; camera.far = 300; camera.updateProjectionMatrix();
    return;
  }
  const size = bounds.getSize(new THREE.Vector3());
  const center = bounds.getCenter(new THREE.Vector3());
  const span = Math.max(size.x, size.z, 1);
  ground.scale.set(span * 4, span * 4, 1);
  ground.position.set(center.x, bounds.min.y - Math.max(0.015, span * 0.002), center.z);
  grid.position.copy(ground.position);
  grid.position.y += 0.004;
  grid.scale.setScalar(Math.max(1, Math.ceil(span / 10)));
  if (lighting) {
    if (landscaped) shadow.target.position.set(1, 0, 2);
    else shadow.target.position.copy(center);
    shadow.position.copy(shadow.target.position).addScaledVector(lighting.direction, span * 1.5 + size.y);
  } else if (landscaped) {
    shadow.position.set(16, 18, 7);
    shadow.target.position.set(1, 0, 2);
  } else {
    shadow.position.set(center.x + span * 0.3, bounds.max.y + span * 1.2, center.z + span * 0.5);
    shadow.target.position.copy(center);
  }
  const extent = landscaped ? 19 : span * 0.8;
  Object.assign(shadow.shadow.camera, { left: -extent, right: extent, top: extent, bottom: -extent, near: 0.1, far: span * 5 + 20 });
  shadow.color.setHex(lighting?.sunColor ?? (landscaped ? 0xffe6c1 : 0xfff4df));
  shadow.shadow.camera.updateProjectionMatrix();
  camera.far = Math.max(200, span * 30);
  camera.near = Math.min(0.05, span / 1000);
  camera.updateProjectionMatrix();
  orbit.maxDistance = gardenCamera ? 16 : Math.max(span * 12, drawing?.active ? 200 : 0);
  orbit.minDistance = drawing?.active ? 0.05 : gardenCamera ? 0.2 : Math.max(0.05, span / 100);
}

function frameScene(top = false, opening = false) {
  if (!opening && !gardenCamera) {
    frameBounds(bounds, top);
    return;
  }
  const house = new THREE.Box3();
  const terrace = new THREE.Box3();
  for (const asset of state.assets) {
    if (!asset.root.visible) continue;
    const { exteriorGround, garden, gardenFrame } = asset.metadata || {};
    if (gardenFrame) terrace.expandByObject(asset.root);
    else if (!garden && !exteriorGround) house.expandByObject(asset.root);
  }
  if (house.isEmpty() && !terrace.isEmpty()) house.copy(terrace);
  // The opening view leaves the lower part of the terrace near the edge.
  // Fit scene and Top view also include the full patio within the camera limit.
  if (opening && !terrace.isEmpty()) terrace.max.z = Math.min(terrace.max.z, terrace.min.z + 1.4);
  frameBounds(house, top, terrace.isEmpty() ? null : terrace);
}

function frameBounds(box, top = false, terraceBounds = null) {
  if (!box || box.isEmpty()) box = new THREE.Box3(new THREE.Vector3(-6, 0, -5), new THREE.Vector3(6, 0, 5));
  leaveWalk();
  // Read the current viewport so Fit also works immediately after a resize.
  const rect = $('canvas-container').getBoundingClientRect();
  camera.aspect = rect.width / Math.max(1, rect.height);
  camera.updateProjectionMatrix();
  const frameBoxes = terraceBounds ? [box, terraceBounds] : [box];
  const center = (terraceBounds ? box.clone().union(terraceBounds) : box).getCenter(new THREE.Vector3());
  const halfFov = THREE.MathUtils.degToRad(camera.fov / 2);
  let direction = new THREE.Vector3(0.82, 0.92, 1.1);
  if (top) direction.set(0, 1, 0.0001);
  else if (terraceBounds) direction.set(-0.51, 0.66, 1.30);
  else if (state.sceneId === 'flat-11') direction.set(-0.50, 1.28, 0.88);
  direction.normalize();
  const right = new THREE.Vector3().crossVectors(camera.up, direction).normalize();
  const up = new THREE.Vector3().crossVectors(direction, right).normalize();
  // Frame the plan in the usable canvas beside/above the drawing panel.
  let left = 24, rightInset = 24, topInset = 65, bottom = 65;
  if (drawing?.active) {
    const panel = $('build-panel').getBoundingClientRect();
    if (matchMedia('(max-width: 800px)').matches) bottom = rect.bottom - panel.top + 16;
    else left = panel.right - rect.left + 24;
  }
  const usableWidth = Math.max(rect.width * 0.25, rect.width - left - rightInset);
  const usableHeight = Math.max(rect.height * 0.2, rect.height - topInset - bottom);
  const widthRatio = drawing?.active ? usableWidth / rect.width : 1;
  const heightRatio = drawing?.active ? usableHeight / rect.height : 1;
  let distance = 0;
  // Fit every corner in camera space, including perspective depth. A width-only
  // fit can clip the front corners of a box when viewed at an angle.
  for (const frame of frameBoxes) {
    for (const x of [frame.min.x, frame.max.x]) for (const y of [frame.min.y, frame.max.y]) for (const z of [frame.min.z, frame.max.z]) {
      const corner = new THREE.Vector3(x, y, z).sub(center);
      const projected = Math.max(Math.abs(corner.dot(up)) / heightRatio, Math.abs(corner.dot(right)) / camera.aspect / widthRatio);
      distance = Math.max(distance, corner.dot(direction) + projected / Math.tan(halfFov));
    }
  }
  distance = THREE.MathUtils.clamp(distance * (terraceBounds ? 1.05 : 1.16), 0.2, orbit.maxDistance);
  const damping = orbit.enableDamping;
  orbit.enableDamping = false;
  orbit.update(); // Clear residual drag motion before positioning the camera.
  if (drawing?.active) {
    const offsetX = (left + usableWidth / 2) / rect.width * 2 - 1;
    const offsetY = 1 - (topInset + usableHeight / 2) / rect.height * 2;
    center.addScaledVector(right, -offsetX * distance * Math.tan(halfFov) * camera.aspect);
    center.addScaledVector(up, -offsetY * distance * Math.tan(halfFov));
  }
  orbit.target.copy(center);
  camera.position.copy(center).addScaledVector(direction, distance);
  camera.lookAt(center);
  orbit.update();
  orbit.enableDamping = damping;
}

function setBusy(value, label = 'Loading models') {
  state.busy = value;
  $('import-progress').hidden = !value;
  $('progress-label').textContent = label;
  for (const id of ['import-button', 'choose-files', 'choose-folder', 'load-demo', 'empty-import', 'empty-demo']) $(id).disabled = value;
  updateSceneUI();
}

async function importFiles(input) {
  if (!state.editing || state.fullscreen || state.busy || state.exporting) return;
  const files = [...input].filter(file => /\.glb$/i.test(file.name));
  if (!files.length) return notify('Choose one or more .glb files. Textures should be embedded in each GLB.', true);
  drawing.setMode(null);
  const generation = ++state.generation;
  setBusy(true);
  const errors = [];
  let loaded = 0, skipped = 0, legacy = 0;
  for (let i = 0; i < files.length && generation === state.generation; i++) {
    const file = files[i];
    $('progress-label').textContent = `Loading ${i + 1} of ${files.length}: ${file.name}`;
    $('load-progress').value = i / files.length;
    const signature = `${file.webkitRelativePath || file.name}:${file.size}:${file.lastModified}`;
    if (state.assets.some(asset => asset.signature === signature)) { skipped++; continue; }
    try {
      const gltf = await loader.parseAsync(await file.arrayBuffer(), '');
      if (generation !== state.generation) { disposeResources(collectResources(gltf.scene)); break; }
      const assets = addGLTF(gltf, file.name, signature, false);
      loaded += assets.length;
      legacy += assets.filter(asset => !asset.metadata).length;
      renderList();
      updateSceneUI();
    } catch (error) {
      console.error('GLB import failed:', file.name, error);
      errors.push(`${file.name}: ${error.message || 'Could not load this model.'}`);
    }
    await new Promise(resolve => requestAnimationFrame(resolve));
  }
  setBusy(false);
  $('file-input').value = '';
  $('folder-input').value = '';
  updateSceneBounds();
  if (loaded) frameBounds(bounds);
  const notices = $('import-errors');
  notices.hidden = !errors.length && !legacy;
  notices.textContent = [
    ...errors.slice(0, 4),
    ...(errors.length > 4 ? [`${errors.length - 4} more files failed to load.`] : []),
    ...(legacy ? [`${legacy} file(s) have no Batch GLB placement metadata. Their existing GLB transforms were kept. Older centered exports need to be re-exported to recover the original layout.`] : []),
  ].join('\n');
  notify(`${loaded} model${loaded === 1 ? '' : 's'} imported${skipped ? ` · ${skipped} already loaded` : ''}${errors.length ? ` · ${errors.length} failed` : ''}`, Boolean(errors.length));
}

async function loadBuiltInScene(id) {
  if ((state.busy && !sceneLoad) || state.exporting || sceneLoad?.id === id) return;
  sceneLoad?.controller.abort();
  const controller = new AbortController();
  const { signal } = controller;
  sceneLoad = { id, controller };
  const { title, file, garden: gardenFile, lighting } = builtInScenes[id];
  const generation = ++state.generation;
  setBusy(true, `Opening ${title}`);
  $('loading-state').querySelector('p').textContent = `Opening ${title}…`;
  $('loading-state').hidden = false;
  $('display-panel').hidden = true;
  $('settings-button').setAttribute('aria-expanded', 'false');
  const errors = [];
  let loaded = false;
  try {
    $('load-progress').removeAttribute('value');
    const results = await Promise.allSettled((gardenFile ? [file, gardenFile] : [file]).map(
      async filename => {
        const url = new URL(filename, import.meta.url);
        const response = await fetch(url, { signal });
        if (!response.ok) throw new Error(`Could not load ${filename} (HTTP ${response.status}).`);
        const bytes = await response.arrayBuffer();
        signal.throwIfAborted();
        return loader.parseAsync(bytes, new URL('.', url).href);
      },
    ));
    const [house, garden] = results;
    if (generation !== state.generation) {
      for (const result of results) {
        if (result.status === 'fulfilled') disposeResources(collectResources(result.value.scene));
      }
      return;
    }
    if (house.status === 'rejected') {
      if (garden?.status === 'fulfilled') disposeResources(collectResources(garden.value.scene));
      throw house.reason;
    }
    clearScene(false);
    $('search').value = '';
    const houseAssets = addGLTF(house.value, file, `default:${id}`, true);
    state.sceneId = id;
    if (garden) {
      try {
        if (garden.status === 'rejected') throw garden.reason;
        addGLTF(garden.value, gardenFile, 'default:garden', true);
        for (const asset of houseAssets) {
          if (asset.metadata?.exteriorGround) removeAsset(asset, false);
        }
      } catch (error) {
        console.error('Default garden failed to load:', error);
        errors.push('The house loaded, but the garden could not be opened.');
      }
    }
    await graphics.applyLightingPreset(lighting, signal);
    if (signal.aborted) return;
    loaded = true;
    $('load-progress').value = 1;
  } catch (error) { errors.push(error.message); }
  // A superseded parser can finish after the next scene has started.
  if (signal.aborted) return;
  sceneLoad = null;
  setBusy(false);
  $('loading-state').hidden = true;
  renderList();
  updateSceneBounds();
  updateSceneUI();
  if (loaded) frameScene(false, true);
  $('import-errors').hidden = !errors.length;
  $('import-errors').textContent = errors.join('\n');
  if (errors.length) notify(errors[0], true, 9000);
}

function shouldConfirmSceneChange() {
  return drawing.hasDraft || (state.assets.length > 0 &&
    (!state.isDemo || state.removedObject || editHistory.canUndo));
}

function requestBuiltInScene(id) {
  if ((state.busy && !sceneLoad) || state.exporting || transform.dragging) return;
  if (!sceneLoad && shouldConfirmSceneChange()) {
    pendingSceneId = id;
    $('switch-scene-dialog').showModal();
    return;
  }
  void loadBuiltInScene(id);
}

function downloadFile(blob, filename) {
  const url = URL.createObjectURL(blob);
  downloadURLs.add(url);
  const link = document.createElement('a');
  link.href = url; link.download = filename;
  document.body.append(link); link.click(); link.remove();
  setTimeout(() => { URL.revokeObjectURL(url); downloadURLs.delete(url); }, 60000);
}

function updateExportSummary() {
  const includeHidden = $('export-hidden').checked;
  const count = state.assets.filter(asset => includeHidden || asset.root.visible).length;
  $('export-summary').textContent = `${count} object${count === 1 ? '' : 's'} · Current positions, rotations and scales`;
  $('export-confirm').disabled = state.exporting || !count;
}

function openExportDialog() {
  if (!state.assets.length || state.busy || state.exporting || transform.dragging) return;
  if (drawing.hasDraft) return notify('Create or cancel the current outline before saving the scene.');
  leaveWalk();
  $('export-status').hidden = true;
  updateExportSummary();
  $('export-dialog').showModal();
}

async function saveSceneGLB() {
  if (state.busy || state.exporting || !state.assets.length) return;
  state.exporting = true;
  $('export-confirm').textContent = 'Saving…';
  for (const id of ['export-filename', 'export-hidden', 'close-export', 'cancel-export']) $(id).disabled = true;
  $('export-status').textContent = 'Packing objects and textures into one GLB…';
  $('export-status').classList.remove('error');
  $('export-status').hidden = false;
  $('export-dialog').setAttribute('aria-busy', 'true');
  updateSceneUI(); updateExportSummary();
  try {
    const snapshot = createExportGroup(assetGroup, state.assets, { includeHidden: $('export-hidden').checked });
    // Matrices preserve the existing hierarchy; onlyVisible:false keeps objects
    // the user explicitly included, even when hidden in the viewport.
    const buffer = await new GLTFExporter().parseAsync(snapshot, { binary: true, onlyVisible: false });
    if (!(buffer instanceof ArrayBuffer)) throw new Error('The exporter did not produce a GLB file.');
    const filename = sceneFilename($('export-filename').value);
    $('export-filename').value = filename;
    downloadFile(new Blob([buffer], { type: 'model/gltf-binary' }), filename);
    $('export-dialog').close();
    const count = snapshot.children.length;
    notify(`GLB download started · ${count} object${count === 1 ? '' : 's'} saved. Open it in Blender with File → Import → glTF 2.0.`, false, 8500);
  } catch (error) {
    console.error('Scene export failed:', error);
    $('export-status').textContent = `Could not save the scene: ${error.message || 'Try again.'}`;
    $('export-status').classList.add('error');
  } finally {
    state.exporting = false;
    $('export-confirm').textContent = 'Save GLB';
    for (const id of ['export-filename', 'export-hidden', 'close-export', 'cancel-export']) $(id).disabled = false;
    $('export-dialog').setAttribute('aria-busy', 'false');
    updateSceneUI(); updateExportSummary();
  }
}

const screenshotPixelLimit = 4096 * 2160;

function screenshotLimits() {
  const gl = renderer.getContext();
  const [width, height] = gl.getParameter(gl.MAX_VIEWPORT_DIMS);
  const limit = Math.min(4096, renderer.capabilities.maxTextureSize, gl.getParameter(gl.MAX_RENDERBUFFER_SIZE));
  return { width: Math.min(limit, width), height: Math.min(limit, height) };
}

function openScreenshotDialog() {
  if ($('open-screenshot').disabled || transform.dragging) return;
  if (state.walk) leaveWalk();
  const limits = screenshotLimits();
  const canvas = renderer.domElement;
  const scale = Math.min(1, limits.width / canvas.width, limits.height / canvas.height,
    Math.sqrt(screenshotPixelLimit / (canvas.width * canvas.height)));
  $('screenshot-width').max = limits.width;
  $('screenshot-height').max = limits.height;
  $('screenshot-width').value = Math.max(1, Math.floor(canvas.width * scale));
  $('screenshot-height').value = Math.max(1, Math.floor(canvas.height * scale));
  $('screenshot-status').hidden = true;
  $('screenshot-dialog').showModal();
}

function renderScreenshot(width, height) {
  const size = renderer.getSize(new THREE.Vector2());
  const pixelRatio = renderer.getPixelRatio();
  const { aspect, fov } = camera;
  const helpers = [grid, selectionBox, pivot, transform.getHelper(), drawing.grid, drawing.preview, ...graphics.lightHelpers];
  const visibility = helpers.map(helper => helper.visible);
  const image = document.createElement('canvas');
  image.width = width;
  image.height = height;
  const context = image.getContext('2d', { alpha: false });
  if (!context) throw new Error('The browser could not create an image at that size.');
  const styles = getComputedStyle($('viewport'));
  const background = context.createLinearGradient(0, 0, 0, height);
  background.addColorStop(0, styles.getPropertyValue('--viewport-top-color').trim());
  background.addColorStop(1, styles.getPropertyValue('--viewport-bottom-color').trim());
  context.fillStyle = background;
  context.fillRect(0, 0, width, height);

  try {
    for (const helper of helpers) helper.visible = false;
    renderer.setDrawingBufferSize(width, height, 1);
    const gl = renderer.getContext();
    if (gl.drawingBufferWidth !== width || gl.drawingBufferHeight !== height) {
      throw new Error('The graphics device could not render at that size.');
    }
    camera.aspect = width / height;
    // Crop a wider image vertically, or a narrower image horizontally.
    camera.fov = THREE.MathUtils.radToDeg(2 * Math.atan(
      Math.tan(THREE.MathUtils.degToRad(fov) / 2) * Math.min(1, aspect / camera.aspect),
    ));
    camera.updateProjectionMatrix();
    graphics.resize(width, height);
    graphics.render();
    if (gl.isContextLost()) throw new Error('The graphics connection was lost.');
    context.drawImage(renderer.domElement, 0, 0);
  } finally {
    helpers.forEach((helper, index) => { helper.visible = visibility[index]; });
    camera.aspect = aspect;
    camera.fov = fov;
    camera.updateProjectionMatrix();
    renderer.setDrawingBufferSize(size.x, size.y, pixelRatio);
    graphics.resize(size.x, size.y);
  }
  return image;
}

async function saveScreenshot(event) {
  event.preventDefault();
  const download = $('download-screenshot');
  if (download.disabled) return;
  const width = $('screenshot-width').valueAsNumber;
  const height = $('screenshot-height').valueAsNumber;
  const type = $('screenshot-format').value;
  const status = $('screenshot-status');
  status.hidden = false;
  status.classList.remove('error');
  if (width * height > screenshotPixelLimit) {
    status.textContent = 'Choose a resolution with up to 8,847,360 pixels.';
    status.classList.add('error');
    return;
  }

  download.disabled = $('cancel-screenshot').disabled = true;
  status.textContent = 'Rendering image…';
  try {
    const image = renderScreenshot(width, height);
    const file = await new Promise(resolve => image.toBlob(resolve, type, 0.95));
    if (!file || file.type !== type) throw new Error('The browser could not encode the selected format.');
    downloadFile(file, `apartment-view-${width}x${height}.${type === 'image/jpeg' ? 'jpg' : 'png'}`);
    $('screenshot-dialog').close();
    notify('Screenshot download started.');
  } catch (error) {
    status.textContent = `Could not export the screenshot. ${error.message}`;
    status.classList.add('error');
  } finally {
    download.disabled = $('cancel-screenshot').disabled = false;
  }
}

function visibleMeshes() {
  return state.assets.flatMap(asset => asset.meshes.filter(mesh => {
    for (let parent = mesh; parent; parent = parent.parent) if (!parent.visible) return false;
    return true;
  }));
}

function setSidebar(open) {
  const sidebar = $('sidebar');
  const toggle = $('sidebar-toggle');
  const restoreFocus = !open && sidebar.contains(document.activeElement);
  sidebar.hidden = !open;
  toggle.setAttribute('aria-expanded', String(open));
  if (restoreFocus) toggle.focus();
}

function updateOrbitHint() {
  if (state.walk) return;
  const hint = drawing?.active
    ? 'Click to draw · Right-drag to pan · Scroll to zoom'
    : 'Drag to orbit · Scroll to zoom' + (state.editing ? ' · Click to select' : '');
  $('navigation-hint').textContent = hint;
  $('canvas-container').setAttribute('aria-label', `3D view. ${hint.replaceAll(' · ', '. ')}.`);
}

function toggleEditMode() {
  if ($('edit-mode').disabled) return;
  if (drawing.hasDraft) return notify('Create or cancel the outline before returning to view mode.');
  state.editing = !state.editing;
  $('edit-mode').textContent = state.editing ? 'Back to view mode' : 'Enable edit mode';
  for (const control of document.querySelectorAll('[data-edit-only]')) control.hidden = !state.editing;
  $('empty-description').textContent = state.editing
    ? 'Draw walls and floors, or bring in your GLB models.'
    : 'Enable edit mode to draw walls and floors or import GLB models.';
  if (!state.editing) {
    drawing.setMode(null);
    selectAsset(null);
    $('drop-overlay').hidden = true;
  } else {
    renderList();
  }
  updateOrbitHint();
  updateSceneUI();
}

function leaveWalk() {
  if (walk?.isLocked) walk.unlock();
  state.walk = false;
  state.dragLook = false;
  keys.clear();
  $('walk-overlay').hidden = true;
  $('crosshair').hidden = true;
  $('orbit-mode').classList.add('active');
  $('walk-mode').classList.remove('active');
  $('orbit-mode').setAttribute('aria-pressed', 'true');
  $('walk-mode').setAttribute('aria-pressed', 'false');
  updateOrbitHint();
  if (orbit) orbit.enabled = true;
  if (selectionBox) updateSelection();
  updateHistoryUI();
}

function beginWalk() {
  if (!state.assets.length || !bounds || bounds.isEmpty()) return;
  if (drawing.hasDraft) return notify('Create or cancel the current outline before walking.');
  drawing.setMode(null);
  if (!('requestPointerLock' in renderer.domElement) || matchMedia('(pointer: coarse)').matches) {
    return notify('Use Orbit on touch devices. Walk mode needs a desktop mouse and keyboard.');
  }
  const landscaped = state.assets.some(asset => asset.root.visible && asset.metadata?.garden);
  const walkBounds = new THREE.Box3();
  if (landscaped) {
    for (const asset of state.assets) {
      if (asset.root.visible && !asset.metadata?.garden && !asset.metadata?.exteriorGround) {
        walkBounds.expandByObject(asset.root);
      }
    }
  }
  const startBounds = walkBounds.isEmpty() ? bounds : walkBounds;
  const center = startBounds.getCenter(new THREE.Vector3());
  const size = startBounds.getSize(new THREE.Vector3());
  camera.position.set(center.x, startBounds.min.y + 1.65, landscaped ? startBounds.max.z + 2.15 : center.z + size.z * 0.32);
  camera.lookAt(center.x, camera.position.y, center.z - size.z * 0.2);
  orbit.enabled = false;
  state.walk = true;
  updateHistoryUI();
  state.dragLook = false;
  transform.detach();
  $('inspector').hidden = true;
  selectionBox.visible = pivot.visible = false;
  $('walk-overlay').hidden = true;
  $('orbit-mode').classList.remove('active');
  $('walk-mode').classList.add('active');
  $('orbit-mode').setAttribute('aria-pressed', 'false');
  $('walk-mode').setAttribute('aria-pressed', 'true');
  $('navigation-hint').textContent = 'WASD to move · Shift to speed up · Esc to exit';
  try {
    const request = renderer.domElement.requestPointerLock();
    request?.catch(enableDragLook);
  } catch { enableDragLook(); }
}

function enableDragLook() {
  if (!state.walk || state.dragLook) return;
  state.dragLook = true;
  $('crosshair').hidden = true;
  $('navigation-hint').textContent = 'Drag to look · WASD to move · Esc to exit';
  notify('Mouse capture is unavailable here. Drag to look around; use WASD to walk.');
}

function stepWalk(delta) {
  if (!state.walk) return;
  const forward = camera.getWorldDirection(new THREE.Vector3());
  forward.y = 0;
  forward.normalize();
  const right = new THREE.Vector3().crossVectors(forward, camera.up).normalize();
  const direction = new THREE.Vector3();
  if (keys.has('KeyW') || keys.has('ArrowUp')) direction.add(forward);
  if (keys.has('KeyS') || keys.has('ArrowDown')) direction.sub(forward);
  if (keys.has('KeyD') || keys.has('ArrowRight')) direction.add(right);
  if (keys.has('KeyA') || keys.has('ArrowLeft')) direction.sub(right);
  if (!direction.lengthSq()) return;
  direction.normalize();
  const distance = delta * (keys.has('ShiftLeft') || keys.has('ShiftRight') ? 4 : 1.8);
  if (gardenCamera && Math.hypot(
    camera.position.x + direction.x * distance - gardenCenter.x,
    camera.position.z + direction.z * distance - gardenCenter.z,
  ) > gardenWalkRadius) return;
  raycaster.set(camera.position, direction);
  raycaster.far = distance + 0.25;
  if (!raycaster.intersectObjects(visibleMeshes(), false).length) camera.position.addScaledVector(direction, distance);
  raycaster.far = Infinity;
}

function showFullscreen(active) {
  state.fullscreen = active;
  $('tour-app').classList.toggle('is-fullscreen', active);
  $('exit-fullscreen').hidden = !active;
  updateSelection();
  $(active ? 'exit-fullscreen' : 'enter-fullscreen').focus({ preventScroll: true });
}

async function enterFullscreen() {
  if (state.fullscreen || transform.dragging) return;
  if (drawing.hasDraft) return notify('Create or cancel the outline before entering fullscreen.');
  drawing.setMode(null);
  if (state.walk) leaveWalk();
  showFullscreen(true);
  if (document.fullscreenEnabled) {
    try {
      await $('viewport').requestFullscreen();
    } catch {
      // Keep the viewport-filling layout when native fullscreen is unavailable.
    }
  }
}

async function exitFullscreen() {
  if (document.fullscreenElement === $('viewport')) {
    await document.exitFullscreen();
  } else {
    showFullscreen(false);
  }
}

function bindUI() {
  $('open-screenshot').addEventListener('click', openScreenshotDialog);
  $('screenshot-form').addEventListener('submit', saveScreenshot);
  $('cancel-screenshot').addEventListener('click', () => $('screenshot-dialog').close());
  $('screenshot-dialog').addEventListener('cancel', event => {
    if ($('download-screenshot').disabled) event.preventDefault();
  });
  $('enter-fullscreen').addEventListener('click', enterFullscreen);
  $('exit-fullscreen').addEventListener('click', exitFullscreen);
  document.addEventListener('fullscreenchange', () => {
    if (state.fullscreen && document.fullscreenElement !== $('viewport')) showFullscreen(false);
  });
  $('edit-mode').addEventListener('click', toggleEditMode);
  $('sidebar-catalogue').addEventListener('click', openCatalogue);
  $('duplicate-object').addEventListener('click', duplicateSelected);
  $('furniture-button').addEventListener('click', openCatalogue);
  const openDrawing = () => {
    if (state.busy || state.exporting || transform.dragging) return;
    if (drawing.hasDraft) return notify('Create or cancel the outline before leaving drawing mode.');
    drawing.setMode(drawing.active ? null : 'wall');
    if (drawing.active) frameScene(true);
  };
  $('build-button').addEventListener('click', openDrawing);
  $('empty-build').addEventListener('click', openDrawing);
  const newScene = () => {
    $('new-scene-dialog').close();
    clearScene(); $('import-errors').hidden = true; $('search').value = '';
    drawing.setMode('wall'); frameBounds(bounds, true);
  };
  $('new-scene').addEventListener('click', () => {
    if (shouldConfirmSceneChange()) $('new-scene-dialog').showModal(); else newScene();
  });
  $('confirm-new-scene').addEventListener('click', newScene);
  $('cancel-new-scene').addEventListener('click', () => $('new-scene-dialog').close());
  $('save-scene').addEventListener('click', openExportDialog);
  $('export-hidden').addEventListener('change', updateExportSummary);
  $('export-confirm').addEventListener('click', saveSceneGLB);
  for (const id of ['close-export', 'cancel-export']) $(id).addEventListener('click', () => $('export-dialog').close());
  $('export-dialog').addEventListener('cancel', event => { if (state.exporting) event.preventDefault(); });
  for (const id of ['import-button', 'choose-files', 'empty-import']) $(id).addEventListener('click', () => $('file-input').click());
  $('choose-folder').addEventListener('click', () => $('folder-input').click());
  $('file-input').addEventListener('change', event => importFiles(event.target.files));
  $('folder-input').addEventListener('change', event => importFiles(event.target.files));
  $('search').addEventListener('input', renderList);
  $('clear-scene').addEventListener('click', () => { clearScene(); $('import-errors').hidden = true; });
  for (const button of sceneButtons) button.addEventListener('click', () => {
    if ((sceneLoad?.id ?? state.sceneId) !== button.dataset.tourScene) requestBuiltInScene(button.dataset.tourScene);
  });
  for (const id of ['load-demo', 'empty-demo']) $(id).addEventListener('click', () => requestBuiltInScene(defaultSceneId));
  $('cancel-switch-scene').addEventListener('click', () => $('switch-scene-dialog').close());
  $('confirm-switch-scene').addEventListener('click', () => {
    const id = pendingSceneId;
    $('switch-scene-dialog').close();
    if (id) void loadBuiltInScene(id);
  });
  $('switch-scene-dialog').addEventListener('close', () => { pendingSceneId = null; });
  $('undo-edit').addEventListener('click', () => travelHistory('undo'));
  $('redo-edit').addEventListener('click', () => travelHistory('redo'));
  $('show-all').addEventListener('click', () => {
    recordEdit(state.assets, 'Show all', () => { for (const asset of state.assets) asset.root.visible = true; });
    updateSceneBounds(); updateSelection(); renderList();
  });
  $('restore-all').addEventListener('click', () => {
    recordEdit(state.assets, 'Restore layout', () => {
      for (const asset of state.assets) { restoreTransform(asset.root, asset.original); asset.root.visible = true; }
    });
    updateSceneBounds(); updateSelection(); renderList(); frameScene(); notify('Original layout restored.');
  });
  $('fit-scene').addEventListener('click', () => { updateSceneBounds(); frameScene(); });
  $('top-view').addEventListener('click', () => { updateSceneBounds(); frameScene(true); });
  $('settings-button').addEventListener('click', () => {
    $('display-panel').hidden = !$('display-panel').hidden;
    $('settings-button').setAttribute('aria-expanded', String(!$('display-panel').hidden));
  });
  $('show-floor').addEventListener('change', updateSceneBounds);
  $('show-grid').addEventListener('change', updateSceneBounds);
  $('show-shadows').addEventListener('change', event => { renderer.shadowMap.enabled = event.target.checked; scene.traverse(object => { if (object.material) for (const m of Array.isArray(object.material) ? object.material : [object.material]) m.needsUpdate = true; }); });
  $('deselect').addEventListener('click', () => selectAsset(null));
  $('focus-object').addEventListener('click', () => {
    if (!state.selected) return;
    recordEdit([state.selected], 'Show object', () => { state.selected.root.visible = true; });
    updateSelection(); renderList(); frameBounds(new THREE.Box3().setFromObject(state.selected.root, true));
  });
  $('reset-object').addEventListener('click', () => {
    if (!state.selected) return;
    recordEdit([state.selected], 'Restore object', () => restoreTransform(state.selected.root, state.selected.original));
    updateSceneBounds(); updateSelection();
  });
  $('remove-object').addEventListener('click', () => { if (state.selected) removeAsset(state.selected); });
  document.querySelectorAll('[data-transform]').forEach(button => button.addEventListener('click', () => setTransformMode(button.dataset.transform)));
  for (const axis of ['x', 'y', 'z']) {
    const input = $(`transform-${axis}`);
    input.addEventListener('change', event => editTransformValue(axis, event.target));
    input.addEventListener('keydown', event => {
      if (event.key === 'Enter') { editTransformValue(axis, input); input.blur(); }
      if (event.key === 'Escape') { syncTransformFields(true); input.blur(); }
    });
  }
  $('sidebar-toggle').addEventListener('click', () => {
    const open = $('sidebar').hidden;
    setSidebar(open);
    if (open && matchMedia('(max-width: 800px)').matches) $('sidebar-close').focus();
  });
  $('sidebar-close').addEventListener('click', () => setSidebar(false));
  $('help-button').addEventListener('click', () => $('help-dialog').showModal());
  $('display-help').addEventListener('click', () => $('help-dialog').showModal());
  $('close-help').addEventListener('click', () => $('help-dialog').close());
  $('help-dialog').addEventListener('click', event => { if (event.target === $('help-dialog')) { const r = event.target.getBoundingClientRect(); if (event.clientX < r.left || event.clientX > r.right || event.clientY < r.top || event.clientY > r.bottom) event.target.close(); } });
  $('walk-mode').addEventListener('click', () => { if (!state.walk) $('walk-overlay').hidden = false; });
  $('start-walk').addEventListener('click', beginWalk);
  $('cancel-walk').addEventListener('click', leaveWalk);
  $('orbit-mode').addEventListener('click', leaveWalk);
  document.addEventListener('pointerlockerror', enableDragLook);
  document.addEventListener('keydown', event => {
    if (state.fullscreen) {
      if (event.key === 'Escape' && !document.fullscreenElement) exitFullscreen();
      return;
    }
    if (/INPUT|TEXTAREA|SELECT/.test(event.target.tagName) || event.target.isContentEditable || document.querySelector('dialog[open]')) return;
    if (drawing.handleKey(event)) return;
    if (state.editing && state.selected && !state.walk && !drawing.active && event.code === 'KeyD' && !event.altKey && !event.shiftKey) {
      event.preventDefault();
      if (!event.repeat) duplicateSelected();
      return;
    }
    if (state.editing && !state.walk && !event.altKey && (event.code === 'KeyZ' ||
        (event.code === 'KeyY' && (event.ctrlKey || event.metaKey)))) {
      event.preventDefault();
      if (!event.repeat) travelHistory(event.shiftKey || event.code === 'KeyY' ? 'redo' : 'undo');
      return;
    }
    if (transform.dragging) return;
    keys.add(event.code);
    if (state.walk && event.code === 'Escape') { leaveWalk(); return; }
    if (state.walk && ['KeyW','KeyA','KeyS','KeyD','ArrowUp','ArrowDown','ArrowLeft','ArrowRight','Space'].includes(event.code)) event.preventDefault();
    if (!state.walk && state.selected && !event.ctrlKey && !event.metaKey && !event.altKey) {
      const mode = { KeyG: 'translate', KeyS: 'scale', KeyR: 'rotate' }[event.code];
      if (mode) { event.preventDefault(); setTransformMode(mode); }
    }
    if (!state.walk && event.code === 'KeyF') $('focus-object').click();
    if (!state.walk && event.code === 'Escape') {
      selectAsset(null); setSidebar(false); $('display-panel').hidden = true;
      $('settings-button').setAttribute('aria-expanded', 'false');
    }
  });
  document.addEventListener('keyup', event => keys.delete(event.code));
  window.addEventListener('blur', () => keys.clear());
  let dragDepth = 0;
  window.addEventListener('dragenter', event => {
    if (!event.dataTransfer?.types.includes('Files')) return;
    event.preventDefault();
    if (!state.editing || state.fullscreen) return;
    dragDepth++; $('drop-overlay').hidden = false;
  });
  window.addEventListener('dragover', event => { if (event.dataTransfer?.types.includes('Files')) { event.preventDefault(); event.dataTransfer.dropEffect = state.editing && !state.fullscreen ? 'copy' : 'none'; } });
  window.addEventListener('dragleave', () => { dragDepth = Math.max(0, dragDepth - 1); if (!dragDepth) $('drop-overlay').hidden = true; });
  window.addEventListener('drop', event => { event.preventDefault(); dragDepth = 0; $('drop-overlay').hidden = true; importFiles(event.dataTransfer.files); });
  let start = null;
  let lookStart = null;
  renderer.domElement.addEventListener('pointerdown', event => {
    if (!state.dragLook || event.button !== 0) return;
    lookStart = [event.clientX, event.clientY];
    renderer.domElement.setPointerCapture(event.pointerId);
    $('canvas-container').focus();
  });
  renderer.domElement.addEventListener('pointermove', event => {
    if (!lookStart || !state.dragLook) return;
    const rotation = new THREE.Euler().setFromQuaternion(camera.quaternion, 'YXZ');
    rotation.y -= (event.clientX - lookStart[0]) * 0.004;
    rotation.x = THREE.MathUtils.clamp(rotation.x - (event.clientY - lookStart[1]) * 0.004, -1.5, 1.5);
    camera.quaternion.setFromEuler(rotation);
    lookStart = [event.clientX, event.clientY];
  });
  for (const event of ['pointerup', 'pointercancel', 'lostpointercapture']) {
    renderer.domElement.addEventListener(event, () => { lookStart = null; });
  }
  renderer.domElement.addEventListener('pointermove', event => {
    dragPointer.set(event.clientX, event.clientY);
  }, { capture: true });
  renderer.domElement.addEventListener('pointerdown', event => {
    // TransformControls handles pointerdown first. Remember its claim because
    // it clears its axis on pointerup, before our object-selection handler runs.
    start = state.editing && !state.fullscreen && event.button === 0 ? [event.clientX, event.clientY, transform.dragging] : null;
    uniformScaleDrag = state.transform === 'scale' && transform.dragging && transform.axis === 'XYZ' ?
      { x: event.clientX, y: event.clientY, scale: state.selected.root.scale.clone() } : null;
  });
  renderer.domElement.addEventListener('pointerup', event => {
    uniformScaleDrag = null;
    if (!state.editing || state.fullscreen || !start || start[2] || state.walk || drawing.active || transform.dragging) { start = null; return; }
    const moved = Math.hypot(event.clientX - start[0], event.clientY - start[1]);
    start = null;
    if (moved > 5) return;
    const rect = renderer.domElement.getBoundingClientRect();
    pointer.set((event.clientX - rect.left) / rect.width * 2 - 1, -(event.clientY - rect.top) / rect.height * 2 + 1);
    raycaster.setFromCamera(pointer, camera);
    const hit = raycaster.intersectObjects(visibleMeshes(), false)[0];
    selectAsset(hit ? state.assets.find(asset => asset.id === hit.object.userData.tourAssetId) : null);
  });
}

function animate(time) {
  frameRequest = requestAnimationFrame(animate);
  const delta = Math.min((time - lastTime) / 1000 || 0, 0.05);
  lastTime = time;
  if (state.walk) stepWalk(delta); else if (!transform.dragging) orbit.update();
  drawing.update(orbit.target);
  if (state.selected && selectionBox.visible) {
    selectionBox.update();
    state.selected.root.getWorldPosition(pivot.position);
    state.selected.root.getWorldQuaternion(pivot.quaternion);
  }
  graphics.render();
}

async function init() {
  const container = $('canvas-container');
  renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, powerPreference: 'high-performance' });
  renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
  renderer.setClearColor(0x000000, 0);
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.1;
  container.append(renderer.domElement);
  scene = new THREE.Scene();
  camera = new THREE.PerspectiveCamera($('fov').valueAsNumber, 1, 0.01, 300);
  camera.position.set(9, 10, 12);
  orbit = new OrbitControls(camera, renderer.domElement);
  orbit.enableDamping = true;
  orbit.dampingFactor = 0.08;
  orbit.maxPolarAngle = Math.PI * 0.49;
  orbit.target.set(0, 0.8, 0);
  const ambient = new THREE.HemisphereLight(0xe9f2ff, 0x99a7b5, 1);
  scene.add(assetGroup, ambient, ...eveningLights.map(({ light }) => light));
  const environment = new RoomEnvironment();
  const pmrem = new THREE.PMREMGenerator(renderer);
  const environmentTarget = pmrem.fromScene(environment, 0.04);
  scene.environment = environmentTarget.texture;
  scene.environmentIntensity = 0.65;
  environment.dispose(); pmrem.dispose();
  shadow = new THREE.DirectionalLight(0xfff4df, 2.2);
  shadow.castShadow = true;
  shadow.shadow.mapSize.set(2048, 2048);
  shadow.shadow.bias = -0.00015;
  shadow.shadow.normalBias = 0.025;
  shadow.shadow.radius = 3;
  scene.add(shadow, shadow.target);
  ground = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.ShadowMaterial({ color: 0x61758a, opacity: 0.16 }));
  ground.rotation.x = -Math.PI / 2;
  ground.receiveShadow = true;
  ground.visible = false;
  scene.add(ground);
  grid = new THREE.GridHelper(20, 40, 0xb7c5d4, 0xd2dce7);
  grid.material.transparent = true; grid.material.opacity = 0.5; grid.visible = false;
  scene.add(grid);
  selectionBox = new THREE.BoxHelper(new THREE.Object3D(), 0x5c83e8);
  selectionBox.visible = false;
  pivot = new THREE.AxesHelper(0.3); pivot.visible = false;
  pivot.material.depthTest = false; pivot.renderOrder = 100;
  const editorOverlays = new THREE.Group();
  scene.add(editorOverlays);
  transform = new TransformControls(camera, renderer.domElement);
  transform.setSize(1);
  const snap = $('rotation-snap');
  const applySnap = () => transform.setRotationSnap(snap.checked ? THREE.MathUtils.degToRad(10) : null);
  applySnap();
  snap.addEventListener('change', () => { applySnap(); syncTransformFields(); });
  const transformHelper = transform.getHelper();
  transformHelper.traverse(handle => {
    if (handle.isMesh && handle.name === 'XYZ') handle.material.opacity = 1;
  });
  editorOverlays.add(selectionBox, pivot, transformHelper);
  transform.addEventListener('dragging-changed', event => {
    orbit.enabled = !event.value && !state.walk;
    if (event.value && state.selected) {
      editHistory.begin([state.selected.root], { translate: 'Move', scale: 'Scale', rotate: 'Rotate' }[state.transform]);
    } else {
      editHistory.commit();
      updateSceneBounds(); syncTransformFields(true);
    }
    updateHistoryUI();
  });
  transform.addEventListener('objectChange', () => {
    if (!state.selected) return;
    if (state.transform === 'scale') {
      if (uniformScaleDrag) {
        // The built-in center handle divides by distance from the pivot, which
        // jumps sharply when grabbed near its center. Use a smooth pixel delta.
        const pixels = dragPointer.x - uniformScaleDrag.x - (dragPointer.y - uniformScaleDrag.y);
        const factor = Math.exp(THREE.MathUtils.clamp(pixels * 0.008, -5, 5));
        state.selected.root.scale.copy(uniformScaleDrag.scale).multiplyScalar(factor);
      }
      // Keep geometry from collapsing or flipping when a handle crosses its pivot.
      state.selected.root.scale.clampScalar(0.01, Infinity);
      state.selected.root.updateMatrix();
    }
    syncTransformFields(true);
  });
  walk = new PointerLockControls(camera, renderer.domElement);
  walk.addEventListener('lock', () => { $('crosshair').hidden = false; });
  walk.addEventListener('unlock', () => {
    const direction = camera.getWorldDirection(new THREE.Vector3());
    orbit.target.copy(camera.position).addScaledVector(direction, 2);
    leaveWalk();
  });
  graphics = setupGraphics({ renderer, scene, camera, orbit, sun: shadow, ambient, editorOverlays, roomEnvironment: environmentTarget.texture, notify,
    resetView: frameScene, refreshLighting: updateSceneBounds });
  resizeObserver = new ResizeObserver(() => {
    const { width, height } = container.getBoundingClientRect();
    if (width < 1 || height < 1) return;
    renderer.setSize(width, height);
    graphics.resize(width, height);
    camera.aspect = width / height;
    camera.updateProjectionMatrix();
  });
  resizeObserver.observe(container);
  drawing = new DrawingTools({
    scene, camera, canvas: renderer.domElement, notify, onCreate: addConstruction, onDraft: updateHistoryUI,
    onMode: mode => {
      leaveWalk();
      orbit.mouseButtons.LEFT = mode ? THREE.MOUSE.PAN : THREE.MOUSE.ROTATE;
      orbit.touches.ONE = mode ? THREE.TOUCH.PAN : THREE.TOUCH.ROTATE;
      if (mode) {
        selectAsset(null); setSidebar(false);
        $('display-panel').hidden = true;
        $('settings-button').setAttribute('aria-expanded', 'false');
      }
      updateSelection(); updateSceneBounds(); updateSceneUI();
    },
  });
  catalogue = new FurnitureCatalogue(addFurniture);
  bindUI();
  renderList(); updateSceneUI();
  frameRequest = requestAnimationFrame(animate);
  renderer.domElement.addEventListener('webglcontextlost', event => { event.preventDefault(); notify('The graphics connection was lost. Reload the page to continue.', true, 60000); });
  window.addEventListener('pagehide', event => {
    if (event.persisted) { leaveWalk(); return; }
    sceneLoad?.controller.abort();
    state.generation++; cancelAnimationFrame(frameRequest); resizeObserver.disconnect();
    for (const url of downloadURLs) URL.revokeObjectURL(url);
    downloadURLs.clear();
    drawing.dispose(); editHistory.clear();
    for (const record of resources) disposeResources(record);
    graphics.dispose();
    for (const { light } of eveningLights) light.dispose();
    environmentTarget.dispose(); transform.dispose(); orbit.dispose(); walk.dispose();
    ground.geometry.dispose(); ground.material.dispose(); grid.geometry.dispose(); grid.material.dispose();
    selectionBox.geometry.dispose(); selectionBox.material.dispose(); pivot.geometry.dispose(); pivot.material.dispose(); renderer.dispose();
  });
  await loadBuiltInScene(defaultSceneId);
}

init().catch(error => {
  console.error('Apartment viewer initialization failed:', error);
  $('loading-state').hidden = true;
  $('webgl-error').hidden = false;
  $('webgl-error-text').textContent = `The viewer could not start. ${error.message}`;
});
