// Verify the browser-painted preview, not just its backing canvas or selected button.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { chromium } = require(process.env.BATCH_SORT_PLAYWRIGHT || 'playwright');
const url = process.env.BATCH_SORT_URL || 'http://localhost:3000/pages/Batch_Image_Manger/';
const executablePath = process.env.BATCH_SORT_BROWSER || undefined;

async function session(t, touch = false) {
    const browser = await chromium.launch({ headless: true, executablePath });
    t.after(() => browser.close());
    const page = await browser.newPage({ viewport: touch ? { width: 320, height: 568 } : { width: 1440, height: 900 }, hasTouch: touch, isMobile: touch });
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    t.after(() => assert.deepEqual(errors, [], 'No uncaught browser errors'));
    await page.goto(url);
    await page.waitForFunction(() => document.querySelector('#upload-dropzone svg'));
    return page;
}
async function ready(page) {
    await page.waitForFunction(() => !document.querySelector('#preview-frame').hidden && document.querySelector('#preview-progress').hidden);
    assert.equal(await page.locator('#preview-stage').getAttribute('aria-busy'), 'false');
}
async function fixture(page, name = 'alpha.png', colour = '#b04020', transparent = true) {
    const base64 = await page.evaluate(({ colour, transparent }) => {
        const c = document.createElement('canvas'); c.width = 400; c.height = 280;
        const ctx = c.getContext('2d');
        if (!transparent) { ctx.fillStyle = '#28486c'; ctx.fillRect(0, 0, 400, 280); }
        ctx.fillStyle = colour; ctx.fillRect(100, 60, 200, 140);
        ctx.globalAlpha = .4; ctx.fillRect(0, 220, 400, 60);
        return c.toDataURL().split(',')[1];
    }, { colour, transparent });
    return { name, mimeType: 'image/png', buffer: Buffer.from(base64, 'base64') };
}
async function control(page, id, value) {
    await page.locator(`#${id}`).evaluate((el, value) => {
        if (el.type === 'checkbox') el.checked = value;
        else el.value = String(value);
        el.dispatchEvent(new Event('input', { bubbles: true }));
    }, value);
}
async function mode(page, value, touch = false) {
    await page.locator(`[data-preview-mode="${value}"]`)[touch ? 'tap' : 'click']();
    assert.equal(await page.locator('#preview-frame').getAttribute('data-mode'), value);
    assert.equal(await page.locator('[data-preview-mode][aria-pressed=true]').count(), 1);
    assert.equal(await page.locator('[data-preview-mode][aria-pressed=true]').getAttribute('data-preview-mode'), value);
}
async function painted(page, points) {
    const screenshot = await page.locator('#preview-frame').screenshot();
    return page.evaluate(async ({ data, points }) => {
        const image = new Image(); image.src = `data:image/png;base64,${data}`; await image.decode();
        const canvas = document.createElement('canvas'); canvas.width = image.width; canvas.height = image.height;
        const ctx = canvas.getContext('2d'); ctx.drawImage(image, 0, 0);
        return points.map(([x, y]) => Array.from(ctx.getImageData(Math.floor(x * canvas.width), Math.floor(y * canvas.height), 1, 1).data));
    }, { data: screenshot.toString('base64'), points });
}
function closePixels(actual, expected) {
    // Fractional mobile scaling and the divider shadow can shift a channel by 1–2 levels.
    actual.forEach((pixel, i) => pixel.forEach((channel, j) => assert.ok(Math.abs(channel - expected[i][j]) <= 2, `Pixel ${i}, channel ${j}: ${channel} differs from ${expected[i][j]}`)));
}
const samples = [[.125, .5], [.375, .5], [.625, .5], [.875, .5], [.125, .9], [.875, .9]];

