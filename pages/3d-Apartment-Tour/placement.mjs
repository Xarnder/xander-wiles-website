/** Batch GLB v1 metadata is already in glTF/Three.js Y-up coordinates. */
export function prepareAssetRoot(gltf) {
  const marked = [];
  gltf.scene.traverse(node => {
    if (node.userData?.batch_glb) marked.push(node);
  });
  if (marked.length > 1) throw new Error('This file contains multiple marked asset roots. Load the separate GLBs.');
  const root = marked[0] || (gltf.scene.children.length === 1 ? gltf.scene.children[0] : gltf.scene);
  const metadata = root.userData?.batch_glb;
  if (metadata) {
    if (metadata.schemaVersion !== 1 || metadata.coordinateSystem !== 'glTF_Y_UP' ||
        metadata.rotationScaleBaked !== true || !Array.isArray(metadata.scenePosition) ||
        metadata.scenePosition.length !== 3 || !metadata.scenePosition.every(Number.isFinite)) {
      throw new Error('Unsupported or invalid Batch GLB placement metadata.');
    }
    if (root.parent !== gltf.scene) throw new Error('The marked asset must be a root node in its GLB scene.');
    // Assignment handles both zero-centered and already-placed files, without
    // adding the offset twice. Rotation and scale are already in the vertices.
    root.position.fromArray(metadata.scenePosition);
    root.updateMatrix();
  }
  return { root, metadata: metadata || null };
}

/** Reopen a complete viewer save without applying the original batch positions. */
export function prepareAssetRoots(gltf) {
  const wrapper = gltf.scene.children.find(root => root.userData?.apartment_tour?.kind === 'scene');
  if (!wrapper) return [prepareAssetRoot(gltf)];
  const metadata = wrapper.userData.apartment_tour;
  if (metadata.schemaVersion !== 1 || metadata.coordinateSystem !== 'glTF_Y_UP' ||
      gltf.scene.children.length !== 1 || !wrapper.children.length) {
    throw new Error('Unsupported or invalid Apartment Tour scene.');
  }
  // The saved wrapper is an identity container. Refuse a modified wrapper so
  // detaching its objects cannot silently discard an extra parent transform.
  wrapper.updateMatrix();
  const identity = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];
  if (wrapper.matrix.elements.some((value, index) => Math.abs(value - identity[index]) > 1e-8)) {
    throw new Error('The saved scene container has an unsupported transform.');
  }
  return wrapper.children.map(root => {
    const metadata = root.userData?.apartment_tour;
    if (metadata?.schemaVersion !== 1 || metadata.kind !== 'object' || typeof metadata.visible !== 'boolean' ||
        typeof metadata.objectName !== 'string' || !metadata.objectName.trim()) {
      throw new Error('Invalid object in the saved Apartment Tour scene.');
    }
    root.visible = metadata.visible;
    return { root, metadata };
  });
}

export function captureTransform(root) {
  return { position: root.position.toArray(), quaternion: root.quaternion.toArray(), scale: root.scale.toArray() };
}

export function restoreTransform(root, transform) {
  root.position.fromArray(transform.position);
  root.quaternion.fromArray(transform.quaternion);
  root.scale.fromArray(transform.scale);
  root.updateMatrix();
}
