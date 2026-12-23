import { insertionLines, protectedBoundaries } from './ai-insertions.js';

export function chooseAiPosition(content, initial, onConfirm, confirmLabel = 'Continue to AI') {
    const lines = insertionLines(content);
    const protectedLines = protectedBoundaries(lines);
    const dialog = document.getElementById('ai-place-dialog');
    const form = dialog.querySelector('form');
    const input = form.querySelector('input');
    const gap = form.querySelector('.ai-gap');
    const marker = gap.querySelector('strong');
    const [above, below] = gap.querySelectorAll('.ai-source-line');
    const [start, up, down, end] = form.querySelectorAll('.ai-gap-steps button');
    const error = form.querySelector('[role=status]');
    const submit = form.querySelector('[type=submit]');
    submit.textContent = confirmLabel;
    input.max = String(lines.length);
    form.querySelector('label span').textContent = `of ${lines.length}`;

    function showLine(row, index) {
        const number = row.querySelector('span');
        const text = row.querySelector('code');
        const line = lines[index]?.trimEnd();
        number.textContent = line === undefined ? '' : String(index + 1);
        text.textContent = line || (index < 0 ? 'Start of note'
            : index >= lines.length ? 'End of note' : 'Blank line');
        row.classList.toggle('is-hint', !line);
        // Show the text closest to the gap, including the tail of a long paragraph.
        text.scrollTop = row === above ? text.scrollHeight : 0;
    }
    function paint() {
        const n = input.valueAsNumber;
        const valid = input.validity.valid;
        if (valid) {
            showLine(above, n - 1);
            showLine(below, n);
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
        for (const text of form.querySelectorAll('.ai-source-line code')) text.textContent = '';
    };
    submit.disabled = false;
    dialog.showModal();
    form.querySelector('.ai-place-body').scrollTop = 0;
    move(initial);
}