test('Original, Edited and Compare paint the correct opaque, translucent and transparent pixels', async t => {
    const page = await session(t);
    await page.locator('#photo-upload').setInputFiles(await fixture(page)); await ready(page);
    await control(page, 'fill-alpha-toggle', true);
    await control(page, 'brightness-slider', 145); await ready(page);
    await mode(page, 'original'); const original = await painted(page, samples);
    await mode(page, 'edited'); const edited = await painted(page, samples);
    original.forEach((pixel, i) => assert.notDeepEqual(pixel, edited[i], `Sample ${i} has a visible edit`));
    await mode(page, 'compare');
    assert.deepEqual(await painted(page, samples), [original[0], original[1], edited[2], edited[3], original[4], edited[5]]);

    const divider = page.locator('#compare-divider');
    await divider.focus(); await page.keyboard.press('Home');
    assert.deepEqual(await painted(page, samples), edited, '0% shows only the edited result');
    await page.keyboard.press('End');
    assert.deepEqual(await painted(page, samples), original, '100% shows only the original');
    const box = await page.locator('#preview-frame').boundingBox();
    await page.mouse.move(box.x + box.width - 2, box.y + box.height / 2); await page.mouse.down();
    await page.mouse.move(box.x + box.width * .5, box.y + box.height / 2, { steps: 8 }); await page.mouse.up();
    assert.equal(await divider.inputValue(), '50');
    assert.deepEqual(await painted(page, samples), [original[0], original[1], edited[2], edited[3], original[4], edited[5]]);

    // Transparent padding must use the same checkerboard on both sides, too.
    await control(page, 'fill-alpha-toggle', false); await control(page, 'brightness-slider', 100);
    await control(page, 'add-padding-toggle', true); await control(page, 'padding-px-input', 20);
    await control(page, 'padding-alpha-toggle', true); await ready(page);
    await mode(page, 'edited'); const unedited = await painted(page, samples);
    await mode(page, 'compare'); assert.deepEqual(await painted(page, samples), unedited);
});

test('keyboard mode selection wraps without changing images, and repeated toggles preserve edits', async t => {
    const page = await session(t);
    await page.locator('#photo-upload').setInputFiles([await fixture(page, 'A.png'), await fixture(page, 'B.png', '#20a050')]); await ready(page);
    await mode(page, 'original');
    const original = await page.locator('#original-canvas').evaluate(c => c.toDataURL());
    for (const [key, expected] of [['ArrowRight', 'edited'], ['ArrowRight', 'compare'], ['ArrowRight', 'original'], ['ArrowLeft', 'compare'], ['Home', 'original'], ['End', 'compare']]) {
        await page.keyboard.press(key);
        assert.equal(await page.locator('#preview-frame').getAttribute('data-mode'), expected);
        assert.equal(await page.locator('[data-preview-mode]:focus').getAttribute('data-preview-mode'), expected);
        assert.equal(await page.locator('#image-jump').inputValue(), '1', 'Mode arrows must not navigate the batch');
    }
    await control(page, 'brightness-slider', 150); await ready(page);
    const edited = await page.locator('#preview-canvas').evaluate(c => c.toDataURL());
    assert.equal(await page.locator('#original-canvas').evaluate(c => c.toDataURL()), original);
    assert.notEqual(edited, original);
    for (let i = 0; i < 4; i++) {
        for (const value of ['original', 'edited', 'compare']) await mode(page, value);
    }
    assert.equal(await page.locator('#preview-canvas').evaluate(c => c.toDataURL()), edited);
    assert.equal(await page.locator('#original-canvas').evaluate(c => c.toDataURL()), original);
    await page.locator('#compare-divider').focus(); await page.keyboard.press('ArrowRight');
    assert.equal(await page.locator('#compare-divider').inputValue(), '51');
    assert.equal(await page.locator('#image-jump').inputValue(), '1');
    await page.reload(); await page.waitForFunction(() => document.querySelector('#upload-dropzone svg'));
    assert.equal(await page.locator('[data-preview-mode=compare]').getAttribute('aria-pressed'), 'true');
    assert.equal(await page.locator('#preview-frame').isVisible(), false, 'Preference does not restore old image pixels');
});

