# 3d Apartment Tour

A browser-local Three.js viewer for separate apartment GLBs. Import a batch of files or choose a folder; each model keeps its own pivot and saved scene placement. Save the edited scene as one GLB to reopen here or import into Blender. Unsaved edits and imported files stay in memory and are cleared when the page reloads.

The default tab opens Small House Version 3 with its landscaped garden. Select **Flat 11** in the scene bar to explore the furnished flat under neutral Studio lighting. Switching replaces the current layout, so the viewer asks before discarding edits.

Both scenes use Forest Drift’s procedural generators for tiled colour and normal maps. To rebuild after editing the finishes, install Forest Drift’s npm dependencies and run `node tools/build-house.mjs "/path/to/Small House Version 3"` from this directory with Node 22.

Choose **Settings → Lighting → Time of day** to switch between Day, Golden Hour, Dusk, Twilight and Night. Golden Hour starts with the City Golden Hour panorama facing the city, with the directional light aligned to the bright horizon. Dusk, Twilight and Night grade the same panorama and progressively light the house, path and terrace. Day uses [Bloem Hill 02 by Jenelle van Heerden and Greg Zaal](https://polyhaven.com/a/bloem_hill_02) (CC0). To restore Golden Hour after changing environments, choose **Settings → Environment → Use City Golden Hour**.

### Replace the default house after a Blender edit

Export the updated objects with the Batch GLB settings below into a fresh folder, one GLB per object. A fresh folder keeps deleted objects out of the next build. Keep Blender material names such as `Xander Tan Carpet Fabric` to reuse the same finishes. Add any newly named materials to the `finishes` table in `tools/build-house.mjs`.

From this directory, run `node tools/build-house.mjs "/path/to/new-export-folder"`. The builder replaces `small-house.glb` with the updated layout and procedural materials. Reload the tour locally to check it, then commit and push the rebuilt GLB and any changed finish definitions to publish.

For a session-only preview, **Import models** accepts a regular combined GLB with its embedded materials. Import the rebuilt `small-house.glb` to preview the procedural finishes and individually editable objects.

### Rebuild Flat 11

Export the flat with the same Batch GLB settings and run `node tools/build-house.mjs "/path/to/Flat 11" flat-11`. The builder preserves the exported placements and bakes shared material textures into `flat-11.glb`. Git and the existing Vercel static build only need the generated GLB and viewer files.

### Rebuild the default garden

The garden loads from `garden.glb`. The 128 m circular hillside has a broad, gently sloping crest around the house and patio, with a longer descent beyond the garden. The hillside, planting beds, trees, path, terrace and furniture appear in **Objects** and are included in **Save scene**. The house's original flat ground is used if the garden cannot load.

Place the following files in a source directory outside the repository, then run the build from this directory with Blender 5.2 and Node 22 or later.

- Download the 1K GLB editions of the [Oak Trees Pack](https://sketchfab.com/3d-models/oak-trees-pack-17var-lods-seasons-gameready-a5e4e64f9f1d4089bdcc6170a9333393), [Bush Models Pack](https://sketchfab.com/3d-models/bush-models-pack-gameready-lods-f2d9ffd3e6a94cf0b9464ccd66a4c2f8), and [Grass Pack](https://sketchfab.com/3d-models/grass-pack-lowpoly-game-ready-422f42f618d342c6958b02613dc57403) by LOLIPOP and save them as `oak.glb`, `bush.glb`, and `grass.glb`. The garden adapts selected models, materials and textures under [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/).
- Extract `Grass005_1K-JPG_Color.jpg`, `Grass005_1K-JPG_NormalGL.jpg`, and `Grass005_1K-JPG_Roughness.jpg` from [Grass 005 by ambientCG](https://ambientcg.com/view?id=Grass005) (CC0).
- Download the 1K glTF edition of [Rock Moss Set 01 by Kless Gyzen](https://polyhaven.com/a/rock_moss_set_01) (CC0). Rename the glTF file to `rock.gltf` and keep its `.bin` file and `textures/` directory beside it.
- Save the 1K JPG Diffuse, Normal (GL), and Rough maps from [Square Concrete Pavers by Amal Kumar](https://polyhaven.com/a/square_concrete_pavers) (CC0) as `paver_Diffuse.jpg`, `paver_nor_gl.jpg`, and `paver_Rough.jpg`.

```sh
blender --background --python-exit-code 1 --python tools/build-garden.py -- /path/to/sources /tmp/garden-raw.glb
npx @gltf-transform/cli@4.5.1 optimize /tmp/garden-raw.glb garden.glb \
  --compress quantize --texture-compress webp --texture-size 1024 \
  --flatten false --instance false --join false --palette false --simplify false
```

Pass an additional `.blend` destination after `/tmp/garden-raw.glb` to save the packed Blender source. Its hillside is a single quad mesh. The browser GLB renders the same surface as triangles.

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

- **Help (?):** the compact button beside Save scene stays visible on desktop and mobile. It links to the installable add-on ZIP and GitHub, with expandable instructions for installation, Blender export/baking, loading GLBs, and saving/reopening edited scenes.
- **Orbit:** drag to orbit, scroll/pinch to zoom, right-drag/two-finger drag to pan.
- In the default landscaped tour, zoom, pan and Walk stay within the furnished garden. **Fit scene** and **Top view** frame the house and patio.
- **Objects:** select in the list or click a mesh. Search, hide/show, focus, remove, or restore each model.
- **Move / Scale / Rotate:** select an object to show its handles immediately. Move uses arrows and plane squares; Scale uses axis boxes and a white center box for uniform scaling (drag up/right to enlarge, down/left to shrink); Rotate uses rings around the object's pivot. Switch modes with **G / S / R** outside text fields and Walk mode. Numeric fields follow the selected mode: Y-up position, scale multipliers, or rotation in degrees. Scale stays positive, with a minimum of 0.01. **Restore** resets one object; **Restore layout** resets all loaded transforms and visibility.
- **Walk:** desktop mouse/keyboard, WASD or arrow keys, Shift for speed, Esc to leave. If mouse capture is blocked, drag to look instead. Basic forward collision detection; no gravity, stairs, or avatar physics. Assumes one exported unit is one metre.
- **Undo / Redo:** press **Z** to undo and **Shift+Z** to redo, or use the inspector buttons. Ctrl/Cmd+Z, Ctrl/Cmd+Shift+Z, and Ctrl/Cmd+Y also work. History covers the last 100 drawing, move, scale, rotation, visibility, and Restore actions across objects; an entire drag is one step. A new edit clears redo. Shortcuts leave text fields and Walk mode alone. Removing an object discards its history; Clear, demo reload, and page refresh clear all history. Importing/removing models and camera navigation are not undoable.
- **Settings** includes a 10°–150° vertical field of view, camera reset, ground and grid visibility, brightness, sun and ambient lighting, environment intensity, background colour, and HDR/PNG/JPEG environment images. SSAO and GTAO start enabled. Under Rendering effects, you can toggle either effect and enable screen-space reflections. Under Point lights, add a light and edit its colour, intensity and position. These view settings apply to the current session.
- **New scene / Build:** start an empty plan or draw in the current scene. Choose Walls or Floors and open **Dimensions & snapping** to set the grid, thickness and height in metres. See the drawing guide below.
- **Furniture:** open the visual catalogue from the bottom of the view. Search or filter its 13 pieces, then click a card to add a separate copy with Move handles ready. Furniture additions and edits support Undo/Redo and GLB saving.
- **Save scene:** choose a filename and download the current layout as one `.glb`. Objects retain their names, hierarchy, pivots, positions, rotations, scales, materials, and embedded image textures. Include hidden objects is on by default; turn it off to export visible objects only. No viewer cameras, lighting, ground, selection outlines, or handles are added to the file.

Importing the first valid user model replaces the demo. Subsequent imports add models. Duplicate files in the same session are skipped. Failed files are listed while the rest of the batch continues. Loading the demo or Clear removes the current in-memory models.

## Draw walls and floors

1. Choose **New scene** to clear the current scene and open a blank plan, or **Build** to add to an existing layout. A user scene asks before being cleared. Save any layout you want to keep first.
2. Choose **Walls** or **Floors**. Under **Dimensions & snapping**, set the **grid size** (default 0.5 m), **wall thickness** (0.2 m), **wall height** (2.7 m), or **floor thickness** (0.15 m). Collapse the settings to see the drawing hints and history controls.
3. Click a start point and each corner. A transparent preview and segment measurements follow the snapped pointer. **Create walls / Enter** finishes an open wall path; clicking the green start point closes a room. Each wall segment becomes a separate object, with mitered joins along the path.
4. For a floor, place at least three corners, then click the green start point or choose **Create floor / Enter**. Concave outlines such as L-shaped rooms work. Crossed, touching, zero-area and retraced outlines are rejected. Axis-locked floors need an aligned closing edge; add a final corner if necessary.
5. Choose **Done drawing**, then select the new pieces to move, scale, rotate, hide or remove them. **Save scene** includes their solid meshes and materials, ready for Blender or reimport here.

**Axis lock** defaults to the closest X or Z direction, following Forest Drift's polygon drawing approach. Choose **X only**, **Z only**, or **Free** for diagonal segments; **B** cycles these modes. All points still snap to the selected grid. There is no Z-axis keyboard shortcut because **Z** remains Undo.

**Back / Backspace** removes the last corner. **Cancel / Escape** discards the unfinished outline; Escape again leaves drawing. **Z / Shift+Z** undo/redo draft corners first, then completed paths, floors and object edits. A complete wall path is one undo action. Undone pieces are absent from the object list and exports; creating a different object discards redo and releases unused geometry.

Draw on the horizontal X/Z plane at **Wall base / Floor top**. A floor extends down from its top by its thickness, so a floor at 0 and walls at 0 meet naturally. Wall pivots are at each segment's base midpoint; floor pivots are at the outline bounding-box center at floor-top height. Each piece keeps that pivot when saved. Changing drawing settings affects the current preview and future pieces; use object handles to edit finished pieces.

Right-drag to pan and scroll to zoom while drawing. On a touch screen, use **Pan view**, drag/pinch, then **Resume drawing**. **Top view / Fit scene** frame the scene beside or above the drawing controls. Walls are straight segments; floors are closed polygons without holes. Separate paths are independent solids; opening cuts, curve tools and automatic unions are outside this simple drawing tool.

## Furniture catalogue

Click **Furniture** at the bottom right on desktop or mobile. The catalogue has previews and footprint dimensions for seating, tables, bedroom furniture, kitchen units and décor. Search by name or use the category buttons. Click a card to add it immediately; the catalogue closes and the piece is selected in **Move** mode. Use the handles or numeric fields, and switch to **Scale / Rotate** as needed.

Furniture is added to the existing scene, including the demo, without replacing it. Add the same piece repeatedly for independent copies with numbered names. Each copy owns its own geometry and materials, so editing or removing one does not affect another. **Z / Shift+Z** undo and redo additions and edits.

Pieces start on a nearby visible floor. Select a specific floor first to place furniture on that level; concave floors and transformed floor meshes are supported. With no floor, placement uses the current drawing level (0 m by default). Repeated additions are slightly offset. Placement is a starting point: it does not check the full furniture footprint for overlaps or automatically arrange a room. Move pieces to their final positions using the handles. Wall cabinets, the TV and artwork use the starting base height shown on their cards; position them against a wall yourself.

Finish or cancel an active wall/floor outline before opening the catalogue. All placed pieces are included in **Save scene**, keep their materials and pivots, and remain separately editable when the GLB is reopened here or in Blender.

The catalogue reuses 13 of this project's original demo GLBs. `furniture/manifest.json` defines names, categories, default orientation, height and preview dimensions. `furniture/previews/` contains actual model renders, with no external artwork or model service. Regenerate the previews and dimensions after changing catalogue models:

```sh
/Applications/Blender.app/Contents/MacOS/Blender --background --factory-startup \
  --python-exit-code 1 --python pages/3d-Apartment-Tour/tools/render_furniture_previews.py
```

## Save and reopen in Blender

1. Finish moving, rotating, or scaling the objects, then choose **Save scene → Save GLB**.
2. In Blender, use **File → Import → glTF 2.0 (.glb/.gltf)** and select the downloaded file. Import into an empty scene if you want to avoid overlapping the original objects.
3. Objects are separate under an `Apartment Scene` container. Material-split models may have an individual pivot parent with mesh children; transform the named object parent to move the whole model.

The GLB uses standard node transforms, so Blender restores the edited arrangement and converts the Y-up coordinates automatically. There is no additional centering step. Materials use the PBR data and image textures already in the loaded GLBs; baked procedural textures remain images, not editable Blender procedural node graphs. Included hidden objects are visible when imported into Blender because GLB has no standard object-visibility flag.

To continue editing in this viewer, import the saved GLB. Every saved object is selectable separately, visibility is restored, and **Restore** uses the saved layout as its baseline. Saving does not change the open scene or clear its undo history. Saves are local downloads; there is no automatic browser persistence or server upload.

## Demo and source

`demo/manifest.json` lists 19 original apartment assets, approximately 1.37 MiB total. Ten use SCENE placement and nine ORIGIN, exercising both paths. Geometry and materials were generated for this project with no external artwork. The reproducible generator is `examples/create_apartment_demo.py` in the add-on repository (GPL-3.0-or-later).

`app.js` owns rendering, import/resource cleanup, selection and controls. `drawing.js` manages draft input, snapping controls and previews; `construction.mjs` validates outlines and builds exportable meshes. `catalogue.js` manages furniture browsing; `furniture.mjs` prepares model instances and floor placement. `placement.mjs` handles both batch and saved-scene imports; `scene-export.mjs` creates clean model-only snapshots; `history.mjs` groups object edits and creations into undo/redo steps. `viewer.css` styles the responsive page; the global site navigation is loaded normally.

## Verification

The automated tests use the actual pinned Three.js GLTFLoader to load the demo and Blender-generated fixtures. Install the test dependency in a temporary folder, leaving website dependencies unchanged:

```sh
npm install --prefix /tmp/apartment-three-tests --ignore-scripts --no-audit --no-fund three@0.170.0
THREE_TEST_PACKAGE=/tmp/apartment-three-tests/node_modules/three \
  node --test pages/3d-Apartment-Tour/tests/*.test.mjs
```

To include the Blender geometry reconstruction test, first run `tests/test_scene_placement.py` in the add-on repository with `BATCH_GLB_FIXTURE_DIR=/tmp/batch-glb-placement-fixtures`. Pass the same environment variable to the Node command above. Without fixtures, that test is explicitly skipped.

For a Blender round trip, also set `APARTMENT_EXPORT_FIXTURE_DIR=/tmp/apartment-scene-export-tests` on the Node test command, then run:

```sh
APARTMENT_EXPORT_FIXTURE_DIR=/tmp/apartment-scene-export-tests \
  /Applications/Blender.app/Contents/MacOS/Blender --background --factory-startup \
  --python-exit-code 1 --python pages/3d-Apartment-Tour/tests/verify_blender_export.py
```

This validates the exported demo's object pivots, transformed vertices, and materials inside Blender, then creates `textured-test.glb`. For the browser texture check, import that fixture, set Position to `(2, 1.25, -1)`, Rotation to `(0, 30, 0)` degrees, and Scale to `(1.5, 1.5, 1.5)`. Save it and rerun the Blender command with `APARTMENT_BROWSER_EXPORT` pointing to the download. The check verifies its transforms, UVs, and embedded image pixels.

History tests cover complete drags, move/scale/rotation round trips, redo branching, batch Restore, removed models, and the history limit. Export tests cover saved-scene reimport, model-only snapshots, hidden objects, hierarchy, live-scene integrity, and invalid metadata. Browser checks cover desktop/mobile rendering, all 19 demo assets, import/save/reopen, selection, object positions/restoration, visibility, and help. The root website's full build is not needed to preview this page.

Construction tests cover grid/axis snapping, concave slabs, invalid outlines, solid volumes and normals, mitered wall joins, dimensions/pivots, creation history cleanup and GLB reimport. With `APARTMENT_EXPORT_FIXTURE_DIR` set, they also create `drawn-room.glb`. Verify that file inside Blender with:

```sh
APARTMENT_EXPORT_FIXTURE_DIR=/tmp/apartment-scene-export-tests \
  /Applications/Blender.app/Contents/MacOS/Blender --background --factory-startup \
  --python-exit-code 1 --python pages/3d-Apartment-Tour/tests/verify_blender_construction.py
```

For the optional browser check, draw a closed four-wall room with 0.25 m thick, 3.2 m high walls and a 0.15 m floor at level 0. Move Wall 1 to Y=0.5 and set its Y scale to 1.2, then save. Pass the download path as `APARTMENT_DRAWN_BROWSER_EXPORT` to the same Blender command.

Furniture tests load all 13 real GLBs and check previews, measured dimensions, floor contact, independent copies and resource ownership, unique names, selected raised floors, concave floors, undo/redo and GLB round trips. Browser checks cover search/categories, empty results, adding to the demo or a new scene, handle dragging, duplicates, saving/reopening and the mobile catalogue layout.
