import { prepareAssetRoot } from './placement.mjs';

export function furnitureName(base, assets) {
  const names = new Set(assets.map(asset => asset.name));
  if (!names.has(base)) return base;
  let number = 2;
  while (names.has(`${base} (${number})`)) number++;
  return `${base} (${number})`;
}

/** Each GLB is parsed afresh, so copies own their geometry, materials and textures. */
export function prepareFurniture(THREE, gltf, item, anchor) {
  const { root } = prepareAssetRoot(gltf);
  root.removeFromParent();
  root.position.set(0, 0, 0);
  root.rotateY(THREE.MathUtils.degToRad(item.yawDegrees || 0));
  root.updateWorldMatrix(true, true);
  const box = new THREE.Box3().setFromObject(root, true);
  if (box.isEmpty() || ![...box.min.toArray(), ...box.max.toArray()].every(Number.isFinite)) throw new Error('This furniture model has no usable geometry.');
  const center = box.getCenter(new THREE.Vector3());
  // Move the existing pivot, without changing the model's local vertices or scale.
  root.position.set(anchor.x - center.x, anchor.y + (item.elevation || 0) - box.min.y, anchor.z - center.z);
  root.traverse(node => { delete node.userData.batch_glb; delete node.userData.tourAssetId; });
  root.userData.furniture_catalogue = { id: item.id, name: item.name, category: item.category };
  root.updateWorldMatrix(true, true);
  return root;
}

function visible(object) {
  for (let node = object; node; node = node.parent) if (!node.visible) return false;
  return true;
}

/** Find a real floor surface, including concave floors and transformed imported slabs. */
export function furnitureAnchor(THREE, assets, { preferred, selected, elevation = 0 } = {}) {
  preferred ||= new THREE.Vector3();
  const candidates = [];
  const sceneBox = new THREE.Box3();
  for (const asset of assets) {
    if (!visible(asset.root)) continue;
    // The built-in garden includes a landscape-sized mesh named "floor".
    if (asset !== selected && (asset.metadata?.garden || asset.metadata?.exteriorGround)) continue;
    asset.root.updateWorldMatrix(true, true);
    const box = new THREE.Box3().setFromObject(asset.root, true);
    if (box.isEmpty()) continue;
    sceneBox.union(box);
    const size = box.getSize(new THREE.Vector3());
    const namedFloor = /floor|slab/i.test(asset.name || '') && !/lamp|plant/i.test(asset.name || '');
    const room = /^(main room|entrance hall|kitchen|bathroom|small store|large store)$/i.test(asset.name);
    const slab = size.y < 0.35 && (room || size.x * size.z >= 2) &&
      !asset.root.userData.furniture_catalogue && !/mattress|blanket|rug/i.test(asset.name);
    if (asset.root.userData.construction?.kind === 'floor' || namedFloor || slab) {
      candidates.push({ asset, box, distance: box.distanceToPoint(preferred) });
    }
  }
  candidates.sort((a, b) => Number(b.asset === selected) - Number(a.asset === selected) || a.distance - b.distance);
  const copies = assets.filter(asset => asset.root.userData.furniture_catalogue).length;
  const radius = Math.min(2, Math.sqrt(copies) * 0.65);
  const offset = new THREE.Vector3(Math.cos(copies * 2.4) * radius, 0, Math.sin(copies * 2.4) * radius);
  const ray = new THREE.Raycaster();
  for (const { asset, box } of candidates) {
    const center = box.getCenter(new THREE.Vector3());
    for (const point of [center.clone().add(offset), preferred.clone().add(offset), center]) {
      ray.set(new THREE.Vector3(point.x, box.max.y + 1, point.z), new THREE.Vector3(0, -1, 0));
      const hit = ray.intersectObject(asset.root, true).find(hit => visible(hit.object));
      if (hit) return hit.point.clone();
    }
    // The bounding-box center of an L-shaped floor can be outside its outline.
    // A top-facing triangle centroid is guaranteed to lie on the floor itself.
    let nearest = null, distance = Infinity;
    asset.root.traverse(mesh => {
      if (!mesh.isMesh || !visible(mesh)) return;
      const positions = mesh.geometry.getAttribute('position'), index = mesh.geometry.index;
      for (let i = 0; i < (index?.count || positions.count); i += 3) {
        const vertices = [0, 1, 2].map(j => new THREE.Vector3().fromBufferAttribute(positions, index ? index.getX(i + j) : i + j).applyMatrix4(mesh.matrixWorld));
        const [a, b, c] = vertices;
        if (b.clone().sub(a).cross(c.clone().sub(a)).normalize().y < 0.5) continue;
        const point = a.add(b).add(c).divideScalar(3);
        const next = point.distanceToSquared(center);
        if (next < distance) { nearest = point; distance = next; }
      }
    });
    if (nearest) return nearest;
  }
  const center = sceneBox.isEmpty() ? new THREE.Vector3() : sceneBox.getCenter(new THREE.Vector3());
  return new THREE.Vector3(center.x + offset.x, elevation, center.z + offset.z);
}