test('delayed previews, rapid switches, errors and batch replacement never display a stale image', async t => {
    const page = await session(t);
    const first = await fixture(page, 'A-delayed.png', '#b04020', false);
    const second = await fixture(page, 'B-current.png', '#20a050', false);
    // Hold real image decodes so navigation can happen while processing is in flight.
    await page.evaluate(() => {
        const create = URL.createObjectURL.bind(URL);
        const descriptor = Object.getOwnPropertyDescriptor(HTMLImageElement.prototype, 'src');
        const delayed = new Set(); window.pendingPreviewLoads = [];
        URL.createObjectURL = blob => { const url = create(blob); if (blob.name === 'A-delayed.png') delayed.add(url); return url; };
        Object.defineProperty(HTMLImageElement.prototype, 'src', { ...descriptor, set(value) {
            if (delayed.has(value)) window.pendingPreviewLoads.push(() => descriptor.set.call(this, value));
            else descriptor.set.call(this, value);
        } });
        window.releasePreviewLoads = () => window.pendingPreviewLoads.splice(0).forEach(release => release());
    });
    await page.locator('#photo-upload').setInputFiles([first, second]);
    await page.waitForFunction(() => window.pendingPreviewLoads.length >= 2);
    await page.locator('#next-btn').click();
    await control(page, 'brightness-slider', 150);
    for (const value of ['compare', 'edited', 'original']) await mode(page, value);
    assert.equal(await page.locator('#preview-frame').isVisible(), false, 'Previous image stays hidden during navigation');
    await page.evaluate(() => window.releasePreviewLoads()); await ready(page);
    assert.equal(await page.locator('#preview-filename').innerText(), 'B-current.png');
    assert.equal(await page.locator('#preview-frame').getAttribute('data-mode'), 'original');
    assert.deepEqual(await page.locator('#original-canvas').evaluate(c => Array.from(c.getContext('2d').getImageData(200, 140, 1, 1).data)), [32, 160, 80, 255]);

    await page.locator('#photo-upload').setInputFiles(first);
    await page.waitForFunction(() => window.pendingPreviewLoads.length >= 2);
    await page.locator('#clear-batch-btn').click();
    assert.equal(await page.locator('#preview-stage').getAttribute('aria-busy'), 'false');
    await page.locator('#photo-upload').setInputFiles(second);
    await mode(page, 'compare'); await page.evaluate(() => window.releasePreviewLoads()); await ready(page);
    assert.equal(await page.locator('#preview-filename').innerText(), 'B-current.png');
    assert.equal(await page.locator('#preview-frame').getAttribute('data-mode'), 'compare');

    await page.locator('#photo-upload').setInputFiles([{ name: 'A-broken.png', mimeType: 'image/png', buffer: Buffer.from('invalid image') }, second]);
    await page.locator('#preview-error').waitFor({ state: 'visible' });
    for (const value of ['original', 'edited', 'compare']) { await mode(page, value); assert.equal(await page.locator('#preview-frame').isVisible(), false); }
    // Inspect immediately, before the next image has decoded.
    const pending = await page.evaluate(() => {
        document.querySelector('#next-btn').click();
        return { error: document.querySelector('#preview-error').hidden, busy: document.querySelector('#preview-stage').getAttribute('aria-busy') };
    });
    assert.deepEqual(pending, { error: true, busy: 'true' }); await ready(page);
    assert.equal(await page.locator('#preview-filename').innerText(), 'B-current.png');
});

