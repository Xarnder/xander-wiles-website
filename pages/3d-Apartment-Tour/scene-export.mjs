/** Clone the model roots only; renderer lights, ground, cameras and handles stay out. */
export function createExportGroup(assetGroup, assets, { includeHidden = true } = {}) {
  const included = assets.filter(asset => includeHidden || asset.root.visible);
  if (!included.length) throw new Error('No objects to save. Show an object or include hidden objects.');
  const group = assetGroup.clone(false);
  group.name = 'Apartment Scene';
  group.userData = { apartment_tour: { schemaVersion: 1, kind: 'scene', coordinateSystem: 'glTF_Y_UP' } };
  for (const asset of included) {
    asset.root.traverse(node => {
      if (node.isSkinnedMesh) throw new Error('Scene saving currently supports static models, not skinned characters.');
    });
    const root = asset.root.clone(true);
    root.name = asset.name;
    root.traverse(node => {
      // Old batch positions would reset edited objects on reimport. Keep the
      // standard glTF node transforms as the source of truth for this save.
      delete node.userData.batch_glb;
      delete node.userData.tourAssetId;
      delete node.userData.apartment_tour;
    });
    root.userData.apartment_tour = {
      schemaVersion: 1, kind: 'object', objectName: asset.name,
      pivotMode: asset.metadata?.pivotMode || null, visible: asset.root.visible,
      ...(asset.metadata?.garden ? { garden: true } : {}),
      ...(asset.metadata?.exteriorGround ? { exteriorGround: true } : {}),
    };
    group.add(root);
  }
  group.updateMatrixWorld(true);
  return group;
}

export function sceneFilename(value) {
  const stem = String(value).trim().replace(/\.glb$/i, '')
    .replace(/[<>:"/\\|?*\u0000-\u001f]/g, '-').replace(/^[.\s]+|[.\s]+$/g, '').slice(0, 120);
  return `${stem || 'apartment-scene'}.glb`;
}
