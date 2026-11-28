// Real browser touch input (CDP), responsive geometry, and keyboard viewport regression checks.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { mkdir } = require('node:fs/promises');
const { chromium } = require(process.env.BATCH_SORT_PLAYWRIGHT || 'playwright');
const url = process.env.BATCH_SORT_URL || 'http://localhost:3000/pages/Batch_Image_Manger/';
const executablePath = process.env.BATCH_SORT_BROWSER || undefined;
const art = (name='portrait.svg') => ({ name, mimeType: 'image/svg+xml', buffer:Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="800" height="1200"><rect width="800" height="1200" fill="#142a3f"/><circle cx="550" cy="280" r="150" fill="#a985df"/><path d="M0 1000 340 450 800 1200H0Z" fill="#4d8390"/></svg>') });
async function browser(t) {
    const b=await chromium.launch({headless:true,executablePath});t.after(()=>b.close());return b;
}
async function pageFor(t,b,viewport) {
    const page=await b.newPage({viewport,hasTouch:true,isMobile:viewport.width<1100,deviceScaleFactor:2});
    const errors=[];page.on('pageerror',e=>errors.push(e.message));t.after(()=>assert.deepEqual(errors,[]));
    await page.goto(url);await page.waitForFunction(()=>document.querySelector('#export-btn').disabled);return page;
}
async function ready(page) { await page.waitForFunction(()=>!document.querySelector('#preview-frame').hidden&&document.querySelector('#preview-progress').hidden); }
async function selectTool(page,tool) { await page.locator(`#tab-${tool}`).tap(); }
async function touch(cdp,type,points=[]) { await cdp.send('Input.dispatchTouchEvent',{type,touchPoints:points.map((p,i)=>({id:i,x:p[0],y:p[1],radiusX:4,radiusY:4,force:1}))}); }
async function drag(cdp,page,from,to,cancel=false) {
    await touch(cdp,'touchStart',[from]);
    for(let i=1;i<=6;i++){await touch(cdp,'touchMove',[[from[0]+(to[0]-from[0])*i/6,from[1]+(to[1]-from[1])*i/6]]);await page.waitForTimeout(20);}
    await touch(cdp,cancel?'touchCancel':'touchEnd');
}
async function pinch(cdp,page,x,y,from=25,to=80) {
    await touch(cdp,'touchStart',[[x-from,y],[x+from,y]]);
    for(let i=1;i<=6;i++){const d=from+(to-from)*i/6;await touch(cdp,'touchMove',[[x-d,y],[x+d,y]]);await page.waitForTimeout(20);}
    await touch(cdp,'touchEnd');
}

test('slim phones, landscape, tablets and touch laptops retain visible previews, accessible controls, and no horizontal overflow', async t=>{
    const b=await browser(t);await mkdir('/tmp/batch-touch-screenshots',{recursive:true});
    for(const [width,height] of [[280,653],[320,568],[360,640],[390,844],[568,320],[667,375],[844,390],[768,1024],[820,1180],[1024,768],[1440,900]]){
        const p=await pageFor(t,b,{width,height});await p.locator('#photo-upload').setInputFiles([art(),art('second.svg')]);await ready(p);
        for(const tool of ['upload','organise','edit','resize','export']){
            await selectTool(p,tool);
            const layout=await p.evaluate(()=>{const box=s=>{const e=document.querySelector(s),r=e.getBoundingClientRect();return {left:r.left,right:r.right,top:r.top,bottom:r.bottom,width:r.width,height:r.height,overflow:e.scrollWidth>e.clientWidth+1}};return {width:innerWidth,height:innerHeight,pageWidth:document.documentElement.scrollWidth,pageHeight:document.documentElement.scrollHeight,preview:box('#preview-stage'),toolbar:box('.preview-toolbar'),export:box('#export-btn'),tools:box('.tools-scroll')}});
            assert.equal(layout.pageWidth,width,`${width} ${tool} page width`);assert.equal(layout.pageHeight,height,`${width} ${tool} page height`);
            assert.ok(layout.preview.height>=70,`${width}×${height} preview ${layout.preview.height}`);
            assert.equal(layout.toolbar.overflow,false,`${width} toolbar`);assert.ok(layout.tools.height>=45,`${width} tools ${layout.tools.height}`);
            assert.ok(layout.export.bottom<=height&&layout.export.right<=width,`${width} export visible`);
            assert.ok(layout.export.height>=44);
            assert.equal(await p.locator('#export-btn').evaluate(e=>e.scrollWidth<=e.clientWidth+1),true,`${width} export text fits`);
        }
        await selectTool(p,'organise');await p.locator('#filename-prefix').scrollIntoViewIfNeeded();
        assert.ok((await p.locator('#filename-prefix').boundingBox()).width>=60,`${width} prefix usable`);
        await p.locator('#filename-prefix').fill('Holiday_');assert.equal(await p.locator('#filename-prefix').inputValue(),'Holiday_');
        await selectTool(p,'edit');
        await p.screenshot({path:`/tmp/batch-touch-screenshots/touch-${width}x${height}.png`});
        await p.close();
    }
});

test('native touch supports pinch zoom, panning, double-tap fit, compare dragging and filmstrip swiping',async t=>{
    const b=await browser(t),p=await pageFor(t,b,{width:390,height:844}),cdp=await p.context().newCDPSession(p);
    await p.locator('#photo-upload').setInputFiles(Array.from({length:60},(_,i)=>art(`Image ${String(i).padStart(2,'0')}.svg`)));await ready(p);
    const stage=await p.locator('#preview-stage').boundingBox(),x=stage.x+stage.width/2,y=stage.y+stage.height/2;
    const scale=async()=>parseInt(await p.locator('#zoom-fit').innerText(),10);
    const fitted=await scale();await pinch(cdp,p,x,y);assert.ok(await scale()>fitted*2);
    const originalTransform=await p.locator('#preview-frame').evaluate(e=>e.style.transform);await drag(cdp,p,[x,y],[x+40,y+35]);
    assert.notEqual(await p.locator('#preview-frame').evaluate(e=>e.style.transform),originalTransform,'one finger pans after pinch');
    await p.touchscreen.tap(x,y);await p.waitForTimeout(60);await p.touchscreen.tap(x,y);assert.equal(await scale(),fitted,'double tap restores fit');
    await p.locator('[data-preview-mode="compare"]').tap();
    const frame=await p.locator('#preview-frame').boundingBox();await drag(cdp,p,[frame.x+frame.width*.5,y],[frame.x+frame.width*.75,y]);assert.ok(Number(await p.locator('#compare-divider').inputValue())>=72);
    await pinch(cdp,p,x,y);assert.ok(await scale()>fitted*2,'compare mode also supports pinch');
    await p.locator('#preview-view-toggle').tap();
    for(const id of ['zoom-in','zoom-out','zoom-actual','zoom-fit','preview-fullscreen']) {const box=await p.locator(`#${id}`).boundingBox();assert.ok(box.width>=44&&box.height>=44,`${id} touch target`);}
    await p.locator('#zoom-fit').tap();assert.equal(await scale(),fitted);
    const strip=await p.locator('#filmstrip').boundingBox();await drag(cdp,p,[strip.x+strip.width-15,strip.y+22],[strip.x+15,strip.y+22]);
    await p.waitForFunction(()=>document.querySelector('#filmstrip').scrollLeft>50);
    await p.locator('#preview-view-toggle').tap();await p.locator('#preview-fullscreen').tap();await p.waitForFunction(()=>!!document.fullscreenElement||document.querySelector('#preview-panel').classList.contains('preview-expanded'));
    // The same fullscreen action remains reachable when the panel changes width.
    if(await p.locator('#preview-view-toggle').isVisible())await p.locator('#preview-view-toggle').tap();
    await p.locator('#preview-fullscreen').tap();await p.waitForFunction(()=>!document.fullscreenElement&&!document.querySelector('#preview-panel').classList.contains('preview-expanded'));
});

test('all image-tool dialogs fit 280px screens and their actions remain touch accessible',async t=>{
    const b=await browser(t),p=await pageFor(t,b,{width:280,height:653});await p.locator('#photo-upload').setInputFiles([art(),art('second.svg')]);await ready(p);
    for(const [tool,trigger,popup] of [['export','open-grid-modal-btn','grid-popup'],['organise','open-sort-modal-btn','sort-popup'],['organise','open-reorder-modal-btn','reorder-popup'],['resize','open-downscale-modal-btn','downscale-popup'],['resize','open-upscale-modal-btn','upscale-popup'],['resize','open-crop-modal-btn','crop-popup'],['upload','open-colour-match-modal-btn','colour-match-popup']]){
        await selectTool(p,tool);await p.locator(`#${trigger}`).tap();await p.locator(`#${popup}`).waitFor({state:'visible'});
        const layout=await p.locator(`#${popup} .popup-card`).evaluate(e=>{const r=e.getBoundingClientRect();return {left:r.left,right:r.right,bottom:r.bottom,width:e.clientWidth,scroll:e.scrollWidth}});
        assert.ok(layout.left>=0&&layout.right<=280,`${popup} outside screen`);assert.ok(layout.bottom<=653,`${popup} below screen`);assert.ok(layout.scroll<=layout.width+1,`${popup}: ${layout.scroll} > ${layout.width}`);
        const close=p.locator(`#${popup} .popup-close-btn`);const box=await close.boundingBox();assert.ok(box.width>=44&&box.height>=44,`${popup} close target`);await close.tap();
    }
});

test('touch crop respects cancellation, locks aspect ratio, and adapts after orientation changes',async t=>{
    const b=await browser(t),p=await pageFor(t,b,{width:320,height:568}),cdp=await p.context().newCDPSession(p);await p.locator('#photo-upload').setInputFiles(art());await ready(p);
    await selectTool(p,'resize');await p.locator('#open-crop-modal-btn').tap();await p.locator('#crop-aspect-ratio').selectOption('1:1');await p.locator('#crop-canvas').scrollIntoViewIfNeeded();
    let box=await p.locator('#crop-canvas').boundingBox();await drag(cdp,p,[box.x+box.width*.15,box.y+box.height*.15],[box.x+box.width*.7,box.y+box.height*.6],true);
    assert.equal(await p.locator('#crop-undo-btn').isVisible(),false,'cancelled touch never applies a crop');
    await p.setViewportSize({width:568,height:320});await p.waitForTimeout(200);await p.locator('#crop-canvas').scrollIntoViewIfNeeded();box=await p.locator('#crop-canvas').boundingBox();
    assert.ok(box.x>=0&&box.x+box.width<=568&&box.height>50);
    await drag(cdp,p,[box.x+box.width*.15,box.y+box.height*.15],[box.x+box.width*.7,box.y+box.height*.6]);
    await p.locator('#crop-undo-btn').waitFor({state:'visible'});await p.locator('#crop-finish-btn').tap();await ready(p);
    const dimensions=await p.locator('#target-dimensions').innerText();const values=dimensions.replaceAll(',','').split(' × ').map(Number);assert.ok(Math.abs(values[0]-values[1])<=1);assert.ok(values[0]>50&&values[0]<800);
});

test('the virtual keyboard keeps focused naming and image fields in the visible viewport',async t=>{
    const b=await browser(t),p=await pageFor(t,b,{width:390,height:844});await p.locator('#photo-upload').setInputFiles(art());await ready(p);await selectTool(p,'organise');
    async function keyboard(open){await p.evaluate(open=>{Object.defineProperty(visualViewport,'height',{configurable:true,get:()=>open?350:844});visualViewport.dispatchEvent(new Event('resize'));},open);await p.waitForTimeout(100);}
    await p.locator('#filename-prefix').focus();await keyboard(true);assert.equal(await p.locator('#batch-app').getAttribute('data-editing-panel'),'tools');assert.equal(await p.locator('#preview-panel').isVisible(),false);
    let rect=await p.locator('#filename-prefix').boundingBox();assert.ok(rect.y>=0&&rect.y+rect.height<=350);await p.locator('#filename-prefix').fill('Touch_');await keyboard(false);await p.locator('#filename-prefix').blur();
    await p.locator('#current-image-details summary').tap();await p.locator('#new-folder-input').focus();await keyboard(true);assert.equal(await p.locator('#batch-app').getAttribute('data-editing-panel'),'preview');assert.equal(await p.locator('.tools-panel').isVisible(),false);
    rect=await p.locator('#new-folder-input').boundingBox();assert.ok(rect.y>=0&&rect.y+rect.height<=350);await p.locator('#new-folder-input').fill('Touch folder');await keyboard(false);await p.locator('#new-folder-input').blur();await p.locator('#add-folder-btn').tap();assert.equal(await p.locator('#folder-select').inputValue(),'Touch folder');
});
