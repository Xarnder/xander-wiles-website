/* Presentation and navigation only. Image processing remains in script.js. */
window.BatchWorkspace = (() => {
    const paths = {
        layers: '<path d="m12 3 9 5-9 5-9-5 9-5Zm-9 9 9 5 9-5M3 16l9 5 9-5"/>',
        upload: '<path d="M12 16V3m-5 5 5-5 5 5M4 14v6h16v-6"/>',
        download: '<path d="M12 3v13m-5-5 5 5 5-5M4 16v5h16v-5"/>',
        folder: '<path d="M3 7V4h6l2 3h10v13H3V7Z"/>',
        sliders: '<path d="M3 6h6m4 0h8M3 12h11m4 0h3M3 18h3m4 0h11"/><circle cx="11" cy="6" r="2"/><circle cx="16" cy="12" r="2"/><circle cx="8" cy="18" r="2"/>',
        crop: '<path d="M6 2v16h16M2 6h16v16"/>',
        image: '<rect x="3" y="3" width="18" height="18" rx="3"/><circle cx="8" cy="8" r="1.5"/><path d="m3 17 5-5 4 4 4-6 5 7"/>',
        grid: '<rect x="3" y="3" width="7" height="7" rx="1"/><rect x="14" y="3" width="7" height="7" rx="1"/><rect x="3" y="14" width="7" height="7" rx="1"/><rect x="14" y="14" width="7" height="7" rx="1"/>',
        sparkles: '<path d="m12 3 3 6 6 3-6 3-3 6-3-6-6-3 6-3 3-6ZM20 2v4m-2-2h4"/>',
        lock: '<rect x="5" y="10" width="14" height="11" rx="2"/><path d="M8 10V7a4 4 0 0 1 8 0v3m4 6v2"/>',
        expand: '<path d="M8 3H3v5m13-5h5v5M3 16v5h5m13-5v5h-5"/>'
    };
    const $ = id => document.getElementById(id);
    const readPreference = (key, fallback) => { try { return JSON.parse(localStorage.getItem(`batch-workspace:${key}`)) ?? fallback; } catch { return fallback; } };
    const remember = (key, value) => { try { localStorage.setItem(`batch-workspace:${key}`, JSON.stringify(value)); } catch { /* Private browsing may disable storage. */ } };
    const sizeLabel = bytes => bytes < 1048576 ? `${(bytes / 1024).toFixed(1)} KB` : `${(bytes / 1048576).toFixed(1)} MB`;

    function mount(api) {
        document.querySelectorAll('[data-icon]').forEach(el => {
            el.innerHTML = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${paths[el.dataset.icon] || paths.image}</svg>`;
        });
        const headings = { upload: 'Upload images', organise: 'Organise your batch', edit: 'Edit settings', resize: 'Resize & crop', export: 'Export your images' };
        let activeTool = 'upload';
        let mode = readPreference('preview-mode', 'edited');
        if (!['original', 'edited', 'compare'].includes(mode)) mode = 'edited';
        let zoom = 'fit';
        let offset = { x: 0, y: 0 };
        let displayedFile = null;
        let dimensions = null;
        let lastFiles = [];
        let listPage = 0;
        const thumbCache = new Map();
        const thumbQueue = [];
        const thumbPending = new Set();
        let thumbWorkers = 0;
        const sourceCanvas = $('original-canvas');
        const comparisonCanvas = $('compare-canvas');
        const stage = $('preview-stage');
        const frame = $('preview-frame');
        const strip = $('filmstrip');
        const stripContent = $('filmstrip-content');
        const isMobile = () => matchMedia('(max-width: 767px)').matches;
        const compactLayout = () => isMobile() || matchMedia('(max-width: 1023px) and (max-height: 520px)').matches;
        const thumbStep = () => compactLayout() ? 56 : 82;
        const actionIDs = ['export-btn', 'open-grid-modal-btn', 'open-reorder-modal-btn', 'open-downscale-modal-btn', 'open-upscale-modal-btn', 'open-crop-modal-btn', 'open-sort-modal-btn', 'download-current-btn'];

        function setTool(tool, focus = false) {
            if (!headings[tool]) return;
            activeTool = tool;
            document.querySelectorAll('[data-tool]').forEach(button => {
                button.setAttribute('aria-selected', String(button.dataset.tool === tool));
                button.tabIndex = button.dataset.tool === tool ? 0 : -1;
            });
            Object.keys(headings).forEach(name => { $(`panel-${name}`).hidden = name !== tool; });
            $('tool-heading').textContent = headings[tool];
            $('editor-section').scrollTop = 0;
            if (focus) $(`tab-${tool}`).focus();
            if (isMobile()) {
                document.querySelector('.tools-panel').classList.remove('is-collapsed');
                $('toggle-tools').setAttribute('aria-expanded', 'true');
            }
            remember('tool', tool);
            if (tool === 'organise') renderOrganiseList();
        }
        document.querySelectorAll('[data-tool], [data-go-tool]').forEach(button => button.addEventListener('click', () => setTool(button.dataset.tool || button.dataset.goTool)));
        document.querySelector('.tool-tabs').addEventListener('keydown', event => {
            if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) return;
            event.preventDefault(); event.stopPropagation();
            const tools = Object.keys(headings);
            const current = tools.indexOf(activeTool);
            setTool(event.key === 'Home' ? tools[0] : event.key === 'End' ? tools[4] : tools[(current + (event.key === 'ArrowRight' ? 1 : 4)) % 5], true);
        });
        document.querySelectorAll('[data-picker]').forEach(button => button.addEventListener('click', () => $(button.dataset.picker).click()));
        $('upload-dropzone').addEventListener('click', () => $('photo-upload').click());
        document.querySelectorAll('[data-action]').forEach(button => button.addEventListener('click', () => $(button.dataset.action).click()));
        $('clear-batch-btn').addEventListener('click', api.clear);
        $('toggle-tools').addEventListener('click', () => {
            const collapsed = document.querySelector('.tools-panel').classList.toggle('is-collapsed');
            $('toggle-tools').setAttribute('aria-expanded', String(!collapsed));
            $('toggle-tools').setAttribute('aria-label', collapsed ? 'Expand settings' : 'Collapse settings');
        });
        document.querySelectorAll('.settings-card[id]').forEach(card => {
            if (card.tagName !== 'DETAILS') return;
            card.open = readPreference(`card:${card.id}`, card.open);
            card.addEventListener('toggle', () => remember(`card:${card.id}`, card.open));
        });

        // Keep the original slider handlers; numeric fields dispatch the same input event.
        document.querySelectorAll('.batch-app .adjustment-control').forEach(row => {
            const slider = row.querySelector('input[type=range]');
            const label = row.querySelector('label');
            const name = label.textContent.split(':')[0];
            label.firstChild.textContent = name;
            [...label.childNodes].slice(1).forEach(node => { if (node.nodeType === Node.TEXT_NODE) node.textContent = ''; else node.hidden = true; });
            const input = document.createElement('input');
            Object.assign(input, { type: 'number', min: slider.min, max: slider.max, step: slider.step, value: slider.value, className: 'adjustment-number', id: `${slider.id}-number` });
            input.setAttribute('aria-label', `${name} value`);
            input.addEventListener('input', () => {
                if (input.value === '') return;
                slider.value = Math.min(Number(slider.max), Math.max(Number(slider.min), Number(input.value)));
                slider.dispatchEvent(new Event('input', { bubbles: true }));
            });
            input.addEventListener('change', () => { input.value = slider.value; });
            row.append(input);
            const reset = row.querySelector('.slider-reset-btn');
            reset.textContent = '↺'; reset.title = `Reset ${name.toLowerCase()}`; reset.setAttribute('aria-label', reset.title);
        });
        $('reset-adjustments-btn').textContent = 'Reset all';
        const formatNotice = document.createElement('div');
        formatNotice.className = 'format-notice'; formatNotice.id = 'edit-format-notice';
        formatNotice.innerHTML = '<p>Original and SVG exports preserve file bytes. Choose a raster format to apply these edits.</p><button type="button">Use PNG for edits</button>';
        $('panel-edit').insertBefore(formatNotice, $('title-card'));
        formatNotice.querySelector('button').addEventListener('click', () => {
            $('export-format-select').value = 'image/png';
            $('export-format-select').dispatchEvent(new Event('change', { bubbles: true }));
        });
        $('prev-btn').title = 'Previous image (←)'; $('prev-btn').setAttribute('aria-label', 'Previous image');
        $('next-btn').title = 'Next image (→)'; $('next-btn').setAttribute('aria-label', 'Next image');
        $('new-folder-input').setAttribute('aria-label', 'New folder name');
        $('add-folder-btn').title = 'Create folder and assign current image'; $('add-folder-btn').setAttribute('aria-label', 'Create folder');
        $('title-input').setAttribute('aria-label', 'Current image title');
        $('preview-canvas').setAttribute('aria-label', 'Edited image preview');
        $('preview-canvas').setAttribute('role', 'img');
        ['photo-upload', 'directory-upload'].forEach(id => { $(id).accept = 'image/*,.svg,.jxl,.pdf,application/pdf'; });
        ['upload-status', 'export-status'].forEach(id => { $(id).setAttribute('role', 'status'); $(id).setAttribute('aria-live', 'polite'); });
        // Canvas silently falls back to PNG for unsupported encoders. Make that limit explicit.
        const encoderProbe = document.createElement('canvas');
        encoderProbe.width = encoderProbe.height = 1;
        for (const format of ['image/avif', 'image/webp']) {
            if (!encoderProbe.toDataURL(format).startsWith(`data:${format}`)) {
                document.querySelectorAll(`option[value="${format}"]`).forEach(option => {
                    option.disabled = true; option.textContent += ' (unavailable in this browser)';
                });
            }
        }

        // Directory entries preserve the same relative paths as the native folder picker.
        async function readEntry(entry, parent = '') {
            if (entry.isFile) {
                const file = await new Promise((resolve, reject) => entry.file(resolve, reject));
                if (parent) Object.defineProperty(file, 'webkitRelativePath', { value: parent + file.name });
                return [file];
            }
            if (!entry.isDirectory) return [];
            const reader = entry.createReader();
            const files = [];
            for (;;) {
                const entries = await new Promise((resolve, reject) => reader.readEntries(resolve, reject));
                if (!entries.length) break;
                for (const child of entries) files.push(...await readEntry(child, `${parent}${entry.name}/`));
            }
            return files;
        }
        let dragDepth = 0;
        $('batch-app').addEventListener('dragenter', event => {
            if (!event.dataTransfer.types.includes('Files')) return;
            event.preventDefault(); dragDepth++; $('upload-dropzone').classList.add('is-dragging');
        });
        $('batch-app').addEventListener('dragover', event => { if (event.dataTransfer.types.includes('Files')) event.preventDefault(); });
        $('batch-app').addEventListener('dragleave', () => { if (--dragDepth <= 0) $('upload-dropzone').classList.remove('is-dragging'); });
        $('batch-app').addEventListener('drop', async event => {
            if (!event.dataTransfer.types.includes('Files')) return;
            event.preventDefault(); dragDepth = 0; $('upload-dropzone').classList.remove('is-dragging');
            const entries = [...event.dataTransfer.items].map(item => item.webkitGetAsEntry?.()).filter(Boolean);
            const fallback = [...event.dataTransfer.files];
            setTool('upload');
            $('upload-status').classList.remove('hidden'); $('upload-status').textContent = 'Reading dropped files…';
            try {
                const files = entries.length ? (await Promise.all(entries.map(entry => readEntry(entry)))).flat() : fallback;
                api.importFiles(files, $('append-upload-toggle').checked);
            } catch (error) { $('upload-status').textContent = `Could not read this folder: ${error.message}`; }
        });

        function syncRatioButtons() {
            const ratio = $('fit-aspect-toggle').checked ? $('padding-aspect-select').value : 'original';
            document.querySelectorAll('[data-ratio]').forEach(button => button.setAttribute('aria-pressed', String(button.dataset.ratio === ratio)));
        }
        document.querySelectorAll('[data-ratio]').forEach(button => button.addEventListener('click', () => {
            $('fit-aspect-toggle').checked = button.dataset.ratio !== 'original';
            if (button.dataset.ratio !== 'original') $('padding-aspect-select').value = button.dataset.ratio;
            $('fit-aspect-toggle').dispatchEvent(new Event('input', { bubbles: true }));
            syncRatioButtons();
        }));

        const previewModes = [...document.querySelectorAll('[data-preview-mode]')];
        function setMode(next, focus = false) {
            if (!previewModes.some(button => button.dataset.previewMode === next)) return;
            mode = next; frame.dataset.mode = mode; remember('preview-mode', mode);
            previewModes.forEach(button => {
                const selected = button.dataset.previewMode === mode;
                button.setAttribute('aria-pressed', String(selected));
                button.tabIndex = selected ? 0 : -1;
                if (selected && focus) button.focus({ preventScroll: true });
            });
            layoutPreview();
        }
        previewModes.forEach(button => button.addEventListener('click', () => setMode(button.dataset.previewMode)));
        document.querySelector('.preview-modes').addEventListener('keydown', event => {
            if (event.ctrlKey || event.metaKey || event.altKey || !['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) return;
            event.preventDefault(); event.stopPropagation();
            const current = previewModes.findIndex(button => button.dataset.previewMode === mode);
            const next = event.key === 'Home' ? 0 : event.key === 'End' ? previewModes.length - 1 : (current + (event.key === 'ArrowRight' ? 1 : previewModes.length - 1)) % previewModes.length;
            setMode(previewModes[next].dataset.previewMode, true);
        });
        $('compare-divider').addEventListener('input', () => frame.style.setProperty('--compare', `${$('compare-divider').value}%`));

        function currentScale() {
            if (!dimensions) return 1;
            const { width, height } = mode === 'original' ? dimensions.original : dimensions.output;
            return zoom === 'fit' ? Math.min((stage.clientWidth - 40) / width, (stage.clientHeight - 32) / height, 1) : zoom;
        }
        function layoutPreview() {
            $('preview-panel').style.setProperty('--image-controls-height', `${Math.max(80, $('preview-panel').clientHeight - document.querySelector('.preview-bottom').offsetHeight - 8)}px`);
            if (!dimensions) return;
            const { width, height } = mode === 'original' ? dimensions.original : dimensions.output;
            const scale = Math.max(.001, currentScale());
            frame.style.width = `${width * scale}px`; frame.style.height = `${height * scale}px`;
            if (zoom === 'fit') offset = { x: 0, y: 0 };
            const maxX = Math.max(0, (width * scale - stage.clientWidth) / 2 + 40);
            const maxY = Math.max(0, (height * scale - stage.clientHeight) / 2 + 40);
            offset.x = Math.max(-maxX, Math.min(maxX, offset.x)); offset.y = Math.max(-maxY, Math.min(maxY, offset.y));
            frame.style.transform = `translate(calc(-50% + ${offset.x}px), calc(-50% + ${offset.y}px))`;
            $('zoom-fit').textContent = `${Math.round(scale * 100)}%`;
            $('zoom-fit').title = `Fit to viewport (F)${zoom === 'fit' ? ' · fitting' : ''}`;
            stage.classList.toggle('can-pan', zoom !== 'fit');
        }
        function changeZoom(factor) { zoom = Math.min(8, Math.max(.02, currentScale() * factor)); layoutPreview(); }
        function fit() { zoom = 'fit'; offset = { x: 0, y: 0 }; layoutPreview(); }
        $('zoom-in').addEventListener('click', () => changeZoom(1.25));
        $('zoom-out').addEventListener('click', () => changeZoom(.8));
        $('zoom-fit').addEventListener('click', fit);
        $('zoom-actual').addEventListener('click', () => { zoom = 1; offset = { x: 0, y: 0 }; layoutPreview(); });
        const viewToggle = $('preview-view-toggle');
        const zoomControls = $('preview-zoom-controls');
        const previewHeader = document.querySelector('.preview-header');
        const fileInformation = document.querySelector('.preview-file');
        const imageNavigation = document.querySelector('.preview-navigation');
        const viewContext = document.createElement('div');
        viewContext.className = 'preview-view-context'; zoomControls.prepend(viewContext);
        function adaptPreviewHeader() {
            const compact = matchMedia('(max-width: 767px) and (max-height: 620px), (max-width: 1023px) and (max-height: 380px)').matches;
            $('preview-panel').classList.toggle('compact-preview-header', compact);
            const parent = compact ? viewContext : previewHeader;
            if (fileInformation.parentElement !== parent) parent.append(fileInformation, imageNavigation);
        }
        window.addEventListener('resize', adaptPreviewHeader);
        adaptPreviewHeader();
        function closeViewMenu() { zoomControls.classList.remove('is-open'); viewToggle.setAttribute('aria-expanded', 'false'); }
        viewToggle.addEventListener('click', () => {
            const open = zoomControls.classList.toggle('is-open'); viewToggle.setAttribute('aria-expanded', String(open));
        });
        document.addEventListener('pointerdown', event => {
            if (!zoomControls.contains(event.target) && !viewToggle.contains(event.target)) closeViewMenu();
            const details = $('current-image-details');
            if (compactLayout() && details.open && !details.contains(event.target)) details.open = false;
        });
        document.addEventListener('keydown', event => {
            if (event.key === 'Escape' && zoomControls.classList.contains('is-open')) { closeViewMenu(); viewToggle.focus(); }
        });

        $('preview-fullscreen').addEventListener('click', async () => {
            try {
                if (document.fullscreenElement) await document.exitFullscreen();
                else if ($('preview-panel').requestFullscreen) await $('preview-panel').requestFullscreen();
                else $('preview-panel').classList.toggle('preview-expanded');
            } catch { $('preview-panel').classList.toggle('preview-expanded'); }
            closeViewMenu();
            layoutPreview();
        });
        BatchPreviewGestures.mount(stage, {
            enabled: () => !!dimensions && !frame.hidden,
            get: () => ({ scale: currentScale(), offset: { ...offset }, fitted: zoom === 'fit' }),
            set: (scale, nextOffset) => { zoom = scale; offset = nextOffset; layoutPreview(); },
            frame: () => frame,
            isComparing: () => mode === 'compare',
            comparison: () => Number($('compare-divider').value),
            compare: value => {
                $('compare-divider').value = value;
                $('compare-divider').dispatchEvent(new Event('input', { bubbles: true }));
            },
            toggleZoom: () => { if (zoom === 'fit') { zoom = Math.max(1, currentScale() * 2); layoutPreview(); } else fit(); }
        });
        stage.addEventListener('wheel', event => { if (event.ctrlKey || event.metaKey) { event.preventDefault(); changeZoom(event.deltaY > 0 ? .9 : 1.1); } }, { passive: false });
        new ResizeObserver(() => { layoutPreview(); renderFilmstrip(); }).observe(stage);
        let viewportFrame;
        function updateVisibleViewport() {
            cancelAnimationFrame(viewportFrame);
            viewportFrame = requestAnimationFrame(() => {
                const viewport = window.visualViewport;
                const app = $('batch-app');
                const focused = document.activeElement;
                // Browser page zoom is an accessibility feature; do not fight it by resizing.
                const unzoomed = !viewport || Math.abs(viewport.scale - 1) < .05;
                if (unzoomed) document.documentElement.style.setProperty('--batch-viewport-height', `${viewport?.height || innerHeight}px`);
                const editing = focused?.matches('input:not([type=range]):not([type=checkbox]):not([type=color]):not([type=file]), textarea, select');
                const keyboard = compactLayout() && unzoomed && editing && viewport && innerHeight - viewport.height > 120;
                app.classList.toggle('keyboard-editing', !!keyboard);
                app.dataset.editingPanel = focused?.closest('.preview-panel') ? 'preview' : 'tools';
                if (keyboard) focused.scrollIntoView({ block: 'nearest', inline: 'nearest' });
                layoutPreview();
            });
        }
        window.visualViewport?.addEventListener('resize', updateVisibleViewport);
        window.addEventListener('resize', updateVisibleViewport);
        document.addEventListener('focusin', updateVisibleViewport);
        document.addEventListener('focusout', updateVisibleViewport);
        updateVisibleViewport();


        function select(index) { api.select(index); }
        $('image-jump').addEventListener('change', () => select(Math.max(0, Math.min(api.getState().files.length - 1, (Number($('image-jump').value) || 1) - 1))));
        $('filmstrip-prev').addEventListener('click', () => $('prev-btn').click());
        $('filmstrip-next').addEventListener('click', () => $('next-btn').click());
        let scrollFrame;
        strip.addEventListener('scroll', () => { cancelAnimationFrame(scrollFrame); scrollFrame = requestAnimationFrame(renderFilmstrip); });

        async function pumpThumbnails() {
            while (thumbWorkers < 3 && thumbQueue.length) {
                const file = thumbQueue.shift();
                if (!api.getState().files.includes(file)) { thumbPending.delete(file); continue; }
                thumbWorkers++;
                (async () => {
                    let url = null;
                    try {
                        const image = await api.loadImage(file);
                        const canvas = document.createElement('canvas');
                        const scale = Math.min(1, 144 / Math.max(image.width, image.height));
                        canvas.width = Math.max(1, Math.round(image.width * scale)); canvas.height = Math.max(1, Math.round(image.height * scale));
                        canvas.getContext('2d').drawImage(image, 0, 0, canvas.width, canvas.height);
                        const blob = await new Promise(resolve => canvas.toBlob(resolve, 'image/png'));
                        if (blob) url = URL.createObjectURL(blob);
                    } catch { /* A corrupt file remains sortable and can be skipped during processing. */ }
                    if (api.getState().files.includes(file)) {
                        thumbCache.set(file, url);
                        while (thumbCache.size > 120) { const oldest = thumbCache.keys().next().value; URL.revokeObjectURL(thumbCache.get(oldest)); thumbCache.delete(oldest); }
                    } else if (url) URL.revokeObjectURL(url);
                    thumbPending.delete(file); thumbWorkers--; renderFilmstrip(); pumpThumbnails();
                })();
            }
        }
        function renderFilmstrip() {
            const { files, index } = api.getState();
            const step = thumbStep();
            stripContent.style.width = `${files.length * step}px`;
            const start = Math.max(0, Math.floor(strip.scrollLeft / step) - 2);
            const end = Math.min(files.length, start + Math.ceil(strip.clientWidth / step) + 5);
            const existing = new Map([...stripContent.children].map(node => [Number(node.dataset.index), node]));
            for (const [i, node] of existing) if (i < start || i >= end) node.remove();
            for (let i = start; i < end; i++) {
                const file = files[i];
                let button = existing.get(i);
                if (!button || button._file !== file) {
                    button?.remove(); button = document.createElement('button'); button.type = 'button';
                    button.className = 'thumbnail'; button.dataset.index = i; button.id = `thumbnail-${i}`; button._file = file;
                    button.setAttribute('role', 'option'); button.setAttribute('aria-label', `${i + 1}: ${file.name}`); button.title = file.name;
                    button.addEventListener('click', () => select(i)); stripContent.append(button);
                }
                button.style.left = `${i * step}px`; button.setAttribute('aria-selected', String(i === index)); button.tabIndex = i === index ? 0 : -1;
                const url = thumbCache.get(file);
                if (button.dataset.url !== String(url)) {
                    button.replaceChildren(); button.dataset.url = String(url);
                    if (url) { const image = document.createElement('img'); image.src = url; image.alt = ''; button.append(image); }
                    else { const placeholder = document.createElement('span'); placeholder.textContent = thumbCache.has(file) ? '!' : '·'; button.append(placeholder); }
                    const label = document.createElement('span'); label.className = 'thumb-index'; label.textContent = i + 1; button.append(label);
                }
                if (!thumbCache.has(file) && !thumbPending.has(file)) { thumbPending.add(file); thumbQueue.push(file); }
            }
            strip.setAttribute('aria-activedescendant', files.length ? `thumbnail-${index}` : '');
            pumpThumbnails();
        }
        function revealSelected() {
            const { index } = api.getState(); const step = thumbStep();
            if (index * step < strip.scrollLeft) strip.scrollLeft = index * step;
            else if ((index + 1) * step > strip.scrollLeft + strip.clientWidth) strip.scrollLeft = (index + 1) * step - strip.clientWidth;
            renderFilmstrip();
        }
        function renderOrganiseList() {
            const { files, folders, index } = api.getState();
            const query = $('image-search').value.toLowerCase();
            const matches = files.map((file, i) => ({ file, i })).filter(({ file, i }) => `${file.name} ${folders[i]}`.toLowerCase().includes(query));
            listPage = Math.max(0, Math.min(listPage, Math.ceil(matches.length / 60) - 1));
            const list = $('organise-list'); list.replaceChildren();
            for (const { file, i } of matches.slice(listPage * 60, (listPage + 1) * 60)) {
                const button = document.createElement('button'); button.type = 'button'; button.className = 'organise-item'; button.setAttribute('aria-current', String(i === index));
                const name = document.createElement('span'); name.textContent = `${i + 1}. ${file.name}`;
                const folder = document.createElement('small'); folder.textContent = folders[i];
                button.append(name, folder); button.addEventListener('click', () => select(i)); list.append(button);
            }
            if (matches.length > 60) {
                for (const [text, direction] of [['Previous page', -1], ['Next page', 1]]) {
                    const button = document.createElement('button'); button.type = 'button'; button.textContent = text;
                    button.disabled = direction < 0 ? listPage === 0 : (listPage + 1) * 60 >= matches.length;
                    button.addEventListener('click', () => { listPage += direction; renderOrganiseList(); }); list.append(button);
                }
            }
            $('organise-list-note').textContent = `${matches.length} matching image${matches.length === 1 ? '' : 's'}${matches.length > 60 ? ` · Page ${listPage + 1} of ${Math.ceil(matches.length / 60)}` : ''}`;
        }
        $('image-search').addEventListener('input', () => { listPage = 0; renderOrganiseList(); });

        function update() {
            const { files, folders, index } = api.getState();
            const loaded = files.length > 0;
            const changed = lastFiles.length !== files.length || lastFiles.some((file, i) => file !== files[i]);
            if (changed) {
                const retained = new Set(files);
                for (const [file, url] of thumbCache) if (!retained.has(file)) { if (url) URL.revokeObjectURL(url); thumbCache.delete(file); }
                lastFiles = [...files];
            }
            $('loaded-count').textContent = `${files.length} image${files.length === 1 ? '' : 's'}`;
            $('batch-size').textContent = loaded ? `${files.length} files · ${sizeLabel(files.reduce((sum, file) => sum + file.size, 0))}` : 'No files loaded';
            $('clear-batch-btn').disabled = !loaded;
            actionIDs.forEach(id => { if (!loaded || !$(id).dataset.busy) $(id).disabled = !loaded; });
            document.querySelectorAll('[data-action]').forEach(button => { button.disabled = !loaded; });
            ['prev-btn', 'next-btn', 'filmstrip-prev', 'filmstrip-next', 'image-jump', 'zoom-in', 'zoom-out', 'zoom-actual', 'zoom-fit'].forEach(id => { $(id).disabled = !loaded; });
            $('preview-empty').hidden = loaded;
            $('current-image-details').hidden = !loaded;
            document.querySelector('.filmstrip-row').hidden = !loaded;
            $('filmstrip-empty').hidden = loaded;
            $('image-jump').value = loaded ? index + 1 : 1; $('image-jump').max = files.length;
            $('image-total').textContent = `/ ${files.length}`;
            if (!loaded) {
                dimensions = null; displayedFile = null; frame.hidden = true;
                stage.setAttribute('aria-busy', 'false');
                sourceCanvas.width = sourceCanvas.height = comparisonCanvas.width = comparisonCanvas.height = 1;
                $('preview-filename').textContent = 'Your next creation starts here';
                $('preview-metadata').textContent = 'A little space for a bigger picture.';
                $('preview-error').hidden = true; $('preview-progress').hidden = true;
                $('source-dimensions').textContent = '—'; $('target-dimensions').textContent = '—'; $('image-scale').textContent = '—';
            } else {
                $('preview-filename').textContent = files[index].name; $('preview-filename').title = files[index].name;
                if (displayedFile !== files[index]) { frame.hidden = true; $('preview-metadata').textContent = `${sizeLabel(files[index].size)} · Loading preview…`; fit(); }
                $('current-folder-label').textContent = folders[index] || '(Root)';
            }
            syncSettings(); revealSelected();
            if (activeTool === 'organise') renderOrganiseList();
        }
        function syncSettings() {
            const { files, index } = api.getState();
            document.querySelectorAll('.adjustment-number').forEach(input => { if (document.activeElement !== input) input.value = $(input.id.replace('-number', '')).value; });
            syncRatioButtons();
            document.querySelectorAll('.batch-app input[type=range]:not(#compare-divider)').forEach(slider => {
                slider.style.setProperty('--range-progress', `${(Number(slider.value) - Number(slider.min)) / (Number(slider.max) - Number(slider.min)) * 100}%`);
            });
            const format = $('export-format-select');
            const passthrough = ['original', 'image/svg+xml'].includes(format.value);
            formatNotice.hidden = !passthrough;
            $('export-format-note').textContent = passthrough ? 'Rename only: preserves the original bytes. Overlays, padding and colour adjustments are not applied. Choose a raster format to export those edits.' : 'Full-resolution output. Animated inputs export their first frame when converted to a still format.';
            $('export-name-preview').textContent = api.filename(index);
            $('export-summary').textContent = files.length ? `${files.length} image${files.length === 1 ? '' : 's'} · ${format.selectedOptions[0].textContent} · ${files.length > 1 ? 'ZIP archive' : 'Direct file download'} · ${$('preserve-folders-toggle').checked ? 'Folders preserved' : 'Flat folder'}` : 'Add images to prepare your export.';
        }
        // These only update labels, never schedule image processing on tab changes.
        $('batch-app').addEventListener('input', syncSettings);
        $('batch-app').addEventListener('change', syncSettings);

        function previewReady({ source, original, canvas, layout, file, crop }) {
            displayedFile = file;
            const edited = $('preview-canvas');
            const previewScale = Math.min(1, 2048 / Math.max(canvas.width, canvas.height));
            edited.width = Math.max(1, Math.round(canvas.width * previewScale)); edited.height = Math.max(1, Math.round(canvas.height * previewScale));
            edited.getContext('2d').drawImage(canvas, 0, 0, edited.width, edited.height);
            const originalScale = Math.min(1, 2048 / Math.max(original.width, original.height));
            sourceCanvas.width = Math.max(1, Math.round(original.width * originalScale)); sourceCanvas.height = Math.max(1, Math.round(original.height * originalScale));
            sourceCanvas.getContext('2d').drawImage(original, 0, 0, sourceCanvas.width, sourceCanvas.height);
            comparisonCanvas.width = edited.width; comparisonCanvas.height = edited.height;
            const ctx = comparisonCanvas.getContext('2d');
            ctx.scale(edited.width / canvas.width, edited.height / canvas.height);
            // Share the edited coordinate system, including its padding and title band.
            // Crops retain their source rectangle, so the same pixels align on either side.
            if (crop) ctx.drawImage(original, crop.x, crop.y, crop.width, crop.height, layout.x, layout.y, layout.width, layout.height);
            else ctx.drawImage(original, layout.x, layout.y, layout.width, layout.height);
            dimensions = { original: { width: original.width, height: original.height }, output: { width: canvas.width, height: canvas.height } };
            const format = file.type.replace('image/', '').replace('svg+xml', 'SVG').toUpperCase() || file.name.split('.').pop().toUpperCase();
            $('preview-metadata').textContent = `${source.width.toLocaleString()} × ${source.height.toLocaleString()} · ${format} · ${sizeLabel(file.size)}`;
            $('source-dimensions').textContent = `${source.width.toLocaleString()} × ${source.height.toLocaleString()}`;
            $('target-dimensions').textContent = `${canvas.width.toLocaleString()} × ${canvas.height.toLocaleString()}`;
            $('image-scale').textContent = '100% · no stretch';
            $('preview-canvas').title = previewScale < 1 ? 'Preview limited to 2048 px. Downloads retain full resolution.' : 'Full-resolution preview';
            frame.hidden = false; $('preview-error').hidden = true; $('preview-progress').hidden = true;
            stage.setAttribute('aria-busy', 'false'); layoutPreview();
        }
        function previewError(message) {
            $('preview-progress').hidden = true; frame.hidden = true; $('preview-error').hidden = false;
            stage.setAttribute('aria-busy', 'false');
            $('preview-error').textContent = `${message}. You can choose another image; the original file is still available for download.`;
            $('preview-metadata').textContent = 'Preview unavailable · original file retained';
        }
        function busy() {
            $('preview-error').hidden = true;
            $('preview-progress').hidden = false;
            stage.setAttribute('aria-busy', 'true');
        }

        // Keyboard-operable split bar; only interface preferences are persisted.
        const divider = $('panel-divider');
        function setWidth(value) {
            const width = Math.min(55, Math.max(28, Number(value) || 40));
            $('batch-workspace').style.setProperty('--tools-width', `${width}%`); divider.setAttribute('aria-valuenow', String(Math.round(width))); remember('panel-width', width);
        }
        setWidth(readPreference('panel-width', 40));
        divider.addEventListener('pointerdown', event => { divider.setPointerCapture(event.pointerId); divider.dataset.dragging = 'true'; });
        divider.addEventListener('pointermove', event => { if (divider.dataset.dragging) { const box = $('batch-workspace').getBoundingClientRect(); setWidth((event.clientX - box.x) / box.width * 100); } });
        ['pointerup', 'pointercancel'].forEach(type => divider.addEventListener(type, () => delete divider.dataset.dragging));
        divider.addEventListener('keydown', event => { if (['ArrowLeft', 'ArrowRight'].includes(event.key)) { event.preventDefault(); event.stopPropagation(); setWidth(Number(divider.getAttribute('aria-valuenow')) + (event.key === 'ArrowRight' ? 2 : -2)); } });
        document.addEventListener('keydown', event => {
            if (event.key === 'Escape' && document.fullscreenElement) { document.exitFullscreen().catch(() => {}); return; }
            if (event.defaultPrevented || event.ctrlKey || event.metaKey || event.altKey || event.target.closest('input, textarea, select, [contenteditable=true]')) return;
            if (event.key === 'Escape' && $('preview-panel').classList.contains('preview-expanded')) { $('preview-panel').classList.remove('preview-expanded'); return; }
            const popup = document.querySelector('.popup-overlay:not(.hidden)');
            if (popup) {
                if (event.key === 'Escape' && popup.id !== 'sort-popup') popup.querySelector('.popup-close-btn')?.click();
                return;
            }
            if (['+', '=', '-', 'f', 'F'].includes(event.key) && dimensions) { event.preventDefault(); if (event.key === '-') changeZoom(.8); else if (event.key.toLowerCase() === 'f') fit(); else changeZoom(1.25); }
        });

        // Existing specialised dialogs keep their own actions; add names, focus and Escape.
        document.querySelectorAll('.popup-overlay:not(#sort-popup)').forEach(popup => {
            popup.setAttribute('role', 'dialog'); popup.setAttribute('aria-modal', 'true');
            popup.setAttribute('aria-label', popup.querySelector('h3,h2')?.textContent || 'Image tools');
            popup.querySelector('.popup-close-btn')?.setAttribute('aria-label', 'Close dialog');
            let returnFocus = null;
            new MutationObserver(() => {
                if (popup.classList.contains('hidden')) { if (returnFocus?.isConnected) returnFocus.focus({ preventScroll: true }); returnFocus = null; }
                else if (!returnFocus) { returnFocus = document.activeElement; popup.querySelector('button:not(:disabled), input, select')?.focus({ preventScroll: true }); }
            }).observe(popup, { attributes: true, attributeFilter: ['class'] });
            popup.addEventListener('keydown', event => {
                if (event.key === 'Escape') { event.stopPropagation(); popup.querySelector('.popup-close-btn')?.click(); }
                if (event.key !== 'Tab') return;
                const nodes = [...popup.querySelectorAll('button:not(:disabled), input:not(:disabled), select:not(:disabled), [tabindex="0"]')].filter(node => node.getClientRects().length);
                if (!nodes.length) return;
                if (event.shiftKey && document.activeElement === nodes[0]) { event.preventDefault(); nodes.at(-1).focus(); }
                else if (!event.shiftKey && document.activeElement === nodes.at(-1)) { event.preventDefault(); nodes[0].focus(); }
            });
        });
        window.addEventListener('pagehide', () => { for (const url of thumbCache.values()) if (url) URL.revokeObjectURL(url); thumbCache.clear(); });
        setTool(readPreference('tool', 'upload')); setMode(mode); update();
        return { update, syncSettings, previewReady, previewError, busy, setTool };
    }
    return { mount };
})();
