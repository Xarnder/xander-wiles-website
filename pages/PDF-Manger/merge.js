(() => {
    const section = document.querySelector('.merge-section');
    const input = document.getElementById('mergeInput');
    const addButton = document.getElementById('btnAddPdfs');
    const clearButton = document.getElementById('btnClearMerge');
    const mergeButton = document.getElementById('btnMerge');
    const list = document.getElementById('mergeFileList');
    const summary = document.getElementById('mergeSummary');
    const status = document.getElementById('mergeStatus');

    let files = [];
    let busy = false;

    function setStatus(message, isError = false) {
        status.textContent = message;
        status.classList.toggle('danger-text', isError);
    }

    function updateControls() {
        section.setAttribute('aria-busy', String(busy));
        input.disabled = busy;
        addButton.disabled = busy;
        clearButton.disabled = busy || files.length === 0;
        mergeButton.disabled = busy || files.length < 2;
        mergeButton.textContent = busy ? 'Combining…' : 'Combine & Download PDF';

        Array.from(list.children).forEach((row, index) => {
            row.querySelector('[data-action="up"]').disabled = busy || index === 0;
            row.querySelector('[data-action="down"]').disabled = busy || index === files.length - 1;
            row.querySelector('[data-action="remove"]').disabled = busy;
        });
    }

    function renderList(focusIndex, focusAction) {
        const fragment = document.createDocumentFragment();
        files.forEach((file, index) => {
            const row = document.createElement('li');
            row.className = 'merge-file';

            const name = document.createElement('span');
            name.className = 'merge-file-name';
            name.textContent = `${index + 1}. ${file.name}`;
            name.title = file.name;
            row.appendChild(name);

            const controls = document.createElement('div');
            controls.className = 'merge-file-controls';
            for (const [action, text, label] of [
                ['up', '↑', `Move ${file.name} earlier`],
                ['down', '↓', `Move ${file.name} later`],
                ['remove', '✕', `Remove ${file.name}`]
            ]) {
                const button = document.createElement('button');
                button.type = 'button';
                button.className = 'btn secondary';
                button.dataset.action = action;
                button.textContent = text;
                button.setAttribute('aria-label', label);
                button.title = label;
                controls.appendChild(button);
            }
            row.appendChild(controls);
            fragment.appendChild(row);
        });
        list.replaceChildren(fragment);
        list.hidden = files.length === 0;
        summary.textContent = files.length === 0 ? 'No PDFs added' : `${files.length} PDF${files.length === 1 ? '' : 's'} added`;
        updateControls();

        if (focusIndex !== undefined) {
            const row = list.children[Math.min(focusIndex, files.length - 1)];
            const preferred = row?.querySelector(`[data-action="${focusAction}"]`);
            const target = preferred && !preferred.disabled ? preferred : row?.querySelector('[data-action="remove"]');
            (target || addButton).focus();
        }
    }

    function readyMessage() {
        return files.length < 2 ? 'Add at least two PDFs to combine.' : 'Ready to combine in the order shown above.';
    }

    addButton.addEventListener('click', () => input.click());
    input.addEventListener('change', () => {
        if (busy) return;
        const selected = Array.from(input.files);
        // Allow another batch, including a deliberate second copy of the same file.
        input.value = '';
        if (selected.length === 0) return;

        const invalid = selected.find(file => file.type !== 'application/pdf' && !/\.pdf$/i.test(file.name));
        if (invalid) {
            setStatus(`“${invalid.name}” is not a PDF. Please select PDF files only; this batch was not added.`, true);
            return;
        }
        // Keep File references until merging, rather than reading a whole batch into memory.
        files = files.concat(selected);
        renderList();
        setStatus(readyMessage());
    });

    clearButton.addEventListener('click', () => {
        if (busy) return;
        files = [];
        renderList();
        setStatus(readyMessage());
        addButton.focus();
    });

    list.addEventListener('click', event => {
        if (busy) return;
        const button = event.target.closest('button[data-action]');
        if (!button || button.disabled) return;
        const index = Array.from(list.children).indexOf(button.closest('li'));
        if (index < 0) return;
        const action = button.dataset.action;
        let nextIndex = index;
        if (action === 'remove') {
            files.splice(index, 1);
        } else {
            nextIndex = index + (action === 'up' ? -1 : 1);
            if (nextIndex < 0 || nextIndex >= files.length) return;
            [files[index], files[nextIndex]] = [files[nextIndex], files[index]];
        }
        renderList(nextIndex, action);
        setStatus(readyMessage());
    });

    mergeButton.addEventListener('click', async () => {
        if (busy || files.length < 2) return;
        if (typeof PDFLib === 'undefined') {
            setStatus('The PDF library could not load. Check your connection and reload this page.', true);
            return;
        }

        busy = true;
        updateControls();
        let currentFile = null;
        try {
            const merged = await PDFLib.PDFDocument.create();
            for (const [index, file] of files.entries()) {
                currentFile = file;
                setStatus(`Combining ${index + 1} of ${files.length}: ${file.name}`);
                // Yield between documents so progress can paint and the UI stays responsive.
                await new Promise(resolve => setTimeout(resolve, 0));
                const source = await PDFLib.PDFDocument.load(await file.arrayBuffer());
                if (source.getPageCount() === 0) throw new Error('This PDF has no pages.');

                // Flatten form values in this temporary copy so filled fields survive merging.
                // Separate PDFs can otherwise have conflicting field names or lose their values.
                const form = source.getForm();
                if (form.getFields().length > 0) form.flatten();
                const pages = await merged.copyPages(source, source.getPageIndices());
                pages.forEach(page => merged.addPage(page));
            }

            currentFile = null;
            setStatus(`Preparing ${merged.getPageCount()} pages for download…`);
            await new Promise(resolve => setTimeout(resolve, 0));
            const bytes = await merged.save();
            const url = URL.createObjectURL(new Blob([bytes], { type: 'application/pdf' }));
            const link = document.createElement('a');
            link.href = url;
            link.download = 'combined.pdf';
            document.body.appendChild(link);
            try {
                link.click();
            } finally {
                link.remove();
                // Give the browser time to start reading the download before releasing it.
                setTimeout(() => URL.revokeObjectURL(url), 30000);
            }
            setStatus(`Combined ${files.length} PDFs into ${merged.getPageCount()} pages. Your download is ready.`);
        } catch (error) {
            console.error('Unable to combine PDFs:', error);
            if (currentFile) {
                // pdf-lib 1.17.1's compiled errors use the generic Error name/prototype.
                const reason = /encrypted/i.test(error.message || '')
                    ? 'It is password-protected. Use an unlocked copy.'
                    : 'It could not be read or copied. Try a valid, unlocked copy.';
                setStatus(`Could not combine “${currentFile.name}”. ${reason} No combined PDF was downloaded.`, true);
            } else {
                setStatus('Could not create the combined PDF. Try a smaller batch and combine again.', true);
            }
        } finally {
            busy = false;
            updateControls();
        }
    });
})();
