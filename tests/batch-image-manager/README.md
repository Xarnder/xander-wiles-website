# Batch Image Manager regression coverage

The application lives in `pages/Batch_Image_Manger/` (the existing URL spelling is preserved). It is a buildless HTML/CSS/JavaScript page. Its shared navigation, JSZip, PDF.js, colour-transfer engine, bicubic upscaler, and fast-sort session remain in use.

## Feature inventory

| Area | Preserved functionality and current location |
| --- | --- |
| Upload | Individual images/SVGs, image/SVG folders, nested folder paths, CSV categorisation, PDF conversion and skip, Match Colour, and the local-processing privacy notice. Upload also offers append, clear, and directory drag-and-drop. |
| Organise | Reorder, Fast Sort, original names, prefix/suffix, drop original names, sequential base/start/digit padding, spacing, filename example, folders and CSV categories. The current-image disclosure below the preview retains editable titles, folder assignment, and new folders. |
| Title overlay | Add Title; bleed, overlay and added-space modes; font size; text/background colours; area height; offset; vertical position; top/bottom; auto-fit and relative sizing. |
| Number overlay | Enable, all four corners, offset, size, starting number (including zero), and colour. |
| Padding/backgrounds | Absolute/relative padding, slider and numeric inputs, target/custom aspect ratio, colour/alpha, transparency warnings, Perfect Squircle preview/colour/presets/inner/outer padding, and alpha fill with presets. The persistent canvas replaces the duplicate small padding preview. |
| Adjustments | Batch-wide exposure, brightness, contrast, saturation, hue, warmth, grayscale, sepia and blur; individual/all resets. Added numeric editing. These controls were batch-wide before the redesign. Titles, folders and crops remain image-specific. |
| Resize | Aspect fit presets/custom dimensions; downscale dimensions/megapixels, aspect lock, padding/stretch, naming, formats/compression, titles and folder preservation; bicubic upscale factors/custom dimensions/megapixels, progress, cancellation, safety caps and output options; per-image fast crop, aspect constraints, navigation, undo and finish. |
| Export | Original-byte passthrough, SVG, PNG, JPEG, WebP, AVIF when the browser can encode it, JPEG XL quality/effort/lossless; direct single-file and current-image downloads; multi-file ZIPs with collision-safe paths. Added an explicit folder-preservation control for the main export. |
| Grid | Source/category filtering, columns, title toggle, match-smallest, grouping, group borders, background, optional preview, megapixel warning/resize, progress, format/compression, download and open-in-tab. |
| Colour match | Reference/target files, Lab histogram transfer, strength, brightness, contrast, saturation, temperature, tint, gamma, comparison, resets, format/compression, direct download and send to manager. |
| Fast Sort | Directory discovery, stable keyboard destinations, nested folder rename/validation, assignment, skip, undo, resumable progress, original-byte downloads and filename-collision handling. |

## Workspace additions

- Five freely accessible tool tabs, a viewport-sized split workspace, independent settings scrolling, persistent actions, and an adjustable keyboard-accessible divider.
- Selected-file metadata, image-index entry, previous/next controls, zoom, fit, actual-size display, panning, fullscreen and keyboard shortcuts.
- Original/edited/comparison modes, with arrow/Home/End keyboard selection that does not navigate away from the image. Comparison uses the same canvas coordinates for padding/title expansion and retains source crop rectangles for alignment. Both halves are clipped independently so transparent and translucent originals cannot show edited pixels underneath; all modes share one transparency checkerboard. Comparison labels hide when they would obscure a small preview.
- Virtualised filmstrip with up to three thumbnail decoders and a bounded 120-thumbnail cache; searchable paginated organisation list.
- Selected-image preview debouncing and serial processing with stale-result rejection; two decoded source images retained at most. Display canvases are capped at 2048 pixels on their longest edge. Downloads render independently at full resolution.
- Interface-only local preferences: selected tab, split width, collapsed cards and preview mode. Uploaded file contents are never stored.
- Mobile preview above a scrollable/collapsible settings panel; persistent export action; accessible tab navigation, dialog focus handling, labels and reduced motion. Short landscape screens use a compact side-by-side layout.
- Container-aware View controls and image-property popovers preserve preview space on slim screens. Touch targets are at least 44 px for key actions, inputs use 16 px text on touch devices, and safe-area padding accommodates screen cutouts.
- Pointer-based pinch-to-zoom, one-finger panning, double-tap fit, a wide comparison drag target, native filmstrip swiping, and mouse/pen/touch cropping with cancellation and orientation handling.
- The visual viewport keeps focused controls reachable when the mobile keyboard opens; browser page zoom remains enabled.

