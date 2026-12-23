import { insertionLines, protectedBoundaries } from './ai-insertions.js';

export function chooseAiPosition(content, initial, onConfirm, confirmLabel = 'Continue to AI') {
    const lines = insertionLines(content);
    const protectedLines = protectedBoundaries(lines);
    const dialog = document.getElementById('ai-place-dialog');
    const form = dialog.querySelector('form');
    const input = form.querySelector('input');
    const [above, below] = form.querySelectorAll('.ai-gap div');
    const [start, up, down, end] = form.querySelectorAll('.ai-gap-steps button');
    const error = form.querySelector('[role=status]');
    const submit = form.querySelector('[type=submit]');
    submit.textContent = confirmLabel;
    input.max = String(lines.length);
    form.querySelector('label span').textContent = `of ${lines.length}`;

    function describe(index) {
        if (index < 0) return 'Start of note';
        if (index >= lines.length) return 'End of note';
        return `${index + 1}  ${lines[index].trimEnd() || '(blank line)'}`;
    }
    function paint() {
        const n = input.valueAsNumber;
        const valid = input.validity.valid;
        above.textContent = valid ? describe(n - 1) : '';
        below.textContent = valid ? describe(n) : '';
        start.disabled = up.disabled = n === 0;
        end.disabled = down.disabled = n === lines.length;
        error.textContent = !valid ? `Choose a whole number from 0 to ${lines.length}.`
            : protectedLines.has(n) ? 'Move outside the fenced code or list block.' : '';
        submit.disabled = Boolean(error.textContent);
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
    form.querySelector('.dialog-actions button').onclick = () => dialog.close();
    form.onsubmit = event => {
        event.preventDefault();
        paint();
        if (submit.disabled) return;
        dialog.close();
        onConfirm(input.valueAsNumber);
    };
    // Release the note snapshot and its line array once the picker closes.
    dialog.onclose = () => {
        for (const button of form.querySelectorAll('button')) button.onclick = null;
        form.onsubmit = input.oninput = dialog.onclose = null;
        above.textContent = below.textContent = '';
    };
    move(initial);
    dialog.showModal();
    submit.focus();
}
