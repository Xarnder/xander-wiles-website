// Run with the same BATCH_SORT_* environment variables as the other browser suites.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { readFile, mkdir } = require('node:fs/promises');
const path = require('node:path');
const { tmpdir } = require('node:os');
const { chromium } = require(process.env.BATCH_SORT_PLAYWRIGHT || 'playwright');
const URL = process.env.BATCH_SORT_URL || 'http://localhost:3000/pages/Batch_Image_Manger/';
const executablePath = process.env.BATCH_SORT_BROWSER || undefined;
const screenshots = process.env.BATCH_SCREENSHOTS || path.join(tmpdir(), 'batch-manager-screenshots');
const svg = (name, width = 320, height = 480, colour = '#9474cc') => ({ name, mimeType: 'image/svg+xml', buffer: Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}"><rect width="${width}" height="${height}" fill="#202c3e"/><circle cx="${width*.7}" cy="${height*.25}" r="${width*.2}" fill="${colour}"/><path d="M0 ${height*.8} ${width*.4} ${height*.4} ${width} ${height}H0Z" fill="#477782"/><path d="M0 ${height} ${width*.5} ${height*.6} ${width} ${height*.8}V${height}Z" fill="#192c3e"/></svg>`) });

async function session(t, viewport = { width: 1440, height: 900 }) {
    const browser = await chromium.launch({ headless: true, executablePath });
    t.after(() => browser.close());
    const page = await browser.newPage({ viewport });
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    await page.goto(URL);
    await page.waitForFunction(() => document.querySelector('#export-btn').disabled && document.querySelector('#upload-dropzone svg'));
    t.after(() => assert.deepEqual(errors, [], 'No uncaught browser errors'));
    return page;
}
async function ready(page) {
    await page.waitForFunction(() => !document.querySelector('#preview-frame').hidden && document.querySelector('#preview-progress').hidden);
}
async function tab(page, name) { await page.locator(`#tab-${name}`).click(); }
async function toggle(page, id, checked) {
    if (await page.locator(`#${id}`).isChecked() !== checked) await page.locator(`label[for="${id}"]`).click();
}
async function input(page, id, value) {
    await page.locator(`#${id}`).evaluate((el, value) => { el.value = value; el.dispatchEvent(new Event('input', { bubbles: true })); }, String(value));
}
async function download(page, selector) {
    const pending = page.waitForEvent('download');
    await page.locator(selector).click();
    const result = await pending;
    return { name: result.suggestedFilename(), bytes: await readFile(await result.path()) };
}
async function pixels(page, bytes) {
    return page.evaluate(async encoded => {
        const image = new Image(); image.src = `data:image/png;base64,${encoded}`; await image.decode();
        const c = document.createElement('canvas'); c.width = image.width; c.height = image.height; c.getContext('2d').drawImage(image,0,0);
        return { width: c.width, height: c.height, data: Array.from(c.getContext('2d').getImageData(0,0,c.width,c.height).data) };
    }, bytes.toString('base64'));
}
async function png(page, name, width=96, height=64, transparent=false) {
    const encoded = await page.evaluate(({width,height,transparent}) => {
        const c=document.createElement('canvas');c.width=width;c.height=height;const ctx=c.getContext('2d');
        if (!transparent) {ctx.fillStyle='#60789a';ctx.fillRect(0,0,width,height);}
        ctx.fillStyle='#d79f5f';ctx.fillRect(width/4,height/4,width/2,height/2);
        return c.toDataURL().split(',')[1];
    }, { width,height,transparent });
    return { name,mimeType:'image/png',buffer:Buffer.from(encoded,'base64') };
}

test('all adjustment controls affect pixels, resets restore them, and full-resolution downloads match the preview', async t => {
    const page = await session(t);
    await page.locator('#photo-upload').setInputFiles(await png(page,'landscape.png'));
    await ready(page); await tab(page,'edit');
    const snapshot = () => page.locator('#preview-canvas').evaluate(c => c.toDataURL());
    const baseline = await snapshot();
    for (const [id,value,reset] of [['exposure',50,0],['brightness',140,100],['contrast',140,100],['saturation',10,100],['hue',90,0],['warmth',70,0],['grayscale',100,0],['sepia',100,0],['blur',3,0]]) {
        await input(page,`${id}-slider`,value); await ready(page);
        assert.notEqual(await snapshot(),baseline,id);
        await page.locator(`[data-reset-slider="${id}-slider"]`).click(); await ready(page);
        assert.equal(await snapshot(),baseline,`${id} reset`);
        assert.equal(await page.locator(`#${id}-slider-number`).inputValue(),String(reset));
    }
    await page.locator('#brightness-slider-number').fill('145'); await ready(page);
    assert.equal(await page.locator('#brightness-slider').inputValue(),'145');
    await page.locator('#reset-adjustments-btn').click(); await ready(page);
    assert.equal(await snapshot(),baseline);
    await toggle(page,'add-padding-toggle',true); await input(page,'padding-px-input',12);
    await toggle(page,'padding-alpha-toggle',true);
    await toggle(page,'add-title-toggle',true);
    await page.locator('#title-mode-select').selectOption('add-space');
    await input(page,'header-height-slider',30);
    await toggle(page,'add-numbers-toggle',true); await input(page,'number-start-input',0);
    await input(page,'number-size-slider',12); await input(page,'number-offset-slider',2);
    await ready(page);
    const before = await page.locator('#preview-canvas').evaluate(c=>({width:c.width,height:c.height,data:Array.from(c.getContext('2d').getImageData(0,0,c.width,c.height).data)}));
    assert.equal(before.width,120); assert.equal(before.height,118);
    await tab(page,'export');
    const result = await download(page,'[data-action="download-current-btn"]');
    assert.deepEqual(await pixels(page,result.bytes),before);
    // Download immediately after changing settings, before the debounced preview finishes.
    await tab(page,'edit'); await input(page,'padding-px-input',20);
    await tab(page,'export');
    const latest = await download(page,'[data-action="download-current-btn"]');
    assert.equal(latest.bytes.readUInt32BE(16),136);
    assert.equal(latest.bytes.readUInt32BE(20),134);
    await ready(page);
    await page.evaluate(() => { window.previewWrites=0; new MutationObserver(m=>{window.previewWrites+=m.length}).observe(document.querySelector('#preview-canvas'),{attributes:true}); });
    for (const tool of ['upload','organise','edit','resize','export']) await tab(page,tool);
    assert.equal(await page.evaluate(()=>window.previewWrites),0,'Changing tools does not reprocess an image');
    assert.equal(await page.locator('#add-title-toggle').isChecked(),true);
    assert.equal(await page.locator('#padding-px-input').inputValue(),'20');
});

test('transparency, aspect presets, title modes, squircle and aligned before/after comparison', async t => {
    const page = await session(t);
    await page.locator('#photo-upload').setInputFiles(await png(page,'alpha.png',96,64,true));
    await ready(page);
    const corner = () => page.locator('#preview-canvas').evaluate(c=>Array.from(c.getContext('2d').getImageData(0,0,1,1).data));
    assert.equal((await corner())[3],0);
    await tab(page,'edit'); await input(page,'warmth-slider',80); await ready(page); assert.equal((await corner())[3],0,'Warmth preserves alpha'); await input(page,'warmth-slider',0);
    await tab(page,'edit'); await toggle(page,'fill-alpha-toggle',true); await ready(page);
    assert.deepEqual(await corner(),[255,255,255,255]);
    await toggle(page,'fill-alpha-toggle',false);
    await toggle(page,'add-padding-toggle',true); await input(page,'padding-px-input',10); await toggle(page,'padding-alpha-toggle',true);
    await tab(page,'resize'); await page.locator('[data-ratio="1:1"]').click(); await ready(page);
    assert.equal(await page.locator('#target-dimensions').innerText(),'116 × 116');
    await page.locator('[data-ratio="custom"]').click(); await page.locator('#padding-aspect-w').fill('2'); await page.locator('#padding-aspect-h').fill('1'); await ready(page);
    assert.equal(await page.locator('#target-dimensions').innerText(),'148 × 84');
    await page.locator('[data-ratio="original"]').click(); await ready(page);
    await page.locator('[data-preview-mode="compare"]').click();
    assert.equal(await page.locator('#preview-frame').getAttribute('data-mode'),'compare');
    const alignment=await page.evaluate(()=>{const c=document.querySelector('#compare-canvas');return {width:c.width,height:c.height,corner:c.getContext('2d').getImageData(0,0,1,1).data[3],centre:Array.from(c.getContext('2d').getImageData(58,42,1,1).data)}});
    assert.equal(alignment.width,116);assert.equal(alignment.height,84);assert.equal(alignment.corner,0);assert.deepEqual(alignment.centre,[215,159,95,255]);
    await input(page,'compare-divider',70);assert.equal(await page.locator('#preview-frame').evaluate(el=>el.style.getPropertyValue('--compare')),'70%');
    await page.locator('[data-preview-mode="original"]').click();assert.equal(await page.locator('#original-canvas').evaluate(c=>c.width),96);
    await page.locator('[data-preview-mode="edited"]').click(); await tab(page,'edit');
    await toggle(page,'add-title-toggle',true);
    for (const [mode,height] of [['bleed',84],['overlay',84],['add-space',144]]) {
        await page.locator('#title-mode-select').selectOption(mode);await ready(page);assert.equal(await page.locator('#preview-canvas').evaluate(c=>c.height),height,mode);
    }
    await toggle(page,'relative-size-toggle',true);await ready(page);assert.equal(await page.locator('#preview-canvas').evaluate(c=>c.height),90);
    await toggle(page,'add-title-toggle',false);await toggle(page,'add-padding-toggle',false);await toggle(page,'squircle-toggle',true);await ready(page);
    assert.equal((await corner())[3],0,'Squircle corners retain alpha');
    assert.equal(await page.locator('#preview-canvas').evaluate(c=>c.width===c.height),true);
    await page.locator('[data-squircle-color="#FFFFFF"]').click();await ready(page);
    await tab(page,'export');
    const output=await download(page,'#export-btn');assert.equal((await pixels(page,output.bytes)).data[3],0);
});

test('append, quoted CSV, filename modes, folders, keyboard reorder, and clearing preserve the right state', async t => {
    const page=await session(t);
    await page.locator('#photo-upload').setInputFiles([svg('A.svg'),svg('Beach, dusk.svg')]);await ready(page);
    await page.locator('#append-upload-toggle').check();await page.locator('#photo-upload').setInputFiles([svg('C.svg')]);await ready(page);
    assert.equal(await page.locator('#loaded-count').innerText(),'3 images');
    await page.locator('#csv-upload').setInputFiles({name:'map.csv',mimeType:'text/csv',buffer:Buffer.from('ID,Name,Category\n1,"Beach, dusk",Trips/Coast\n2,A,Keep')});
    await page.waitForFunction(()=>document.querySelector('#upload-status').textContent.includes('Matched 2'));
    await tab(page,'organise');await page.locator('#filename-mode-select').selectOption('sequential');await page.locator('#filename-base').fill('Photo');await page.locator('#filename-start-num').fill('0');await page.locator('#filename-spacing-select').selectOption('underscores');
    const output=await download(page,'#export-btn');
    const names=await page.evaluate(async encoded=>Object.values((await JSZip.loadAsync(encoded,{base64:true})).files).filter(f=>!f.dir).map(f=>f.name),output.bytes.toString('base64'));
    assert.deepEqual(names.sort(),['Keep/Photo_000.svg','Photo_002.svg','Trips/Coast/Photo_001.svg']);
    await page.locator('#image-jump').fill('2');await page.locator('#image-jump').press('Enter');await ready(page);
    assert.equal(await page.locator('#preview-filename').innerText(),'Beach, dusk.svg');
    await page.locator('#open-reorder-modal-btn').click();await page.getByRole('button',{name:'Move up: Beach, dusk.svg',exact:true}).click();await page.locator('#save-reorder-btn').click();await ready(page);
    assert.equal(await page.locator('#image-jump').inputValue(),'1');assert.equal(await page.locator('#preview-filename').innerText(),'Beach, dusk.svg');
    await page.locator('#current-image-details summary').click();await page.locator('#new-folder-input').fill('Favorites/Sea');await page.locator('#add-folder-btn').click();assert.equal(await page.locator('#folder-select').inputValue(),'Favorites/Sea');
    await page.locator('#title-input').fill('Ocean');await page.locator('#title-input').press('ArrowRight');assert.equal(await page.locator('#image-jump').inputValue(),'1');
    await tab(page,'upload');await page.locator('#csv-upload').setInputFiles({name:'bad.csv',mimeType:'text/csv',buffer:Buffer.from('ID,Name,Category\n1,"unclosed,Keep')});
    await page.waitForFunction(()=>document.querySelector('#upload-status').textContent.includes('Invalid CSV'));
    assert.equal(await page.locator('#folder-select').inputValue(),'Favorites/Sea');
    await page.locator('#clear-batch-btn').click();assert.equal(await page.locator('#loaded-count').innerText(),'0 images');assert.equal(await page.locator('#filename-base').inputValue(),'Photo');assert.equal(await page.locator('#export-btn').isDisabled(),true);
});

test('250 images stay virtualised, search and navigation work, and every file reaches the ZIP', async t => {
    const page=await session(t);
    const files=Array.from({length:250},(_,i)=>svg(`Image ${String(i+1).padStart(3,'0')}.svg`,i%3===0?480:320,i%3===1?320:480));
    await page.locator('#photo-upload').setInputFiles(files);await ready(page);
    assert.equal(await page.locator('#loaded-count').innerText(),'250 images');
    assert.ok(await page.locator('.thumbnail').count()<20);
    await page.locator('#image-jump').fill('250');await page.locator('#image-jump').press('Enter');await ready(page);
    assert.equal(await page.locator('#preview-filename').innerText(),'Image 250.svg');assert.equal(await page.locator('.thumbnail[aria-selected=true]').getAttribute('data-index'),'249');
    await tab(page,'organise');await page.locator('#image-search').fill('Image 125');assert.equal(await page.locator('.organise-item').count(),1);await page.locator('.organise-item').click();await ready(page);assert.equal(await page.locator('#image-jump').inputValue(),'125');
    const zip=await download(page,'#export-btn');
    const contents=await page.evaluate(async encoded=>{const z=await JSZip.loadAsync(encoded,{base64:true});const files=Object.values(z.files).filter(f=>!f.dir);return {count:files.length,first:await files[0].async('string')};},zip.bytes.toString('base64'));
    assert.equal(contents.count,250);assert.equal(contents.first,files[0].buffer.toString());
    await page.locator('#image-jump').evaluate(el=>el.blur());await page.keyboard.press('ArrowRight');await ready(page);assert.equal(await page.locator('#image-jump').inputValue(),'126');
    await page.keyboard.press('+');assert.notEqual(await page.locator('#zoom-fit').innerText(),'100%');await page.keyboard.press('f');
    await page.locator('#preview-fullscreen').click();await page.waitForFunction(()=>!!document.fullscreenElement||document.querySelector('#preview-panel').classList.contains('preview-expanded'));assert.equal(await page.evaluate(()=>!!document.fullscreenElement||document.querySelector('#preview-panel').classList.contains('preview-expanded')),true);await page.keyboard.press('Escape');
    await tab(page,'edit');await toggle(page,'add-padding-toggle',true);await input(page,'padding-px-input',14);
    await tab(page,'export');await page.locator('#export-format-select').selectOption('image/png');await ready(page);
    await page.evaluate(()=>{for(let i=0;i<15;i++){document.querySelector('#next-btn').click();const e=document.querySelector('#padding-px-input');e.value=20+i;e.dispatchEvent(new Event('input',{bubbles:true}));}});await ready(page);
    const state=await page.evaluate(()=>({name:document.querySelector('#preview-filename').textContent,dimensions:document.querySelector('#target-dimensions').textContent}));assert.equal(state.name,'Image 141.svg');assert.equal(state.dimensions,'388 × 548');
});

test('grid generation downloads a real grid; fast crop can undo; colour matching returns an image to the batch', async t => {
    const page=await session(t);
    const a=await png(page,'A.png',160,120);const b=await png(page,'B.png',120,160);
    await page.locator('#photo-upload').setInputFiles([a,b]);await ready(page);
    await page.locator('#open-grid-modal-btn').click();
    await page.locator('#grid-columns-input').fill('2');
    const grid=await download(page,'#generate-grid-btn');assert.match(grid.name,/\.png$/);assert.equal(grid.bytes.subarray(1,4).toString(),'PNG');assert.ok(grid.bytes.readUInt32BE(16)>160);
    await page.locator('#grid-popup .popup-close-btn').click();
    await tab(page,'upload');await page.locator('#photo-upload').setInputFiles(a);await ready(page);
    await tab(page,'resize');await page.locator('#open-crop-modal-btn').click();
    await page.waitForFunction(()=>document.querySelector('#crop-canvas').dataset.ready==='true');
    const box=await page.locator('#crop-canvas').boundingBox();await page.mouse.move(box.x+box.width*.2,box.y+box.height*.2);await page.mouse.down();await page.mouse.move(box.x+box.width*.7,box.y+box.height*.7,{steps:5});await page.mouse.up();
    await page.locator('#crop-undo-btn').waitFor({state:'visible'});await page.locator('#crop-undo-btn').click();await page.locator('#crop-finish-btn').click();await ready(page);assert.equal(await page.locator('#target-dimensions').innerText(),'160 × 120');
    await tab(page,'upload');await page.locator('#open-colour-match-modal-btn').click();await page.locator('#colour-reference-upload').setInputFiles(a);await page.locator('#colour-target-upload').setInputFiles(b);
    await page.waitForFunction(()=>!document.querySelector('#colour-match-send-btn').disabled);
    await page.locator('#colour-match-send-btn').click();await page.locator('#colour-match-popup').waitFor({state:'hidden'});await ready(page);assert.equal(await page.locator('#loaded-count').innerText(),'2 images');
});

test('mixed and damaged files, full-resolution output, and responsive layouts', async t => {
    const page=await session(t);
    await page.locator('#photo-upload').setInputFiles([svg('A.svg'),await png(page,'B.png',80,80),await png(page,'C.png',3200,2400,true)]);await ready(page);
    await tab(page,'export');await page.locator('#export-format-select').selectOption('image/png');
    await page.locator('#image-jump').fill('3');await page.locator('#image-jump').press('Enter');await ready(page);
    assert.equal(await page.locator('#target-dimensions').innerText(),'3,200 × 2,400');
    assert.ok(await page.locator('#preview-canvas').evaluate(c=>c.width<=2048));
    const output=await download(page,'[data-action="download-current-btn"]');assert.equal(output.bytes.readUInt32BE(16),3200);assert.equal(output.bytes.readUInt32BE(20),2400);
    await tab(page,'upload');await page.locator('#photo-upload').setInputFiles([{name:'bad.png',mimeType:'image/png',buffer:Buffer.from('broken')},svg('working.svg')]);
    await page.locator('#preview-error').waitFor({state:'visible'});await tab(page,'export');await page.locator('#export-format-select').selectOption('image/png');
    const partial=await download(page,'#export-btn');assert.match(await page.locator('#export-status').innerText(),/1 skipped/);const entries=await page.evaluate(async encoded=>Object.values((await JSZip.loadAsync(encoded,{base64:true})).files).filter(f=>!f.dir).map(f=>f.name),partial.bytes.toString('base64'));assert.deepEqual(entries,['working.png']);
    await tab(page,'upload');await page.locator('#photo-upload').setInputFiles([svg('01 landscape.svg',1200,800),svg('02 portrait.svg',800,1200),svg('03 square.svg',800,800)]);await ready(page);
    await page.locator('#image-jump').fill('2');await page.locator('#image-jump').press('Enter');await ready(page);await tab(page,'edit');
    await mkdir(screenshots,{recursive:true});
    for(const viewport of [{width:1920,height:1080},{width:1440,height:900},{width:1280,height:720},{width:820,height:1180},{width:390,height:844}]){
        await page.setViewportSize(viewport);await page.waitForTimeout(300);
        const layout=await page.evaluate(()=>{const settings=document.querySelector('.tools-scroll');const preview=document.querySelector('.preview-stage').getBoundingClientRect();return {scrollWidth:document.documentElement.scrollWidth,width:innerWidth,height:document.documentElement.scrollHeight,viewport:innerHeight,settingsScrollable:settings.scrollHeight>settings.clientHeight,preview:{width:preview.width,height:preview.height},canvas:document.querySelector('#preview-frame').getBoundingClientRect().toJSON()};});
        assert.equal(layout.scrollWidth,layout.width);assert.equal(layout.height,layout.viewport);assert.ok(layout.preview.width>200);assert.ok(layout.preview.height>100);assert.ok(layout.settingsScrollable);
        await page.screenshot({path:path.join(screenshots,`workspace-${viewport.width}x${viewport.height}.png`)});
    }
    await page.locator('#toggle-tools').click();assert.equal(await page.locator('#toggle-tools').getAttribute('aria-expanded'),'false');await tab(page,'export');assert.equal(await page.locator('#toggle-tools').getAttribute('aria-expanded'),'true');
    assert.equal(await page.locator('#export-btn').isVisible(),true);
});

function onePagePDF() {
    const stream='0.25 0.5 0.75 rg 0 0 100 80 re f';
    const objects=['<< /Type /Catalog /Pages 2 0 R >>','<< /Type /Pages /Kids [3 0 R] /Count 1 >>','<< /Type /Page /Parent 2 0 R /MediaBox [0 0 100 80] /Resources << >> /Contents 4 0 R >>',`<< /Length ${stream.length} >>\nstream\n${stream}\nendstream`];
    let document='%PDF-1.4\n';const offsets=[0];
    objects.forEach((object,i)=>{offsets.push(Buffer.byteLength(document));document+=`${i+1} 0 obj\n${object}\nendobj\n`;});
    const start=Buffer.byteLength(document);document+=`xref\n0 5\n0000000000 65535 f \n${offsets.slice(1).map(n=>`${String(n).padStart(10,'0')} 00000 n \n`).join('')}trailer\n<< /Size 5 /Root 1 0 R >>\nstartxref\n${start}\n%%EOF`;
    return {name:'document.pdf',mimeType:'application/pdf',buffer:Buffer.from(document)};
}

test('PDF conversion, drop importing, unsupported files, and empty folders do not lose the current batch', async t => {
    const page=await session(t);
    await page.locator('#photo-upload').setInputFiles(onePagePDF());await page.locator('#pdf-conversion-popup').waitFor({state:'visible'});await page.locator('#start-pdf-conversion-btn').click();await page.locator('#pdf-conversion-popup').waitFor({state:'hidden'});await ready(page);
    assert.equal(await page.locator('#target-dimensions').innerText(),'200 × 160');
    // The conversion action resets for a second PDF in the same session.
    await page.locator('#append-upload-toggle').check();await page.locator('#photo-upload').setInputFiles(onePagePDF());await page.locator('#pdf-conversion-popup').waitFor({state:'visible'});assert.equal(await page.locator('#start-pdf-conversion-btn').isDisabled(),false);await page.locator('#skip-pdf-btn').click();
    const transfer=await page.evaluateHandle(()=>{const data=new DataTransfer();data.items.add(new File(['<svg xmlns="http://www.w3.org/2000/svg" width="60" height="40"><rect width="60" height="40" fill="teal"/></svg>'],'dropped.svg',{type:'image/svg+xml'}));return data;});
    await page.locator('#upload-dropzone').dispatchEvent('drop',{dataTransfer:transfer});await page.waitForFunction(()=>document.querySelector('#loaded-count').textContent==='2 images');
    await page.locator('#photo-upload').setInputFiles({name:'notes.txt',mimeType:'text/plain',buffer:Buffer.from('unsupported')});assert.match(await page.locator('#upload-status').innerText(),/No supported/);assert.equal(await page.locator('#loaded-count').innerText(),'2 images');
    await page.locator('#directory-upload').dispatchEvent('change');assert.match(await page.locator('#upload-status').innerText(),/contains no files/);assert.equal(await page.locator('#loaded-count').innerText(),'2 images');
});

test('PNG, JPEG, WebP, JPEG XL and original export keep their real formats; unsupported encoding is explicit', async t => {
    const page=await session(t);
    const file=await png(page,'photo.png',24,16);
    await page.locator('#photo-upload').setInputFiles(file);await ready(page);await tab(page,'export');
    for(const [format,signature] of [['image/png','PNG'],['image/jpeg','JPEG'],['image/webp','WEBP'],['image/jxl','JXL']]){
        await page.locator('#export-format-select').selectOption(format);
        const output=await download(page,'#export-btn');
        if(signature==='PNG')assert.equal(output.bytes.subarray(1,4).toString(),'PNG');
        if(signature==='JPEG')assert.equal(output.bytes.subarray(0,2).toString('hex'),'ffd8');
        if(signature==='WEBP')assert.equal(output.bytes.subarray(8,12).toString(),'WEBP');
        if(signature==='JXL'){
            assert.ok(output.bytes.subarray(0,2).toString('hex')==='ff0a'||output.bytes.subarray(4,8).toString()==='JXL ');
            await tab(page,'upload');await page.locator('#photo-upload').setInputFiles({name:'roundtrip.jxl',mimeType:'image/jxl',buffer:output.bytes});await ready(page);assert.equal(await page.locator('#source-dimensions').innerText(),'24 × 16');await tab(page,'export');
        }
        assert.equal(await page.locator('#main-quality-wrapper').isVisible(),format!=='image/png');
    }
    await page.locator('#export-format-select').selectOption('original');assert.equal(await page.locator('#main-quality-wrapper').isVisible(),false);
    await tab(page,'upload');await page.locator('#photo-upload').setInputFiles(file);await tab(page,'export');const original=await download(page,'#export-btn');assert.deepEqual(original.bytes,file.buffer);
    const avif=await page.locator('#export-format-select option[value="image/avif"]').isDisabled();
    if(avif)assert.match(await page.locator('#export-format-select option[value="image/avif"]').innerText(),/unavailable/);
});

test('panel resizing and interface preferences persist without persisting uploaded images', async t => {
    const page=await session(t);
    await page.locator('#photo-upload').setInputFiles(svg('example.svg'));await ready(page);await tab(page,'resize');
    await page.locator('#panel-divider').focus();await page.keyboard.press('ArrowRight');assert.equal(await page.locator('#panel-divider').getAttribute('aria-valuenow'),'42');
    await page.locator('[data-preview-mode="compare"]').click();await page.locator('#downscale-card summary').click();
    await page.waitForFunction(()=>localStorage.getItem('batch-workspace:card:downscale-card')==='false');
    await page.reload();await page.waitForFunction(()=>document.querySelector('#tab-resize').getAttribute('aria-selected')==='true');
    assert.equal(await page.locator('#loaded-count').innerText(),'0 images');assert.equal(await page.locator('#panel-divider').getAttribute('aria-valuenow'),'42');assert.equal(await page.locator('[data-preview-mode="compare"]').getAttribute('aria-pressed'),'true');assert.equal(await page.locator('#downscale-card').evaluate(el=>el.open),false);
});

test('mixed aspect ratios stay locked during downscale, damaged files are skipped, and percentage-sized SVGs use their viewBox', async t => {
    const page=await session(t);
    const landscape=await png(page,'landscape.png',160,80), portrait=await png(page,'portrait.png',80,160);
    await page.locator('#photo-upload').setInputFiles([{name:'broken.png',mimeType:'image/png',buffer:Buffer.from('broken')},landscape,portrait]);
    await page.locator('#preview-error').waitFor({state:'visible'});await tab(page,'resize');await page.locator('#open-downscale-modal-btn').click();
    await page.locator('#downscale-width-input').fill('40');await page.locator('#downscale-height-input').fill('40');
    const zip=await download(page,'#downscale-generate-btn');
    const sizes=await page.evaluate(async encoded=>{const z=await JSZip.loadAsync(encoded,{base64:true});return Promise.all(Object.values(z.files).filter(f=>!f.dir).map(async f=>{const bytes=await f.async('uint8array');const view=new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength);return [f.name,view.getUint32(16),view.getUint32(20)];}));},zip.bytes.toString('base64'));
    assert.deepEqual(sizes.map(([,w,h])=>[w,h]),[[40,20],[20,40]]);assert.match(await page.locator('#downscale-status').innerText(),/1 skipped/);
    await page.locator('#downscale-popup .popup-close-btn').click();await tab(page,'upload');
    await page.locator('#photo-upload').setInputFiles({name:'percentage.svg',mimeType:'image/svg+xml',buffer:Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="100%" viewBox="0 0 340 265"><rect width="340" height="265" fill="teal"/></svg>')});await ready(page);assert.equal(await page.locator('#source-dimensions').innerText(),'340 × 265');
});