## Running the checks

Start the repository server with `npm run dev`. With Playwright installed, run:

```sh
node --test tests/batch-image-manager/*.test.cjs tests/batch-image-manager/*.browser.cjs
```

The browser suites accept `BATCH_SORT_URL`, `BATCH_SORT_PLAYWRIGHT` (module path), and `BATCH_SORT_BROWSER` (browser executable path). `BATCH_SCREENSHOTS` selects the screenshot output directory; the default is `batch-manager-screenshots` inside the OS temporary directory. The tests do not alter real user images.

The 33 tests cover the original sorting/download regressions plus pixel changes/resets, preview/export pixel equality, immediate downloads while previews update, transparency, all title modes, relative sizing, numbering, aspect presets, squircle, CSV validation, naming, append/clear, reorder, 250 files and their ZIP contents, stale previews, crop undo, grid download, colour transfer, 3200 × 2400 input/output, damaged-file recovery, PDF conversion, file drops, PNG/JPEG/WebP/JPEG XL signatures and JPEG XL decoding, interface preferences, and mixed-aspect downscaling.

The preview suite samples browser screenshots to verify the actual painted Original, Edited and Compare views, including opaque, translucent and transparent pixels, both divider endpoints, mouse dragging, keyboard controls and touch. It also checks delayed image decoding during rapid mode/image changes, clearing and replacement, error recovery, unchanged originals after cropping, crop/padding/title alignment, cancelled touch gestures and rotation between 320 × 568 and 568 × 320.

Browser screenshots and viewport/overflow assertions cover 1920 × 1080, 1440 × 900, 1280 × 720, 820 × 1180 and 390 × 844. The supplied percentage-sized SVG was also imported and verified at 340 × 265.

The touch suite also checks 280 × 653, 320 × 568, 360 × 640, 390 × 844, 568 × 320, 667 × 375, 844 × 390, 768 × 1024, 820 × 1180, 1024 × 768 and 1440 × 900 with touch input enabled. It verifies every tool tab, button/text bounds, usable filename fields, all seven tool dialogs, native browser touch sequences for gestures/cropping, orientation changes, and simulated visual-viewport changes for the keyboard. Touch screenshots are written to `/tmp/batch-touch-screenshots`.

## Practical limits

- AVIF encoding depends on browser support; unavailable options are explicitly disabled. JPEG XL and PDF conversion use the existing client-side codec libraries, downloaded on demand. Image bytes stay local.
- Original/SVG export intentionally bypasses overlays and adjustments. The Edit tab explains this and offers a button to choose PNG for editing. Animated inputs become still images when rasterised; original-byte export preserves their original content.
- Verification used Chromium with emulated touch devices and native browser touch input events. Keyboard appearance was simulated through the visual viewport. Physical devices, native iOS sharing, platform download prompts, and other browser engines were not exercised.
- The shared navigation currently requests the unrelated missing `/pages/ALDESCA/favicon.svg` asset (404). The editor introduces no uncaught browser errors; the unrelated navigation files were not changed.
- This static page needs no build. The repository-wide build installs and rebuilds unrelated applications, so validation used the real development server and the focused regression suites.
