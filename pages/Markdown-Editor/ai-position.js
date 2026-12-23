import { insertionLines, protectedBoundaries } from './ai-insertions.js';

export function chooseAiPosition(content, initial, onConfirm, confirmLabel = 'Continue to AI') {
    const lines = insertionLines(content);
    const protectedLines = protectedBoundaries(lines);
    const dialog = document.getElementById('ai-place-dialog');
    const form = dialog.querySelector('form');
    const input = form.querySelector('input');
    const gap = form.querySelector('.ai-gap');
    const marker = gap.querySelector('strong');
    const [above, below] = gap.querySelectorAll('.ai-context');
    const announcement = gap.querySelector('.sr-only');
    gap.style.setProperty('--line-digits', Math.max(2, String(lines.length).length) + 'ch');
    const [start, up, down, end] = form.querySelectorAll('.ai-gap-steps button');
    const error = form.querySelector('[role=status]');
    const submit = form.querySelector('[type=submit]');
    submit.textContent = confirmLabel;
    input.max = String(lines.length);
    form.querySelector('label span').textContent = `of ${lines.length}`;

    // Limit DOM work when stepping through very large notes.
    const contextLines = 60;
    function renderContext(pane, from, to) {
        const rows = document.createDocumentFragment();
        if (from === to) {
            const hint = document.createElement('div');
            hint.className = 'ai-context-edge';
            hint.textContent = pane === above ? 'Start of note' : 'End of note';
            rows.append(hint);
        }
        for (let i = from; i < to; i++) {
            const row = document.createElement('div');
            row.className = 'ai-source-line';
            const number = document.createElement('span');
            number.textContent = String(i + 1);
            const text = document.createElement('code');
            text.textContent = lines[i].replace(/[\r\n]+$/, '');
            row.append(number, text);
            rows.append(row);
        }
        pane.replaceChildren(rows);
    }

    function alignContext() {
        // Keep both adjacent lines visible even when a long paragraph wraps.
        above.scrollTop = above.scrollHeight;
        below.scrollTop = 0;
    }
    const resize = new ResizeObserver(alignContext);
    resize.observe(above);
    resize.observe(below);

    function paint() {
        const n = input.valueAsNumber;
        const valid = input.validity.valid;
        if (valid) {
            renderContext(above, Math.max(0, n - contextLines), n);
            renderContext(below, n, Math.min(lines.length, n + contextLines));
            announcement.textContent = n ? `After line ${n} of ${lines.length}` : 'Start of note';
        }
        gap.classList.toggle('is-invalid', !valid);
        start.disabled = up.disabled = n === 0;
        end.disabled = down.disabled = n === lines.length;
        error.textContent = !valid ? `Choose a whole number from 0 to ${lines.length}.`
            : protectedLines.has(n) ? 'Move outside the fenced code or list block.' : '';
        submit.disabled = Boolean(error.textContent);
        input.setAttribute('aria-invalid', String(submit.disabled));
        marker.textContent = submit.disabled
            ? 'Choose another position' : 'New lines go here';
        alignContext();
    }
    function move(n) {
        input.value = String(Math.max(0, Math.min(lines.length, n || 0)));
        paint();
    }
    start.onclick = () => move(0);
    up.onclick = () => move(input.valueAsNumber - 1);
    down.onclick = () => move(input.valueAsNumber + 1);
    end.onclick = () => move(lines.length);
    input.oninput = paint;
    input.onfocus = () => input.select();
    form.querySelector('.dialog-actions button').onclick = () => dialog.close();
    form.onsubmit = event => {
        event.preventDefault();
        paint();
        if (submit.disabled) return;
        dialog.close();
        onConfirm(input.valueAsNumber);
    };
    // Mobile browsers can shrink only the visual viewport when the keyboard opens.
    const viewport = window.visualViewport;
    function fitViewport() {
        if (!viewport) return;
        dialog.classList.toggle('is-compact', viewport.height < 490);
        dialog.style.setProperty('--picker-height', viewport.height + 'px');
        dialog.style.setProperty('--picker-top', viewport.offsetTop + 'px');
    }
    viewport?.addEventListener('resize', fitViewport);
    viewport?.addEventListener('scroll', fitViewport);
    fitViewport();
    // Release the note snapshot and its line array once the picker closes.
    dialog.onclose = () => {
        viewport?.removeEventListener('resize', fitViewport);
        viewport?.removeEventListener('scroll', fitViewport);
        for (const button of form.querySelectorAll('button')) button.onclick = null;
        form.onsubmit = input.oninput = input.onfocus = dialog.onclose = null;
        resize.disconnect();
        above.replaceChildren();
        below.replaceChildren();
    };
    submit.disabled = false;
    dialog.showModal();
    form.querySelector('.ai-place-body').scrollTop = 0;
    move(initial);
}
