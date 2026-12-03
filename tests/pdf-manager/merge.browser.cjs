// Start `npm run dev`, then run `node --test tests/pdf-manager/merge.browser.cjs`.
// Requires playwright and pdf-lib (1.17.1). Environment overrides allow external installs.
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { readFile } = require('node:fs/promises');
const path = require('node:path');
const { chromium } = require(process.env.PDF_MANAGER_PLAYWRIGHT || 'playwright');
const { PDFDocument, degrees, rgb } = require(process.env.PDF_MANAGER_PDF_LIB || 'pdf-lib');

let browser;
before(async () => {
    browser = await chromium.launch({ headless: true, executablePath: process.env.PDF_MANAGER_BROWSER || undefined });
});
after(async () => { await browser?.close(); });

async function openPage(t, viewport = { width: 1440, height: 1000 }) {
    const page = await browser.newPage({ viewport });
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    t.after(async () => {
        await page.close();
        assert.deepEqual(errors, [], 'No uncaught browser errors');
    });
    await page.goto(process.env.PDF_MANAGER_URL || 'http://localhost:3000/pages/PDF-Manger/');
    await page.waitForFunction(() => typeof PDFLib !== 'undefined' && typeof pdfjsLib !== 'undefined');
    return page;
}

async function fixture(name, labels, withForm = false) {
    const doc = await PDFDocument.create();
    for (const [index, label] of labels.entries()) {
        const page = doc.addPage([320 + index * 10, 480 + index * 10]);
        page.drawText(label, { x: 20, y: 400, size: 16, color: rgb(0, 0, 0) });
        if (index === 1) page.setRotation(degrees(90));
    }
    if (withForm) {
        const field = doc.getForm().createTextField('shared-field-name');
        field.setText(`${labels[0]} form value`);
        field.addToPage(doc.getPage(0), { x: 20, y: 300, width: 260, height: 24 });
    }
    return { name, mimeType: 'application/pdf', buffer: Buffer.from(await doc.save()) };
}

async function download(page, selector = '#btnMerge') {
    const pending = page.waitForEvent('download');
    await page.locator(selector).click();
    const result = await pending;
    const bytes = await readFile(await result.path());
    return { name: result.suggestedFilename(), bytes, doc: await PDFDocument.load(bytes) };
}

async function pageText(page, bytes) {
    return page.evaluate(async base64 => {
        const data = Uint8Array.from(atob(base64), char => char.charCodeAt(0));
        const doc = await pdfjsLib.getDocument({ data }).promise;
        try {
            const text = [];
            for (let i = 1; i <= doc.numPages; i++) {
                const content = await (await doc.getPage(i)).getTextContent();
                text.push(content.items.map(item => item.str).join(' '));
            }
            return text;
        } finally {
            await doc.destroy();
        }
    }, bytes.toString('base64'));
}

test('adds batches, reorders and removes files, and preserves page content, rotation and form values', async t => {
    const page = await openPage(t);
    assert.equal(await page.locator('#btnMerge').isDisabled(), true);
    const first = await fixture('First.PDF', ['First 1', 'First 2'], true);
    const second = await fixture('Second.pdf', ['Second'], true);
    const discard = await fixture('<discard>.pdf', ['Discard']);
    await page.locator('#mergeInput').setInputFiles([first, second, discard]);
    assert.equal(await page.locator('#mergeFileList li').count(), 3);
    await page.getByRole('button', { name: 'Move Second.pdf earlier', exact: true }).click();
    await page.getByRole('button', { name: 'Move Second.pdf later', exact: true }).click();
    await page.getByRole('button', { name: 'Move First.PDF later', exact: true }).click();
    await page.getByRole('button', { name: 'Remove <discard>.pdf', exact: true }).click();
    await page.locator('#mergeInput').setInputFiles(first);
    assert.equal(await page.locator('#mergeSummary').innerText(), '3 PDFs added');
    assert.equal(await page.locator('#mergeInput').inputValue(), '', 'Can select the same file again');

    const merged = await download(page);
    assert.equal(merged.name, 'combined.pdf');
    assert.equal(merged.doc.getPageCount(), 5);
    assert.deepEqual(merged.doc.getPages().map(p => [p.getWidth(), p.getHeight(), p.getRotation().angle]), [
        [320, 480, 0], [320, 480, 0], [330, 490, 90], [320, 480, 0], [330, 490, 90]
    ]);
    const text = await pageText(page, merged.bytes);
    assert.deepEqual(text.map(value => value.split(' form value')[0]), [
        'Second Second', 'First 1 First 1', 'First 2', 'First 1 First 1', 'First 2'
    ]);
    assert.match(text[0], /Second form value/);
    assert.match(text[1], /First 1 form value/);
    assert.equal(merged.doc.getForm().getFields().length, 0, 'Filled forms are flattened');
    assert.match(await page.locator('#mergeStatus').innerText(), /3 PDFs into 5 pages/);
    assert.equal(await page.locator('#btnMerge').isDisabled(), false);
    await page.locator('#btnClearMerge').click();
    assert.equal(await page.locator('#mergeFileList li').count(), 0);
    assert.equal(await page.locator('#btnMerge').isDisabled(), true);
});