test('cropping preserves the full Original and keeps Compare aligned with padding and titles', async t => {
    const page = await session(t);
    await page.locator('#photo-upload').setInputFiles(await fixture(page, 'crop.png', '#b04020', false)); await ready(page);
    const original = await page.locator('#original-canvas').evaluate(c => c.toDataURL());
    await page.locator('#tab-resize').click(); await page.locator('#open-crop-modal-btn').click();
    await page.waitForFunction(() => document.querySelector('#crop-canvas').dataset.ready === 'true');
    const box = await page.locator('#crop-canvas').boundingBox();
    await page.mouse.move(box.x + box.width * .1, box.y + box.height * .1); await page.mouse.down();
    await page.mouse.move(box.x + box.width * .7, box.y + box.height * .7, { steps: 8 }); await page.mouse.up();
    await page.locator('#crop-undo-btn').waitFor({ state: 'visible' }); await page.locator('#crop-finish-btn').click(); await ready(page);
    await page.locator('#tab-edit').click();
    await control(page, 'add-padding-toggle', true); await control(page, 'padding-px-input', 20); await control(page, 'padding-alpha-toggle', true);
    await control(page, 'add-title-toggle', true); await page.locator('#title-mode-select').selectOption('add-space'); await ready(page);
    await mode(page, 'original');
    assert.equal(await page.locator('#original-canvas').evaluate(c => c.toDataURL()), original, 'Original remains uncropped and unedited');
    await mode(page, 'compare');
    const data = await page.evaluate(() => {
        const before = document.querySelector('#compare-canvas'), after = document.querySelector('#preview-canvas');
        const a = before.getContext('2d').getImageData(0, 0, before.width, before.height).data;
        const b = after.getContext('2d').getImageData(0, 0, after.width, after.height).data;
        let matches = 0, sourcePixels = 0;
        for (let i = 0; i < a.length; i += 4) if (a[i + 3] === 255) {
            sourcePixels++;
            if (a[i] === b[i] && a[i + 1] === b[i + 1] && a[i + 2] === b[i + 2] && b[i + 3] === 255) matches++;
        }
        return { width: before.width, height: before.height, outputWidth: after.width, outputHeight: after.height, matches, sourcePixels };
    });
    assert.equal(data.width, data.outputWidth); assert.equal(data.height, data.outputHeight);
    assert.ok(data.sourcePixels > 10000); assert.ok(data.matches / data.sourcePixels > .98, 'The same cropped source pixels align across the divider');
    await mode(page, 'edited'); assert.equal(await page.locator('#preview-canvas').isVisible(), true);
});

test('touch mode toggles and comparison survive narrow layouts, cancelled drags and rotation', async t => {
    const page = await session(t, true);
    await page.locator('#photo-upload').setInputFiles(await fixture(page)); await ready(page);
    await control(page, 'fill-alpha-toggle', true); await ready(page);
    const points = [[.15, .65], [.85, .65]];
    await mode(page, 'original', true); const original = await painted(page, points);
    await mode(page, 'edited', true); const edited = await painted(page, points);
    await mode(page, 'compare', true); closePixels(await painted(page, points), [original[0], edited[1]]);
    const cdp = await page.context().newCDPSession(page);
    const box = await page.locator('#preview-frame').boundingBox();
    const point = x => [{ id: 0, x: box.x + box.width * x, y: box.y + box.height * .65, radiusX: 4, radiusY: 4, force: 1 }];
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: point(.5) });
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: point(.7) });
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchCancel', touchPoints: [] });
    const split = await page.locator('#compare-divider').inputValue(); assert.equal(split, '70');
    for (const viewport of [{ width: 568, height: 320 }, { width: 320, height: 568 }]) {
        await page.setViewportSize(viewport);
        await mode(page, 'original', true); const before = await painted(page, points);
        await mode(page, 'edited', true); const after = await painted(page, points);
        await mode(page, 'compare', true); closePixels(await painted(page, points), [before[0], after[1]]);
        assert.equal(await page.locator('#compare-divider').inputValue(), split);
        const frame = await page.locator('#preview-frame').boundingBox(), stage = await page.locator('#preview-stage').boundingBox();
        assert.ok(Math.abs(frame.width / frame.height - 400 / 280) < .01, 'Mode switches preserve the image aspect ratio');
        assert.ok(frame.x >= stage.x && frame.y >= stage.y && frame.x + frame.width <= stage.x + stage.width && frame.y + frame.height <= stage.y + stage.height, 'Rotated preview fits the stage');
        assert.equal(await page.locator('#preview-stage').evaluate(e => e.classList.contains('is-panning')), false);
    }
});
