# 3d Apartment Tour

A browser-local Three.js viewer for separate apartment GLBs. Import a batch of files or choose a folder; each model keeps its own pivot and saved scene placement. Imported files stay in memory and are cleared when the page reloads.

## Run

From the website repository root:

```sh
PORT=3173 npm run dev
```

Open `http://localhost:3173/pages/3d-Apartment-Tour/`. This is a buildless page; the existing site build copies it automatically. Three.js **0.170.0** loads from unpkg, matching the site's other 3D viewer. Internet access is needed for those modules. No backend or model upload service is used.

## Export from Blender

Install [Batch GLB at Origin 1.2 or later](https://github.com/Xarnder/Batch-GLB-Export-Blender-Addon), select your objects and use:

- **Object Pivot: Blender Origin**
- **Placement: Original Scene**
- **Bake Procedural Materials** for Noise Texture and other supported procedural shader inputs.

Both Original Scene and World Origin exports carry the original position in `extras.batch_glb`. `placement.mjs` assigns this to the actual asset root in Three.js, so already-placed assets are not offset twice. Geometry and the complete scene are never recentered or normalized. Rotation and scale were baked into the vertices by the add-on; do not apply the Blender world matrix again.

Ordinary GLBs retain their existing transforms. Files centered with add-on 1.0/1.1 lack the original positions and must be re-exported. Animated models, Draco/KTX2 compressed assets, and loose `.gltf`/external-texture sets are outside this viewer's scope.

## Controls

- **Orbit:** drag to orbit, scroll/pinch to zoom, right-drag/two-finger drag to pan.
- **Objects:** select in the list or click a mesh. Search, hide/show, focus, remove, or restore each model.
- **Move / Scale / Rotate:** select an object to show its handles immediately. Move uses arrows and plane squares; Scale uses axis boxes and a white center box for uniform scaling (drag up/right to enlarge, down/left to shrink); Rotate uses rings around the object's pivot. Switch modes with **G / S / R** outside text fields and Walk mode. Numeric fields follow the selected mode: Y-up position, scale multipliers, or rotation in degrees. Scale stays positive, with a minimum of 0.01. **Restore** resets one object; **Restore layout** resets all loaded transforms and visibility.
- **Walk:** desktop mouse/keyboard, WASD or arrow keys, Shift for speed, Esc to leave. If mouse capture is blocked, drag to look instead. Basic forward collision detection; no gravity, stairs, or avatar physics. Assumes one exported unit is one metre.
- **Undo / Redo:** press **Z** to undo and **Shift+Z** to redo, or use the inspector buttons. Ctrl/Cmd+Z, Ctrl/Cmd+Shift+Z, and Ctrl/Cmd+Y also work. History covers the last 100 move, scale, rotation, visibility, and Restore actions across objects; an entire drag is one step. A new edit clears redo. Shortcuts leave text fields and Walk mode alone. Removing an object discards its history; Clear, demo reload, and page refresh clear all history. Importing/removing models and camera navigation are not undoable.
- **Display:** brightness, grid, shadows, help, and demo reload.

Importing the first valid user model replaces the demo. Subsequent imports add models. Duplicate files in the same session are skipped. Failed files are listed while the rest of the batch continues. Loading the demo or Clear removes the current in-memory models.

## Demo and source

`demo/manifest.json` lists 19 original apartment assets, approximately 1.37 MiB total. Ten use SCENE placement and nine ORIGIN, exercising both paths. Geometry and materials were generated for this project with no external artwork. The reproducible generator is `examples/create_apartment_demo.py` in the add-on repository (GPL-3.0-or-later).

`app.js` owns rendering, import/resource cleanup, selection and controls. `placement.mjs` handles the export contract; `history.mjs` groups object edits into undo/redo steps. `viewer.css` styles the responsive page; the global site navigation is loaded normally.

## Verification

The automated tests use the actual pinned Three.js GLTFLoader to load the demo and Blender-generated fixtures. Install the test dependency in a temporary folder, leaving website dependencies unchanged:

```sh
npm install --prefix /tmp/apartment-three-tests --ignore-scripts --no-audit --no-fund three@0.170.0
THREE_TEST_PACKAGE=/tmp/apartment-three-tests/node_modules/three \
  node --test pages/3d-Apartment-Tour/tests/*.test.mjs
```

To include the Blender geometry reconstruction test, first run `tests/test_scene_placement.py` in the add-on repository with `BATCH_GLB_FIXTURE_DIR=/tmp/batch-glb-placement-fixtures`. Pass the same environment variable to the Node command above. Without fixtures, that test is explicitly skipped; the other four still run.

History tests cover complete drags, move/scale/rotation round trips, redo branching, batch Restore, removed models, and the history limit. Browser checks cover desktop/mobile rendering, all 19 demo assets, file import, selection, object positions/restoration, visibility, and help. The root website's full build is not needed to preview this page.