test('combines a 100-document batch in order and locks the queue while processing', async t => {
    const page = await openPage(t);
    const files = await Promise.all(Array.from({ length: 100 }, (_, i) => fixture(`File ${i}.pdf`, [`Page ${i}`])));
    await page.locator('#mergeInput').setInputFiles(files);
    // Delay one read to inspect the real in-flight state without relying on timing.
    await page.evaluate(() => {
        const read = File.prototype.arrayBuffer;
        File.prototype.arrayBuffer = async function () {
            if (this.name === 'File 0.pdf') await new Promise(resolve => { window.resumeMerge = resolve; });
            return read.call(this);
        };
    });
    const pending = page.waitForEvent('download');
    await page.locator('#btnMerge').click();
    await page.waitForFunction(() => typeof window.resumeMerge === 'function');
    for (const id of ['mergeInput', 'btnAddPdfs', 'btnClearMerge', 'btnMerge']) {
        assert.equal(await page.locator(`#${id}`).isDisabled(), true);
    }
    assert.equal(await page.locator('#mergeFileList button:enabled').count(), 0);
    await page.evaluate(() => window.resumeMerge());
    const bytes = await readFile(await (await pending).path());
    assert.equal((await PDFDocument.load(bytes)).getPageCount(), 100);
    assert.deepEqual(await pageText(page, bytes), files.map((_, i) => `Page ${i}`));
    assert.equal(await page.locator('#btnAddPdfs').isDisabled(), false);
});

test('rejects non-PDFs and aborts corrupt or encrypted batches without downloading a partial result', async t => {
    const page = await openPage(t);
    const good = await fixture('Good.pdf', ['Good']);
    const bad = { name: 'Broken.pdf', mimeType: 'application/pdf', buffer: Buffer.from('not a PDF') };
    const downloads = [];
    page.on('download', result => downloads.push(result));
    await page.locator('#mergeInput').setInputFiles([{ name: 'notes.txt', mimeType: 'text/plain', buffer: Buffer.from('notes') }, good]);
    assert.equal(await page.locator('#mergeFileList li').count(), 0);
    assert.match(await page.locator('#mergeStatus').innerText(), /notes.txt.*not a PDF/);

    const locked = { name: 'Locked.pdf', mimeType: 'application/pdf', buffer: await readFile(path.join(__dirname, 'fixtures/locked.pdf')) };
    for (const [file, message] of [[bad, /Broken.pdf.*could not be read/], [locked, /Locked.pdf.*password-protected/]]) {
        await page.locator('#mergeInput').setInputFiles([good, file]);
        await page.locator('#btnMerge').click();
        await page.waitForFunction(() => document.getElementById('mergeStatus').textContent.includes('No combined PDF'));
        assert.match(await page.locator('#mergeStatus').innerText(), message);
        assert.equal(downloads.length, 0);
        assert.equal(await page.locator('#btnMerge').isDisabled(), false);
        await page.getByRole('button', { name: `Remove ${file.name}`, exact: true }).click();
        assert.equal(await page.locator('#btnMerge').isDisabled(), true);
        await page.locator('#btnClearMerge').click();
    }
    await page.locator('#mergeInput').setInputFiles([good, good]);
    const recovered = await download(page);
    assert.equal(recovered.doc.getPageCount(), 2);
});

test('keeps single-PDF culling usable and fits the merge controls on mobile', async t => {
    const page = await openPage(t, { width: 390, height: 844 });
    const original = await fixture('Original.pdf', ['Keep this', 'Remove this']);
    await page.locator('#pdfInput').setInputFiles(original);
    await page.waitForFunction(() => document.getElementById('pageIndicator').textContent === 'Page 1 / 2');
    await page.locator('#mergeInput').setInputFiles([original, await fixture('A very long document name that should wrap without pushing controls off the screen.pdf', ['Extra'])]);
    await page.locator('#btnAddPdfs').focus();
    await page.keyboard.press('x');
    await page.keyboard.press('ArrowRight');
    assert.equal(await page.locator('#countCulled').innerText(), '0');
    assert.equal(await page.locator('#pageIndicator').innerText(), 'Page 1 / 2');
    await page.locator('#btnMerge').scrollIntoViewIfNeeded();
    const bounds = await page.locator('#btnMerge').boundingBox();
    assert.ok(bounds.x >= 0 && bounds.x + bounds.width <= 390);
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth), false);
    await page.screenshot({ path: process.env.PDF_MANAGER_SCREENSHOT || '/tmp/pdf-manager-mobile.png', fullPage: true });

    await page.locator('#btnNext').click();
    await page.waitForFunction(() => document.getElementById('pageIndicator').textContent === 'Page 2 / 2');
    await page.keyboard.press('x'); // Culling shortcuts still work after clicking a culling control.
    assert.equal(await page.locator('#countCulled').innerText(), '1');
    const culled = await download(page, '#btnDownload');
    assert.equal(culled.name, 'Original_culled.pdf');
    assert.equal(culled.doc.getPageCount(), 1);
    assert.deepEqual(await pageText(page, culled.bytes), ['Keep this']);
    const merged = await download(page);
    assert.deepEqual(await pageText(page, merged.bytes), ['Keep this', 'Remove this', 'Extra']);
});
